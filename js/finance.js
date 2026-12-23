'use strict';
// =========================================================
// Power Gym Studio v8.3 — Practical Gym Finance, Subscriptions, Bar/PT Quick Entry & Debts (js/finance.js)
// * مصمم خصيصاً لإدارة القاعات الرياضية (بدون عدّاد أوراق نقدية أو تعقيد مصرفي)
// * ملخص دخل القاعة اليومي والشهري والكلي + تفصيل دخل أقسام الجيم (حديد / VIP / كارديو / تدريب خاص)
// * تسجيل سريع بضغطة زر لحركات الجيم اليومية (تمرين يومي، بار ومكملات، كورس خاص، مولدة، صيانة، رواتب)
// * دعم الدفع النقدي (كاش) والدفع الإلكتروني (زين كاش / بطاقة) + إدارة ديون اللاعبين
// =========================================================

const PG_WALLETS = Object.freeze({
  cash: { id: 'cash', label: 'نقدي (كاش القاعة)', short: 'كاش 💵', icon: 'fa-money-bill-wave', badgeCls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' },
  zaincash: { id: 'zaincash', label: 'زين كاش', short: 'زين كاش 📱', icon: 'fa-mobile-screen-button', badgeCls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
  card: { id: 'card', label: 'بطاقة دفع (ماستر / كي)', short: 'بطاقة 💳', icon: 'fa-credit-card', badgeCls: 'bg-sky-500/15 text-sky-300 border-sky-500/35' }
});

// اختصارات حركات الجيم اليومية السريعة
const GYM_QUICK_PRESETS = [
  { label: 'تمرين يومي (ضيف)', type: 'income', defaultAmount: 5000, icon: 'fa-person-running', cls: 'border-emerald-500/35 text-emerald-300 bg-emerald-500/10' },
  { label: 'بار القاعة (بروتين / مشروب)', type: 'income', defaultAmount: 3000, icon: 'fa-bottle-water', cls: 'border-sky-500/35 text-sky-300 bg-sky-500/10' },
  { label: 'كورس تدريب خاص (PT)', type: 'income', defaultAmount: 25000, icon: 'fa-dumbbell', cls: 'border-amber-500/35 text-amber-300 bg-amber-500/10' },
  { label: 'كهرباء ومولدة ووقود', type: 'expense', defaultAmount: 25000, icon: 'fa-bolt', cls: 'border-rose-500/35 text-rose-300 bg-rose-500/10' },
  { label: 'صيانة أجهزة القاعة', type: 'expense', defaultAmount: 15000, icon: 'fa-screwdriver-wrench', cls: 'border-rose-500/35 text-rose-300 bg-rose-500/10' },
  { label: 'راتب / مكافأة مدرب', type: 'expense', defaultAmount: 50000, icon: 'fa-user-tie', cls: 'border-rose-500/35 text-rose-300 bg-rose-500/10' },
  { label: 'نظافة ومستلزمات القاعة', type: 'expense', defaultAmount: 10000, icon: 'fa-spray-can-sparkles', cls: 'border-rose-500/35 text-rose-300 bg-rose-500/10' },
  { label: 'إيجار القاعة وفواتير', type: 'expense', defaultAmount: 100000, icon: 'fa-building', cls: 'border-rose-500/35 text-rose-300 bg-rose-500/10' }
];

const OPS_STORAGE_KEY = 'pg_ops_settings_v1';
const MONEY_MASK_SESSION_KEY = 'pg_hide_money_v1';

let finTxFilterWallet = 'all';
let finTxFilterType = 'all';

function isMoneyMasked() {
  try { return sessionStorage.getItem(MONEY_MASK_SESSION_KEY) === '1'; } catch { return false; }
}

window.pgIsMoneyMasked = isMoneyMasked;

window.pgFormatMoney = function (amount, withCurrency = true) {
  if (isMoneyMasked()) return withCurrency ? '•••••• د.ع' : '••••••';
  const formatted = Math.round(Number(amount) || 0).toLocaleString('en-US');
  return withCurrency ? `${formatted} د.ع` : formatted;
};

window.pgToggleMoneyPrivacy = function () {
  const next = !isMoneyMasked();
  try { sessionStorage.setItem(MONEY_MASK_SESSION_KEY, next ? '1' : '0'); } catch { /* ignore */ }
  updateDashboardStats();
  if (typeof window.pgRefreshMainStudio === 'function') window.pgRefreshMainStudio();
  renderFinanceSummary();
  renderGymFinanceOverviewTab();
  showToast(next ? 'تم إخفاء المبالغ المالية عن الشاشة 🙈' : 'تم إظهار المبالغ المالية 👁️', 'info');
};

function readPaymentChannelsMap() {
  try {
    const ops = JSON.parse(localStorage.getItem(OPS_STORAGE_KEY) || '{}');
    if (ops && ops.banking && typeof ops.banking.paymentChannels === 'object') {
      return ops.banking.paymentChannels;
    }
  } catch { /* ignore */ }
  return {};
}

window.pgSetPaymentChannel = function (refId, walletId) {
  if (!refId) return;
  const cleanWallet = PG_WALLETS[walletId] ? walletId : 'cash';
  try {
    const ops = JSON.parse(localStorage.getItem(OPS_STORAGE_KEY) || '{}');
    ops.banking = (ops.banking && typeof ops.banking === 'object') ? ops.banking : {};
    ops.banking.paymentChannels = (ops.banking.paymentChannels && typeof ops.banking.paymentChannels === 'object')
      ? ops.banking.paymentChannels
      : {};
    ops.banking.paymentChannels[String(refId)] = cleanWallet;
    localStorage.setItem(OPS_STORAGE_KEY, JSON.stringify(ops));
  } catch { /* ignore */ }
};

window.pgGetPaymentChannel = function (refId, fallbackWallet = 'cash') {
  if (!refId) return fallbackWallet;
  const map = readPaymentChannelsMap();
  const w = map[String(refId)];
  return PG_WALLETS[w] ? w : fallbackWallet;
};

window.pgWalletBadgeHtml = function (walletId) {
  const w = PG_WALLETS[walletId] || PG_WALLETS.cash;
  return `<span class="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-black ${w.badgeCls}"><i class="fa-solid ${w.icon} text-[9px]"></i><span>${w.short}</span></span>`;
};

function calculateFinancialMetrics() {
  const today = typeof getTodayDateString === 'function' ? getTodayDateString() : new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
  const monthPrefix = today.slice(0, 7);
  const chMap = readPaymentChannelsMap();
  const resolveWallet = (id, itemMethod) => {
    if (itemMethod && PG_WALLETS[itemMethod]) return itemMethod;
    const mapped = id ? chMap[String(id)] : '';
    return PG_WALLETS[mapped] ? mapped : 'cash';
  };

  const wallets = { cash: 0, zaincash: 0, card: 0 };
  const todayWallets = { cash: 0, zaincash: 0, card: 0 };

  let playersPaidTotal = 0;
  let playersDebtTotal = 0;
  let debtorsCount = 0;

  const extraTrackedByPlayer = {};
  const renewalsList = Array.isArray(financeLedger.renewals) ? financeLedger.renewals : [];
  const debtPaymentsList = Array.isArray(financeLedger.debtPayments) ? financeLedger.debtPayments : [];

  let todayRenewalsIncome = 0;
  let todayRenewalsCount = 0;
  let todayDebtCollections = 0;
  let monthSubsIncome = 0;

  renewalsList.forEach(r => {
    const amt = Math.max(0, Number(r.paidAmount) || 0);
    if (r.playerId && amt > 0) {
      extraTrackedByPlayer[r.playerId] = (extraTrackedByPlayer[r.playerId] || 0) + amt;
    }
    const w = resolveWallet(r.id, r.method);
    wallets[w] += amt;
    const d = String(r.date || '').slice(0, 10);
    if (d === today) {
      todayRenewalsIncome += amt;
      todayRenewalsCount++;
      todayWallets[w] += amt;
    }
    if (d.startsWith(monthPrefix)) monthSubsIncome += amt;
  });

  debtPaymentsList.forEach(dp => {
    const amt = Math.max(0, Number(dp.amount) || 0);
    if (!amt) return;
    if (dp.playerId) extraTrackedByPlayer[dp.playerId] = (extraTrackedByPlayer[dp.playerId] || 0) + amt;
    const w = resolveWallet(dp.id, dp.method);
    wallets[w] += amt;
    const d = String(dp.date || dp.createdAt || '').slice(0, 10);
    if (d === today) {
      todayDebtCollections += amt;
      todayWallets[w] += amt;
    }
    if (d.startsWith(monthPrefix)) monthSubsIncome += amt;
  });

  let todayNewSubsIncome = 0;
  let todayNewPlayersCount = 0;
  const planBreakdown = {};

  players.forEach(p => {
    const paid = Math.max(0, Number(p.paidAmount) || 0);
    const debt = Math.max(0, Number(p.debtAmount) || 0);
    playersPaidTotal += paid;
    playersDebtTotal += debt;
    if (debt > 0) debtorsCount++;

    const planName = p.planType || 'حديد عام (كمال أجسام)';
    if (!planBreakdown[planName]) planBreakdown[planName] = { count: 0, revenue: 0, active: 0 };
    planBreakdown[planName].count++;
    planBreakdown[planName].revenue += paid;
    if (p.endDate && p.endDate >= today) planBreakdown[planName].active++;

    const trackedExtra = extraTrackedByPlayer[p.id] || 0;
    const initialPaid = Math.max(0, paid - trackedExtra);
    const w = resolveWallet(`init_${p.id}`, p.paymentMethod);
    wallets[w] += initialPaid;

    const regDate = String(p.createdAt || p.startDate || '').slice(0, 10);
    if (regDate === today) {
      todayNewSubsIncome += initialPaid;
      todayNewPlayersCount++;
      todayWallets[w] += initialPaid;
    }
    if (regDate.startsWith(monthPrefix)) {
      monthSubsIncome += initialPaid;
    }
  });

  let txIncome = 0;
  let txExpense = 0;
  let todayTxIncome = 0;
  let todayTxExpense = 0;
  let monthTxIncome = 0;
  let monthTxExpense = 0;
  const expenseByCategory = {};

  (financeLedger.transactions || []).forEach(tx => {
    const amt = Math.max(0, Number(tx.amount) || 0);
    if (!amt) return;
    const w = resolveWallet(tx.id, tx.method);
    const d = String(tx.date || tx.createdAt || '').slice(0, 10);
    const label = String(tx.title || tx.description || 'أخرى').split(':')[0].trim() || 'أخرى';

    if (tx.type === 'expense') {
      txExpense += amt;
      wallets[w] -= amt;
      expenseByCategory[label] = (expenseByCategory[label] || 0) + amt;
      if (d === today) {
        todayTxExpense += amt;
        todayWallets[w] -= amt;
      }
      if (d.startsWith(monthPrefix)) monthTxExpense += amt;
    } else {
      txIncome += amt;
      wallets[w] += amt;
      if (d === today) {
        todayTxIncome += amt;
        todayWallets[w] += amt;
      }
      if (d.startsWith(monthPrefix)) monthTxIncome += amt;
    }
  });

  const manualProfit = Number(financeLedger.manualProfitAdjustment) || 0;
  const manualDebt = Number(financeLedger.manualDebtAdjustment) || 0;
  wallets.cash += manualProfit;

  const grossIncome = playersPaidTotal + txIncome + manualProfit;
  const netProfit = grossIncome - txExpense;
  const totalDebt = Math.max(0, playersDebtTotal + manualDebt);

  const todayGrossIncome = todayNewSubsIncome + todayRenewalsIncome + todayDebtCollections + todayTxIncome;
  const todayNetFlow = todayGrossIncome - todayTxExpense;
  const monthGrossIncome = monthSubsIncome + monthTxIncome;
  const monthNetProfit = monthGrossIncome - monthTxExpense;

  // Expected renewals within the next 7 days
  let dueSoonExpected = 0;
  let dueSoonCount = 0;
  const defaultOneMonth = Number(gymProfile?.defaultPrices?.['1']) || 25000;
  players.forEach(p => {
    if (!p.endDate) return;
    const diff = Math.round((new Date(p.endDate + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / 86400000);
    if (diff >= -3 && diff <= 7) {
      dueSoonCount++;
      const durKey = String(p.durationMonths || '1');
      dueSoonExpected += Number(gymProfile?.defaultPrices?.[durKey]) || defaultOneMonth;
    }
  });

  return {
    playersPaidTotal,
    playersDebtTotal,
    debtorsCount,
    txIncome,
    txExpense,
    manualProfit,
    manualDebt,
    grossIncome,
    netProfit,
    totalDebt,
    wallets,
    planBreakdown,
    expenseByCategory,
    dueSoonCount,
    dueSoonExpected,
    today: {
      newSubs: todayNewSubsIncome,
      newPlayersCount: todayNewPlayersCount,
      renewals: todayRenewalsIncome,
      renewalsCount: todayRenewalsCount,
      debtCollections: todayDebtCollections,
      txIncome: todayTxIncome,
      txExpense: todayTxExpense,
      grossIncome: todayGrossIncome,
      netFlow: todayNetFlow,
      cashNetFlow: todayWallets.cash,
      electronicNetFlow: todayWallets.zaincash + todayWallets.card,
      wallets: todayWallets
    },
    month: {
      subsIncome: monthSubsIncome,
      txIncome: monthTxIncome,
      grossIncome: monthGrossIncome,
      txExpense: monthTxExpense,
      netProfit: monthNetProfit
    }
  };
}

function openFinanceModal(defaultTab = 'treasury') {
  const isMgr = !window.pgAuth || window.pgAuth.isManager();
  let targetTab = defaultTab;
  if (!isMgr && (targetTab === 'profits' || targetTab === 'treasury')) {
    targetTab = 'debts';
  }

  const mpEl = document.getElementById('finManualProfitInput');
  const mdEl = document.getElementById('finManualDebtInput');
  const ddEl = document.getElementById('finDebtDate');
  if (mpEl) mpEl.value = financeLedger.manualProfitAdjustment || 0;
  if (mdEl) mdEl.value = financeLedger.manualDebtAdjustment || 0;
  if (ddEl) ddEl.value = getTodayDateString();

  const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  setVal('customGymNameInput', gymProfile.gymName);
  setVal('customGymBranchInput', gymProfile.gymBranch);
  setVal('customSupervisorNameInput', gymProfile.supervisorName || '');
  setVal('customReceiptStampInput', gymProfile.receiptStamp || '');
  setVal('priceMonthHalf', gymProfile.defaultPrices['0.5'] || 15000);
  setVal('priceMonth1', gymProfile.defaultPrices['1'] || 25000);
  setVal('priceMonth2', gymProfile.defaultPrices['2'] || 45000);
  setVal('priceMonth3', gymProfile.defaultPrices['3'] || 65000);
  setVal('priceMonth6', gymProfile.defaultPrices['6'] || 120000);
  setVal('priceMonth12', gymProfile.defaultPrices['12'] || 220000);

  ['treasury', 'profits'].forEach(t => {
    const btn = document.getElementById(`finTabBtn-${t}`);
    if (btn) btn.style.display = isMgr ? '' : 'none';
  });

  renderGymFinanceOverviewTab();
  renderFinanceSummary();
  renderFinancePlayersList();
  switchFinanceTab(targetTab);
  document.getElementById('financeModal').classList.remove('hidden');
}

function closeFinanceModal() {
  document.getElementById('financeModal').classList.add('hidden');
}

function switchFinanceTab(tabName) {
  ['treasury', 'profits', 'debts', 'customize'].forEach(t => {
    const btn = document.getElementById(`finTabBtn-${t}`);
    const content = document.getElementById(`finTabContent-${t}`);
    if (!btn || !content) return;
    if (t === tabName) {
      btn.className = 'px-3.5 py-2 rounded-xl text-xs font-black gold-gradient text-zinc-950 transition whitespace-nowrap flex items-center gap-1.5 shadow-lg';
      content.classList.remove('hidden');
    } else {
      btn.className = 'px-3.5 py-2 rounded-xl text-xs font-bold bg-zinc-900 border border-zinc-800 text-zinc-300 hover:border-amber-400/40 hover:text-white transition whitespace-nowrap flex items-center gap-1.5';
      content.classList.add('hidden');
    }
  });
}

// ---------- Tab 1: Practical Gym Finance Overview (ملخص مالية القاعة واليوم) ----------
function renderGymFinanceOverviewTab() {
  const host = document.getElementById('finTabContent-treasury');
  if (!host) return;
  const m = calculateFinancialMetrics();
  const fmt = n => `${Math.round(Number(n) || 0).toLocaleString('en-US')} د.ع`;
  const electronicTotal = (m.wallets.zaincash || 0) + (m.wallets.card || 0);

  const planEntries = Object.entries(m.planBreakdown).sort((a, b) => b[1].revenue - a[1].revenue);
  const totalPlanRev = Math.max(1, planEntries.reduce((s, [, v]) => s + v.revenue, 0));

  host.innerHTML = `
    <!-- المؤشرات المالية الأربعة للقاعة -->
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div class="rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-500/15 via-zinc-900/95 to-zinc-950 p-4">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold text-emerald-200">صافي دخل اليوم</span>
          <span class="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center text-xs"><i class="fa-solid fa-bolt"></i></span>
        </div>
        <strong class="text-lg sm:text-xl font-black text-white mt-1.5 block">${fmt(m.today.netFlow)}</strong>
        <span class="text-[10px] font-bold text-emerald-300/90 mt-1 block">كاش: ${fmt(m.today.cashNetFlow)} · إلكتروني: ${fmt(m.today.electronicNetFlow)}</span>
      </div>

      <div class="rounded-2xl border border-amber-500/35 bg-zinc-900/90 p-4">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold text-amber-300">صافي ربح هذا الشهر</span>
          <span class="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center text-xs"><i class="fa-solid fa-calendar-check"></i></span>
        </div>
        <strong class="text-lg sm:text-xl font-black text-amber-300 mt-1.5 block">${fmt(m.month.netProfit)}</strong>
        <span class="text-[10px] font-bold text-zinc-400 mt-1 block">مصاريف الشهر: ${fmt(m.month.txExpense)}</span>
      </div>

      <div class="rounded-2xl border border-sky-500/30 bg-zinc-900/90 p-4">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold text-sky-300">صافي أرباح القاعة الكلي</span>
          <span class="w-8 h-8 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center text-xs"><i class="fa-solid fa-sack-dollar"></i></span>
        </div>
        <strong class="text-lg sm:text-xl font-black text-sky-300 mt-1.5 block">${fmt(m.netProfit)}</strong>
        <span class="text-[10px] font-bold text-zinc-400 mt-1 block">كاش: ${fmt(m.wallets.cash)} · محفظة/بطاقة: ${fmt(electronicTotal)}</span>
      </div>

      <div onclick="switchFinanceTab('debts')" class="cursor-pointer rounded-2xl border border-rose-500/35 bg-zinc-900/90 hover:border-rose-400/60 p-4 transition">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold text-rose-300">ديون بذمة اللاعبين</span>
          <span class="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center text-xs"><i class="fa-solid fa-hand-holding-dollar"></i></span>
        </div>
        <strong class="text-lg sm:text-xl font-black text-rose-400 mt-1.5 block">${fmt(m.totalDebt)}</strong>
        <span class="text-[10px] font-bold text-rose-300/80 mt-1 block">${m.debtorsCount} لاعب بذمته مبلغ ← تحصيل</span>
      </div>
    </div>

    <!-- تفصيل حركة القاعة اليوم -->
    <div class="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h4 class="text-xs sm:text-sm font-black text-white flex items-center gap-1.5">
          <i class="fa-solid fa-dumbbell text-amber-400"></i> تفصيل دخل ومصاريف القاعة اليوم (${getTodayDateString()})
        </h4>
        <button type="button" onclick="closeFinanceModal(); pgDailyClose?.();" class="rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 px-3 py-1.5 text-[11px] font-black text-emerald-300">
          <i class="fa-solid fa-cash-register ml-1"></i> إغلاق صندوق الشفت اليومي
        </button>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-xs">
        <div class="rounded-xl bg-zinc-950/85 border border-zinc-800 p-2.5">
          <span class="text-[10px] text-zinc-400 block">مشتركون جدد (${m.today.newPlayersCount})</span>
          <strong class="font-black text-emerald-400 mt-0.5 block">${fmt(m.today.newSubs)}</strong>
        </div>
        <div class="rounded-xl bg-zinc-950/85 border border-zinc-800 p-2.5">
          <span class="text-[10px] text-zinc-400 block">تجديدات (${m.today.renewalsCount})</span>
          <strong class="font-black text-amber-300 mt-0.5 block">${fmt(m.today.renewals)}</strong>
        </div>
        <div class="rounded-xl bg-zinc-950/85 border border-zinc-800 p-2.5">
          <span class="text-[10px] text-zinc-400 block">تسديد ديون</span>
          <strong class="font-black text-sky-300 mt-0.5 block">${fmt(m.today.debtCollections)}</strong>
        </div>
        <div class="rounded-xl bg-zinc-950/85 border border-zinc-800 p-2.5">
          <span class="text-[10px] text-zinc-400 block">بار / تمرين يومي / PT</span>
          <strong class="font-black text-cyan-300 mt-0.5 block">${fmt(m.today.txIncome)}</strong>
        </div>
        <div class="rounded-xl bg-zinc-950/85 border border-zinc-800 p-2.5 col-span-2 sm:col-span-1">
          <span class="text-[10px] text-zinc-400 block">مصاريف القاعة اليوم</span>
          <strong class="font-black text-rose-400 mt-0.5 block">-${fmt(m.today.txExpense)}</strong>
        </div>
      </div>
    </div>

    <!-- تسجيل سريع بضغطة زر لحركات الجيم المتكررة -->
    <div class="rounded-2xl border border-amber-500/25 bg-zinc-900/80 p-4 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 class="text-xs sm:text-sm font-black text-amber-300 flex items-center gap-1.5">
            <i class="fa-solid fa-bolt"></i> تسجيل سريع لحركات القاعة اليومية
          </h4>
          <p class="text-[11px] text-zinc-400">اضغط على أي بند لتعبئته فوراً (تمرين يومي، بار ومياه، كورس خاص، مولدة، صيانة...)</p>
        </div>
        <select id="pgQuickGymWallet" class="rounded-xl border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs font-bold text-white">
          <option value="cash">نقدي (كاش) 💵</option>
          <option value="zaincash">زين كاش 📱</option>
          <option value="card">بطاقة دفع 💳</option>
        </select>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        ${GYM_QUICK_PRESETS.map((item, idx) => `
          <button type="button" onclick="pgQuickGymEntry(${idx})" class="rounded-xl border ${item.cls} p-2.5 text-right hover:brightness-110 transition flex items-center gap-2">
            <i class="fa-solid ${item.icon} text-sm shrink-0"></i>
            <div class="min-w-0">
              <p class="font-black truncate text-[11px]">${escapeHtml(item.label)}</p>
              <span class="text-[10px] opacity-80">${item.type === 'expense' ? 'مصروف' : 'إيراد'} · ${item.defaultAmount.toLocaleString('en-US')}</span>
            </div>
          </button>
        `).join('')}
      </div>
    </div>

    <!-- دخل أقسام القاعة + توقع التجديدات القادمة -->
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-3">
      <div class="lg:col-span-2 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4 space-y-2.5">
        <h4 class="text-xs font-black text-white flex items-center gap-1.5">
          <i class="fa-solid fa-layer-group text-amber-400"></i> إيراد الاشتراكات حسب قسم التمرين في القاعة
        </h4>
        <div class="space-y-2.5">
          ${planEntries.length ? planEntries.map(([planName, st]) => {
            const pct = Math.round((st.revenue / totalPlanRev) * 100);
            return `
              <div class="space-y-1">
                <div class="flex items-center justify-between text-xs">
                  <span class="font-bold text-zinc-200">${escapeHtml(planName)} <span class="text-[10px] text-zinc-400">(${st.active} فعّال من ${st.count})</span></span>
                  <span class="font-black text-emerald-400">${fmt(st.revenue)} <span class="text-[10px] text-zinc-400">(${pct}%)</span></span>
                </div>
                <div class="h-2 rounded-full bg-zinc-950 overflow-hidden">
                  <div class="h-full rounded-full gold-gradient" style="width:${Math.max(4, pct)}%"></div>
                </div>
              </div>
            `;
          }).join('') : '<p class="text-xs text-zinc-500 py-3 text-center">لا توجد اشتراكات مسجلة بعد</p>'}
        </div>
      </div>

      <div class="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4 flex flex-col justify-between gap-3">
        <div class="space-y-1.5">
          <span class="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
            <i class="fa-solid fa-bell"></i> تجديدات متوقعة قريباً (خلال 7 أيام)
          </span>
          <strong class="text-xl font-black text-white block">${fmt(m.dueSoonExpected)}</strong>
          <p class="text-[11px] text-zinc-400 leading-5">من أصل <b class="text-amber-300">${m.dueSoonCount} مشترك</b> تنتهي اشتراكاتهم خلال هذا الأسبوع أو انتهت للتو.</p>
        </div>
        <button type="button" onclick="closeFinanceModal(); openSmartWhatsAppCenter?.('soon');" class="w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white py-2.5 px-3 text-xs font-black flex items-center justify-center gap-1.5">
          <i class="fa-brands fa-whatsapp"></i>
          <span>متابعة التجديدات عبر واتساب</span>
        </button>
      </div>
    </div>
  `;
}

window.pgQuickGymEntry = function (presetIndex) {
  const preset = GYM_QUICK_PRESETS[presetIndex];
  if (!preset) return;
  const wallet = document.getElementById('pgQuickGymWallet')?.value || 'cash';
  const rawAmt = prompt(
    `${preset.type === 'expense' ? 'تسجيل مصروف للقاعة' : 'تسجيل إيراد للقاعة'}: ${preset.label}\nأدخل المبلغ بالدينار العراقي:`,
    String(preset.defaultAmount)
  );
  if (rawAmt === null) return;
  const amount = Math.round(Number(String(rawAmt).replace(/[^\d.]/g, '')) || 0);
  if (amount <= 0) {
    showToast('يرجى إدخال مبلغ صحيح أكبر من صفر', 'warning');
    return;
  }

  const txId = 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  const cleanWallet = PG_WALLETS[wallet] ? wallet : 'cash';
  financeLedger.transactions = Array.isArray(financeLedger.transactions) ? financeLedger.transactions : [];
  financeLedger.transactions.unshift({
    id: txId,
    title: preset.label,
    description: preset.label,
    type: preset.type,
    method: cleanWallet,
    amount,
    date: getTodayDateString(),
    createdAt: new Date().toISOString()
  });
  window.pgSetPaymentChannel(txId, cleanWallet);

  saveFinanceLedgerToStorage();
  renderGymFinanceOverviewTab();
  renderFinanceSummary();
  updateDashboardStats();
  if (typeof window.pgRefreshMainStudio === 'function') window.pgRefreshMainStudio();
  logActivity(`${preset.type === 'expense' ? 'مصروف قاعة' : 'إيراد قاعة'} (${preset.label}): ${amount} د.ع`);
  showToast(`تم تسجيل "${preset.label}" (${amount.toLocaleString('en-US')} د.ع) ✓`, 'success');
};

// ---------- Tab 2: Profits, Expenses & CSV Export ----------
window.pgSetFinTxFilter = function (wallet, type) {
  if (wallet !== null) finTxFilterWallet = wallet;
  if (type !== null) finTxFilterType = type;
  renderFinanceSummary();
};

window.exportFinancialStatementCSV = function () {
  const m = calculateFinancialMetrics();
  const rows = [
    ['التاريخ', 'النوع', 'التفاصيل', 'طريقة الدفع', 'المبلغ (د.ع)']
  ];
  (financeLedger.renewals || []).forEach(r => {
    const w = PG_WALLETS[window.pgGetPaymentChannel(r.id, r.method)]?.label || 'نقدي';
    rows.push([r.date || '', 'تجديد اشتراك', `"تجديد: ${String(r.playerName || '').replace(/"/g, '""')}"`, `"${w}"`, Number(r.paidAmount) || 0]);
  });
  (financeLedger.debtPayments || []).forEach(dp => {
    const w = PG_WALLETS[window.pgGetPaymentChannel(dp.id, dp.method)]?.label || 'نقدي';
    rows.push([dp.date || '', 'تسديد دين', `"${String(dp.title || 'تحصيل دين').replace(/"/g, '""')}"`, `"${w}"`, Number(dp.amount) || 0]);
  });
  (financeLedger.transactions || []).forEach(tx => {
    const w = PG_WALLETS[window.pgGetPaymentChannel(tx.id, tx.method)]?.label || 'نقدي';
    const label = tx.title || tx.description || 'حركة مالية';
    rows.push([tx.date || '', tx.type === 'expense' ? 'مصروف قاعة' : 'إيراد إضافي', `"${String(label).replace(/"/g, '""')}"`, `"${w}"`, tx.type === 'expense' ? -(Number(tx.amount) || 0) : (Number(tx.amount) || 0)]);
  });
  rows.push(['', 'ملخص', 'صافي أرباح القاعة', '', m.netProfit]);
  rows.push(['', 'ملخص', 'إجمالي الديون المتبقية', '', m.totalDebt]);

  const csv = '\uFEFF' + rows.map(r => r.join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `مالية_القاعة_${getTodayDateString()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('تم تصدير سجل مالية القاعة بصيغة Excel/CSV 📊✓', 'success');
};

function renderFinanceSummary() {
  const m = calculateFinancialMetrics();
  const paidEl = document.getElementById('finPlayersPaidTotal');
  const extraEl = document.getElementById('finExtraIncomeTotal');
  const expEl = document.getElementById('finExpensesTotal');
  const netEl = document.getElementById('finNetProfitDisplay');
  const debtBannerEl = document.getElementById('finTotalDebtBanner');

  if (paidEl) paidEl.textContent = `${m.playersPaidTotal.toLocaleString('en-US')} د.ع`;
  if (extraEl) extraEl.textContent = `${(m.txIncome + m.manualProfit).toLocaleString('en-US')} د.ع`;
  if (expEl) expEl.textContent = `${m.txExpense.toLocaleString('en-US')} د.ع`;
  if (netEl) netEl.textContent = `${m.netProfit.toLocaleString('en-US')} د.ع`;
  if (debtBannerEl) debtBannerEl.textContent = `${m.totalDebt.toLocaleString('en-US')} د.ع`;

  const txListEl = document.getElementById('finTransactionsList');
  if (!txListEl) return;

  const allTx = (financeLedger.transactions || []).filter(tx => {
    const w = window.pgGetPaymentChannel(tx.id, tx.method);
    if (finTxFilterWallet !== 'all' && w !== finTxFilterWallet) return false;
    const t = tx.type === 'expense' ? 'expense' : 'income';
    if (finTxFilterType !== 'all' && t !== finTxFilterType) return false;
    return true;
  });

  if (allTx.length === 0) {
    txListEl.innerHTML = `<p class="text-[11px] text-zinc-500 text-center py-4">لا توجد حركات مالية مطابقة حالياً.</p>`;
  } else {
    txListEl.innerHTML = allTx.map(tx => {
      const w = window.pgGetPaymentChannel(tx.id, tx.method);
      const label = tx.title || tx.description || 'حركة مالية';
      return `
        <div class="flex flex-wrap items-center justify-between gap-2 bg-zinc-950/90 border border-zinc-800 px-3 py-2.5 rounded-xl text-xs">
          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <span class="px-2 py-0.5 rounded-md text-[10px] font-black ${tx.type === 'expense' ? 'bg-rose-500/20 text-rose-400' : 'bg-emerald-500/20 text-emerald-400'}">
              ${tx.type === 'expense' ? 'مصروف ➖' : 'إيراد ➕'}
            </span>
            ${window.pgWalletBadgeHtml(w)}
            <span class="font-bold text-white truncate">${escapeHtml(label)}</span>
            <span class="text-[10px] text-zinc-500" dir="ltr">${escapeHtml(tx.date || '')}</span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-black ${tx.type === 'expense' ? 'text-rose-400' : 'text-emerald-400'}">${tx.type === 'expense' ? '-' : '+'}${Number(tx.amount).toLocaleString('en-US')} د.ع</span>
            <button onclick="deleteFinanceTransaction('${sanitizeId(tx.id)}')" class="text-rose-400 hover:text-rose-300 p-1" title="حذف الحركة">
              <i class="fa-solid fa-trash-can"></i>
            </button>
          </div>
        </div>
      `;
    }).join('');
  }
}

function saveManualFinanceAdjustments() {
  const manualProfit = Number(document.getElementById('finManualProfitInput').value) || 0;
  const manualDebt = Number(document.getElementById('finManualDebtInput').value) || 0;

  financeLedger.manualProfitAdjustment = manualProfit;
  financeLedger.manualDebtAdjustment = manualDebt;
  saveFinanceLedgerToStorage();
  renderFinanceSummary();
  renderGymFinanceOverviewTab();
  updateDashboardStats();
  if (typeof window.pgRefreshMainStudio === 'function') window.pgRefreshMainStudio();
  logActivity(`تعديل يدوي للأرباح (${manualProfit} د.ع) والديون (${manualDebt} د.ع)`);
  showToast('تم حفظ تعديلات الأرباح والديون بنجاح 💰✅', 'success');
}

function addFinanceTransaction() {
  const title = document.getElementById('finTxTitle').value.trim();
  const type = document.getElementById('finTxType').value === 'expense' ? 'expense' : 'income';
  const wallet = document.getElementById('finTxWallet')?.value || 'cash';
  const amount = Math.max(0, Number(document.getElementById('finTxAmount').value) || 0);

  if (!title || amount <= 0) {
    showToast('يرجى إدخال وصف الحركة والمبلغ بشكل صحيح!', 'warning');
    return;
  }

  const txId = 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  const tx = {
    id: txId,
    title: title.slice(0, 100),
    description: title.slice(0, 100),
    type,
    method: PG_WALLETS[wallet] ? wallet : 'cash',
    amount,
    date: getTodayDateString(),
    createdAt: new Date().toISOString()
  };

  financeLedger.transactions.unshift(tx);
  window.pgSetPaymentChannel(txId, tx.method);
  document.getElementById('finTxTitle').value = '';
  document.getElementById('finTxAmount').value = '';

  saveFinanceLedgerToStorage();
  renderFinanceSummary();
  renderGymFinanceOverviewTab();
  updateDashboardStats();
  if (typeof window.pgRefreshMainStudio === 'function') window.pgRefreshMainStudio();
  logActivity(`إضافة حركة مالية (${type === 'expense' ? 'مصروف' : 'إيراد'}): ${tx.title} (${amount} د.ع)`);
  showToast('تمت إضافة الحركة وتحديث أرباح القاعة بنجاح ✅', 'success');
}

function deleteFinanceTransaction(txId) {
  financeLedger.transactions = (financeLedger.transactions || []).filter(t => t.id !== txId);
  saveFinanceLedgerToStorage();
  renderFinanceSummary();
  renderGymFinanceOverviewTab();
  updateDashboardStats();
  if (typeof window.pgRefreshMainStudio === 'function') window.pgRefreshMainStudio();
  showToast('تم حذف الحركة المالية وتحديث الأرباح', 'info');
}

function renderFinancePlayersList() {
  const listEl = document.getElementById('financePlayersDebtList');
  if (!listEl) return;

  const debtPlayerSelect = document.getElementById('finDebtPlayerId');
  if (debtPlayerSelect) {
    const selectedPlayerId = debtPlayerSelect.value;
    debtPlayerSelect.innerHTML = players.length
      ? players.map(p => `<option value="${escapeHtml(sanitizeId(p.id))}">${escapeHtml(p.name)} (${escapeHtml(p.code)})</option>`).join('')
      : '<option value="">لا يوجد لاعبون مسجلون</option>';
    if (players.some(p => p.id === selectedPlayerId)) debtPlayerSelect.value = selectedPlayerId;
  }

  const q = (document.getElementById('finDebtSearchInput')?.value || '').trim().toLowerCase();
  const onlyDebtors = document.getElementById('finOnlyDebtorsCheckbox')?.checked;

  const filtered = players.filter(p => {
    if (onlyDebtors && (Number(p.debtAmount) || 0) <= 0) return false;
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || p.phone.includes(q) || (p.code && p.code.toLowerCase().includes(q));
  });

  if (filtered.length === 0) {
    listEl.innerHTML = `<p class="text-center text-zinc-400 py-6 text-xs">لا يوجد لاعبون مطابقون للبحث.</p>`;
    return;
  }

  listEl.innerHTML = filtered.slice(0, 80).map(p => {
    const safeId = sanitizeId(p.id);
    const hasDebt = (Number(p.debtAmount) || 0) > 0;
    const playerEntries = (financeLedger.debtEntries || [])
      .filter(entry => entry.playerId === p.id)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const playerPayments = (financeLedger.debtPayments || [])
      .filter(payment => payment.playerId === p.id)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const trackedDebt = playerEntries.reduce((total, entry) =>
      total + Math.max(0, Number(entry.amount) - Number(entry.paidAmount || 0)), 0);
    const untrackedDebt = Math.max(0, (Number(p.debtAmount) || 0) - trackedDebt);

    return `
      <div class="bg-zinc-950/85 border ${hasDebt ? 'border-rose-500/40' : 'border-zinc-800'} rounded-2xl p-3.5 flex flex-col items-stretch gap-3 text-xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <span class="px-2 py-0.5 rounded-lg bg-zinc-900 border border-amber-400/25 text-amber-300 font-black" dir="ltr">${escapeHtml(p.code)}</span>
            <div>
              <div class="font-black text-white text-sm">${escapeHtml(p.name)}</div>
              <div class="text-[11px] text-zinc-400">${escapeHtml(p.phone)} · ينتهي: ${escapeHtml(p.endDate)}</div>
            </div>
          </div>
          ${hasDebt ? `<span class="rounded-xl bg-rose-500/15 border border-rose-500/35 px-2.5 py-1 text-xs font-black text-rose-300">متبقي: ${Number(p.debtAmount).toLocaleString('en-US')} د.ع</span>` : `<span class="rounded-xl bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300">خالي الذمة ✓</span>`}
        </div>

        <div class="flex flex-wrap items-end gap-2 justify-between border-t border-zinc-800/70 pt-2.5">
          <div class="flex flex-wrap items-end gap-2">
            <div>
              <label class="block text-[10px] text-emerald-400 font-bold mb-0.5">إجمالي المدفوع</label>
              <input type="number" id="quickPaid_${safeId}" value="${Number(p.paidAmount) || 0}" step="500" min="0" class="w-28 bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-white font-bold">
            </div>
            <div>
              <label class="block text-[10px] text-rose-400 font-bold mb-0.5">الدين الحالي</label>
              <input type="number" id="quickDebt_${safeId}" value="${Number(p.debtAmount) || 0}" step="500" min="0" class="w-28 bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-white font-bold">
            </div>
            <button onclick="updatePlayerFinanceQuick('${safeId}')" class="bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-amber-300 font-black px-3 py-1.5 rounded-xl transition">
              حفظ التعديل
            </button>
          </div>

          ${hasDebt ? `
            <div class="flex flex-wrap items-end gap-1.5">
              <div>
                <label class="block text-[10px] text-zinc-400 font-bold mb-0.5">طريقة الاستلام</label>
                <select id="debtWallet_${safeId}" class="bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-white font-bold">
                  <option value="cash">كاش 💵</option>
                  <option value="zaincash">زين كاش 📱</option>
                  <option value="card">بطاقة 💳</option>
                </select>
              </div>
              <div>
                <label class="block text-[10px] text-sky-300 font-bold mb-0.5">تحصيل جزئي</label>
                <input type="number" id="debtPayment_${safeId}" min="1" max="${Number(p.debtAmount) || 0}" step="500" placeholder="المبلغ" class="w-24 bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-white font-bold">
              </div>
              <button onclick="recordPlayerDebtPayment('${safeId}')" class="bg-sky-600 hover:bg-sky-500 text-white font-black px-3 py-1.5 rounded-xl transition">
                تحصيل
              </button>
              <button onclick="settlePlayerDebtFull('${safeId}')" class="bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black px-3 py-1.5 rounded-xl transition">
                تسديد كامل ✓
              </button>
              <button type="button" onclick="sendPlayerDebtReminderById('${safeId}', 'whatsapp')" class="bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 font-black px-2.5 py-1.5 rounded-xl transition" title="تذكير واتساب">
                <i class="fa-brands fa-whatsapp"></i>
              </button>
            </div>
          ` : ''}
        </div>

        <details class="w-full border-t border-zinc-800/70 pt-2">
          <summary class="cursor-pointer text-zinc-400 hover:text-rose-300 font-bold text-[11px]">
            سجل المشتريات والتسديدات (${playerEntries.length} مشتريات · ${playerPayments.length} تسديدات)
          </summary>
          <div class="space-y-2 mt-2">
            ${untrackedDebt > 0 ? `<div class="bg-amber-500/10 border border-amber-500/20 rounded-xl p-2 text-[11px] text-amber-200">رصيد دين سابق غير مفصل: ${untrackedDebt.toLocaleString('en-US')} د.ع</div>` : ''}
            ${playerEntries.length ? playerEntries.map(entry => {
              const remaining = Math.max(0, Number(entry.amount) - Number(entry.paidAmount || 0));
              return `<div class="bg-zinc-900 border border-zinc-800 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div class="min-w-[160px]">
                  <div class="font-black text-white">${escapeHtml(entry.description)}</div>
                  <div class="text-[10px] text-zinc-400">${escapeHtml(entry.date)}${entry.notes ? ` · ${escapeHtml(entry.notes)}` : ''}</div>
                </div>
                <div class="text-[10px] text-zinc-300">الأصل: ${Number(entry.amount).toLocaleString('en-US')} · المسدد: ${Number(entry.paidAmount || 0).toLocaleString('en-US')} · <b class="text-rose-300">المتبقي: ${remaining.toLocaleString('en-US')} د.ع</b></div>
              </div>`;
            }).join('') : '<p class="text-[11px] text-zinc-500">لا توجد مشتريات مسجلة لهذا اللاعب.</p>'}
            ${playerPayments.length ? `<div class="border-t border-zinc-800 pt-2 mt-2 space-y-1">
              <p class="text-[10px] font-black text-emerald-300">سجل التسديدات</p>
              ${playerPayments.map(payment => `<div class="flex items-center justify-between text-[10px] text-zinc-300"><span>${escapeHtml(payment.date)} · تحصيل ${Number(payment.amount).toLocaleString('en-US')} د.ع</span>${window.pgWalletBadgeHtml(window.pgGetPaymentChannel(payment.id, payment.method))}</div>`).join('')}
            </div>` : ''}
          </div>
        </details>
      </div>
    `;
  }).join('');
}

function persistPlayerDebtUpdate(playerId, previousPlayer, previousLedger) {
  const previousPlayersStorage = localStorage.getItem(STORAGE_KEYS.PLAYERS);
  const previousLedgerStorage = localStorage.getItem(STORAGE_KEYS.FINANCE_LEDGER);
  try {
    localStorage.setItem(STORAGE_KEYS.FINANCE_LEDGER, JSON.stringify(financeLedger));
    localStorage.setItem(STORAGE_KEYS.PLAYERS, JSON.stringify(players));
  } catch (error) {
    const player = players.find(p => p.id === playerId);
    if (player) Object.assign(player, previousPlayer);
    financeLedger = previousLedger;
    try {
      if (previousLedgerStorage === null) localStorage.removeItem(STORAGE_KEYS.FINANCE_LEDGER);
      else localStorage.setItem(STORAGE_KEYS.FINANCE_LEDGER, previousLedgerStorage);
      if (previousPlayersStorage === null) localStorage.removeItem(STORAGE_KEYS.PLAYERS);
      else localStorage.setItem(STORAGE_KEYS.PLAYERS, previousPlayersStorage);
    } catch (restoreError) {
      console.error('Could not restore player debt data after a failed save:', restoreError);
    }
    showToast('تعذر حفظ الدين أو التحصيل. تحقق من مساحة التخزين.', 'error');
    return false;
  }
  renderPlayers();
  renderFinanceSummary();
  renderGymFinanceOverviewTab();
  renderFinancePlayersList();
  return true;
}

function addPlayerDebtEntry() {
  const playerId = sanitizeId(document.getElementById('finDebtPlayerId').value);
  const player = players.find(p => p.id === playerId);
  const description = document.getElementById('finDebtDescription').value.trim().slice(0, 100);
  const amount = Math.round(Number(document.getElementById('finDebtAmount').value) || 0);
  const date = document.getElementById('finDebtDate').value;
  const notes = document.getElementById('finDebtNotes').value.trim().slice(0, 160);
  if (!player || !description || amount <= 0 || !isValidDateString(date)) {
    showToast('اختر لاعباً وأدخل وصفاً ومبلغاً صحيحاً وتاريخاً صالحاً.', 'warning');
    return;
  }

  const previousPlayer = JSON.parse(JSON.stringify(player));
  const previousLedger = JSON.parse(JSON.stringify(financeLedger));
  const entry = {
    id: `debt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    playerId,
    description,
    amount,
    paidAmount: 0,
    date,
    notes,
    createdAt: new Date().toISOString()
  };
  financeLedger.debtEntries = Array.isArray(financeLedger.debtEntries) ? financeLedger.debtEntries : [];
  financeLedger.debtEntries.unshift(entry);
  player.debtAmount = (Number(player.debtAmount) || 0) + amount;
  player.updatedAt = new Date().toISOString();
  if (!persistPlayerDebtUpdate(playerId, previousPlayer, previousLedger)) return;

  document.getElementById('finDebtDescription').value = '';
  document.getElementById('finDebtAmount').value = '';
  document.getElementById('finDebtNotes').value = '';
  logActivity(`تسجيل دين للاعب ${player.name}: ${description} (${amount} د.ع)`);
  showToast(`تم تسجيل "${description}" وإضافته إلى دين ${player.name}.`, 'success');
  notifyPlayerAboutDebt(player, 'debt', description, amount);
}

function recordPlayerDebtPayment(playerId, requestedAmount = null, requestedWallet = null) {
  const player = players.find(p => p.id === playerId);
  if (!player) return;
  const safeId = sanitizeId(playerId);
  const input = requestedAmount === null ? document.getElementById(`debtPayment_${safeId}`) : null;
  const walletSel = document.getElementById(`debtWallet_${safeId}`);
  const wallet = requestedWallet || walletSel?.value || 'cash';
  const amount = Math.round(requestedAmount === null ? Number(input?.value) : Number(requestedAmount));
  const currentDebt = Number(player.debtAmount) || 0;
  if (!amount || amount <= 0 || amount > currentDebt) {
    showToast(`أدخل مبلغاً صحيحاً لا يتجاوز الدين الحالي (${currentDebt.toLocaleString('en-US')} د.ع).`, 'warning');
    return;
  }

  const previousPlayer = JSON.parse(JSON.stringify(player));
  const previousLedger = JSON.parse(JSON.stringify(financeLedger));
  let remainingPayment = amount;
  const entries = (financeLedger.debtEntries || [])
    .filter(entry => entry.playerId === playerId)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  entries.forEach(entry => {
    const outstanding = Math.max(0, Number(entry.amount) - Number(entry.paidAmount || 0));
    const applied = Math.min(outstanding, remainingPayment);
    entry.paidAmount = (Number(entry.paidAmount) || 0) + applied;
    remainingPayment -= applied;
  });

  player.debtAmount = currentDebt - amount;
  player.paidAmount = (Number(player.paidAmount) || 0) + amount;
  player.updatedAt = new Date().toISOString();

  const payId = `pay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const cleanWallet = PG_WALLETS[wallet] ? wallet : 'cash';
  financeLedger.debtPayments = Array.isArray(financeLedger.debtPayments) ? financeLedger.debtPayments : [];
  financeLedger.debtPayments.unshift({
    id: payId,
    playerId,
    title: `تحصيل دين: ${player.name}`,
    amount,
    method: cleanWallet,
    date: getTodayDateString()
  });
  window.pgSetPaymentChannel(payId, cleanWallet);

  if (!persistPlayerDebtUpdate(playerId, previousPlayer, previousLedger)) return;

  logActivity(`تحصيل ${amount} د.ع من دين اللاعب ${player.name} (${PG_WALLETS[cleanWallet].short})`);
  showToast(`تم تسجيل تحصيل ${amount.toLocaleString('en-US')} د.ع من ${player.name} ✓`, 'success');
  notifyPlayerAboutDebt(player, 'payment', 'تسديد من رصيد الدين', amount);
}

function updatePlayerFinanceQuick(playerId) {
  const idx = players.findIndex(p => p.id === playerId);
  if (idx === -1) return;

  const paidInput = document.getElementById(`quickPaid_${playerId}`);
  const debtInput = document.getElementById(`quickDebt_${playerId}`);
  if (!paidInput || !debtInput) return;

  players[idx].paidAmount = Math.max(0, Number(paidInput.value) || 0);
  players[idx].debtAmount = Math.max(0, Number(debtInput.value) || 0);
  players[idx].updatedAt = new Date().toISOString();

  savePlayersToStorage();
  renderFinanceSummary();
  renderGymFinanceOverviewTab();
  renderFinancePlayersList();
  logActivity(`تعديل مالي للاعب ${players[idx].name}: مدفوع=${players[idx].paidAmount}، دين=${players[idx].debtAmount}`);
  showToast(`تم تحديث الحساب المالي للبطل "${players[idx].name}" بنجاح ✅`, 'success');
}

function settlePlayerDebtFull(playerId) {
  const idx = players.findIndex(p => p.id === playerId);
  if (idx === -1) return;
  const debt = Number(players[idx].debtAmount) || 0;
  if (debt <= 0) return;
  const walletSel = document.getElementById(`debtWallet_${sanitizeId(playerId)}`);
  recordPlayerDebtPayment(playerId, debt, walletSel?.value || 'cash');
}

function saveGymCustomization() {
  gymProfile.gymName = document.getElementById('customGymNameInput').value.trim() || 'Power Gym | بور جم';
  gymProfile.gymBranch = document.getElementById('customGymBranchInput').value.trim() || 'كربلاء - الحر - قرب فلكة الثورة';
  gymProfile.supervisorName = document.getElementById('customSupervisorNameInput').value.trim().slice(0, 60);
  gymProfile.receiptStamp = document.getElementById('customReceiptStampInput').value.trim().slice(0, 100);
  gymProfile.defaultPrices = {
    '0.5': Math.max(0, Number(document.getElementById('priceMonthHalf')?.value) || 15000),
    '1': Math.max(0, Number(document.getElementById('priceMonth1').value) || 25000),
    '2': Math.max(0, Number(document.getElementById('priceMonth2').value) || 45000),
    '3': Math.max(0, Number(document.getElementById('priceMonth3').value) || 65000),
    '6': Math.max(0, Number(document.getElementById('priceMonth6').value) || 120000),
    '12': Math.max(0, Number(document.getElementById('priceMonth12').value) || 220000)
  };

  localStorage.setItem(STORAGE_KEYS.GYM_PROFILE, JSON.stringify(gymProfile));
  applyGymBrandingToUI();
  logActivity('تم تحديث تخصيص اسم الجيم وأسعار الاشتراكات الافتراضية');
  showToast('تم حفظ تخصيص القاعة وأسعار الاشتراكات بنجاح ⚙️✅', 'success');
}
