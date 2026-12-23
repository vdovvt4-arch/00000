/* =========================================================
   js/main-studio.js — محرك الواجهة الرئيسية المطور (Power Gym Studio v6.0)
   * نظام تعدد الشاشات الرئيسية (القيادة · بوابة الاستقبال · المشتركون · التحليلات والأبطال)
   * بوابة فحص وتسجيل دخول فوري بالباركود أو الكود أو الهاتف أو الاسم + كاميرا QR
   * 3 ثيمات فخمة للواجهة الرئيسية + قائمة جانبية قابلة للطي على الحاسوب
   * مركز تحليلات الأقسام ولوحة شرف الأبطال والتحصيل السريع للذمم
   ========================================================= */
(function () {
  'use strict';

  const THEME_KEY = 'pg_studio_theme_v1';
  const COLLAPSE_KEY = 'pg_sidebar_collapsed_v1';
  const WS_KEY = 'pg_active_workspace_v1';
  const THEMES = [
    { id: 'gold', label: 'الذهبي الملكي (Obsidian Gold)', icon: 'fa-crown' },
    { id: 'emerald', label: 'الزمردي الرياضي (Neon Emerald)', icon: 'fa-bolt' },
    { id: 'light', label: 'النهاري الساطع (Daylight)', icon: 'fa-sun' }
  ];

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let activeWorkspace = 'members';
  let gateStream = null;
  let gateTimer = null;
  let gateSoundOn = localStorage.getItem('pg_gate_sound_v1') !== '0';
  let bulkSelectMode = false;
  let bulkSelectedIds = new Set();

  function playGateTone(kind) {
    if (!gateSoundOn) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const now = ctx.currentTime;
      const notes = kind === 'ok' ? [587.33, 880] : [310, 220];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = kind === 'ok' ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.11);
        gain.gain.setValueAtTime(0.12, now + i * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.11);
        osc.stop(now + i * 0.11 + 0.17);
      });
    } catch { /* ignore */ }
  }

  window.pgToggleGateSound = function () {
    gateSoundOn = !gateSoundOn;
    try { localStorage.setItem('pg_gate_sound_v1', gateSoundOn ? '1' : '0'); } catch { /* ignore */ }
    const btn = $('pgGateSoundBtn');
    if (btn) {
      btn.innerHTML = `<i class="fa-solid ${gateSoundOn ? 'fa-volume-high text-amber-300' : 'fa-volume-xmark text-zinc-500'}"></i>`;
    }
    showToast?.(gateSoundOn ? 'تم تفعيل جرس بوابة الاستقبال 🔊' : 'تم كتم صوت البوابة 🔇', 'info');
  };

  /* ---------------- 1. Theme & Collapsible Sidebar ---------------- */
  function syncStudioThemeMeta(themeId) {
    const meta = document.getElementById('pgThemeColorMeta') || document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    meta.content = themeId === 'light' ? '#f8fafc' : (themeId === 'emerald' ? '#050a08' : '#07070b');
  }

  function applySavedLayoutPrefs() {
    try {
      const th = localStorage.getItem(THEME_KEY) || 'gold';
      if (THEMES.some(t => t.id === th)) {
        document.documentElement.setAttribute('data-pg-theme', th);
        syncStudioThemeMeta(th);
      }
      const collapsed = localStorage.getItem(COLLAPSE_KEY) === '1';
      document.body.classList.toggle('pg-sidebar-collapsed', collapsed);
      updateCollapseIcon(collapsed);
    } catch { /* ignore */ }
  }

  function updateCollapseIcon(collapsed) {
    const ic = $('pgSidebarCollapseIcon');
    if (ic) ic.className = collapsed ? 'fa-solid fa-angles-left text-xs' : 'fa-solid fa-angles-right text-xs';
  }

  window.pgToggleSidebarCollapse = function () {
    const next = !document.body.classList.contains('pg-sidebar-collapsed');
    document.body.classList.toggle('pg-sidebar-collapsed', next);
    updateCollapseIcon(next);
    try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0'); } catch { /* ignore */ }
  };

  window.pgCycleStudioTheme = function () {
    const cur = document.documentElement.getAttribute('data-pg-theme') || 'gold';
    const idx = THEMES.findIndex(t => t.id === cur);
    const next = THEMES[(idx + 1) % THEMES.length];
    document.documentElement.setAttribute('data-pg-theme', next.id);
    syncStudioThemeMeta(next.id);
    try { localStorage.setItem(THEME_KEY, next.id); } catch { /* ignore */ }
    if (typeof showToast === 'function') {
      showToast(`تم تفعيل مظهر: ${next.label} ✨`, 'info');
    }
  };

  /* ---------------- 2. Live Baghdad Clock ---------------- */
  function updateLiveClock() {
    const el = $('pgLiveClockBadge');
    if (!el) return;
    try {
      const now = new Date();
      const timeStr = new Intl.DateTimeFormat('ar-IQ', {
        timeZone: 'Asia/Baghdad',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      }).format(now);
      const hour24 = Number(new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Baghdad',
        hour: 'numeric',
        hour12: false
      }).format(now));
      const shift = (hour24 >= 6 && hour24 < 16) ? 'شفت صباحي ☀️' : 'شفت مسائي 🌙';
      el.innerHTML = `<i class="fa-regular fa-clock"></i><span>${esc(timeStr)} · ${shift}</span>`;
    } catch { /* ignore */ }
  }

  /* ---------------- 3. Multi-Workspace Switcher ---------------- */
  window.pgToggleAdvancedFilters = function () {
    const panel = $('pgAdvancedFilterPanel');
    const btn = $('pgAdvFilterToggleBtn');
    if (!panel) return;
    const willOpen = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !willOpen);
    if (btn) {
      btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      btn.classList.toggle('border-amber-400/50', willOpen);
      btn.classList.toggle('text-amber-300', willOpen);
    }
  };

  window.pgSwitchWorkspace = function (ws) {
    const normalized = ws === 'insights' ? 'all' : ws;
    const valid = ['members', 'gate', 'all'];
    activeWorkspace = valid.includes(normalized) ? normalized : 'members';
    try { sessionStorage.setItem(WS_KEY, activeWorkspace); } catch { /* ignore */ }

    if (activeWorkspace !== 'gate') stopGateCamera();

    const overview = $('pgOverviewSection');
    const gate = $('pgGateWorkspace');
    const insights = $('pgInsightsWorkspace');
    const members = $('pgMembersSection');

    if (members) members.classList.toggle('hidden', activeWorkspace !== 'members');
    if (gate) gate.classList.toggle('hidden', activeWorkspace !== 'gate');
    if (overview) overview.classList.toggle('hidden', activeWorkspace !== 'all');
    if (insights) insights.classList.toggle('hidden', activeWorkspace !== 'all');

    document.querySelectorAll('[data-ws-tab]').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.wsTab === activeWorkspace);
    });
    document.querySelectorAll('[data-ws-link]').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.wsLink === activeWorkspace);
    });

    const mnavMap = { members: 'mnav-players', gate: 'mnav-attendance', all: 'mnav-insights' };
    if (typeof window.setMobileNavActive === 'function' && mnavMap[activeWorkspace]) {
      window.setMobileNavActive(mnavMap[activeWorkspace]);
    }
    renderExecutivePulseBar();

    if (activeWorkspace === 'gate') {
      renderGateTodayFeed();
      setTimeout(() => $('pgGateSearchInput')?.focus(), 60);
    } else if (activeWorkspace === 'all') {
      renderInsightsHub();
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /* ---------------- 4. Reception Gate Pass & Hero Quick Check-In ---------------- */
  function findPlayerByRawQuery(raw) {
    let q = String(raw || '').trim();
    if (!q) return null;
    if (q.startsWith('PowerGym|')) {
      q = String(q.split('|')[1] || '').trim();
    }
    const lower = q.toLowerCase();
    const list = typeof players !== 'undefined' && Array.isArray(players) ? players : [];
    return (
      list.find(p => String(p.id) === q) ||
      list.find(p => String(p.code || '').toLowerCase() === lower) ||
      list.find(p => String(p.phone || '') === q) ||
      list.find(p => String(p.name || '').toLowerCase() === lower) ||
      list.find(p => String(p.name || '').toLowerCase().includes(lower) || String(p.phone || '').includes(q))
    );
  }

  function performSmartCheckIn(player) {
    const today = typeof getTodayDateString === 'function' ? getTodayDateString() : new Date().toISOString().slice(0, 10);
    const frozenSet = typeof getFrozenPlayerIdSet === 'function' ? getFrozenPlayerIdSet() : new Set();
    const isFrozen = frozenSet.has(String(player.id));
    const sub = typeof getSubscriptionStatus === 'function' ? getSubscriptionStatus(player.endDate) : { status: 'active', label: 'فعال', diffDays: 10 };

    if (isFrozen) {
      return { allowed: false, reason: 'frozen', player, sub };
    }
    if (sub.status === 'expired') {
      return { allowed: false, reason: 'expired', player, sub };
    }

    const alreadyToday = player.lastCheckIn === today;
    if (!alreadyToday) {
      player.attendanceCount = (Number(player.attendanceCount) || 0) + 1;
      player.lastCheckIn = today;
      player.updatedAt = new Date().toISOString();

      try {
        const att = JSON.parse(localStorage.getItem('pg_attendance_v1') || '[]');
        if (Array.isArray(att)) {
          att.unshift({
            id: 'att_' + Date.now(),
            playerId: player.id,
            code: player.code,
            name: player.name,
            date: today,
            time: new Date().toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit' }),
            type: 'in'
          });
          localStorage.setItem('pg_attendance_v1', JSON.stringify(att));
        }
      } catch { /* ignore */ }

      if (typeof savePlayersToStorage === 'function') savePlayersToStorage();
      if (typeof logActivity === 'function') logActivity(`تسجيل دخول بوابة الاستقبال: ${player.name} (${player.code || ''})`);
    }

    return { allowed: true, alreadyToday, player, sub };
  }

  window.pgSubmitHeroQuickCheck = function (event) {
    event.preventDefault();
    const inp = $('pgHeroQuickCheckInput');
    const fb = $('pgHeroGateFeedback');
    if (!inp || !fb) return;

    const q = inp.value.trim();
    if (!q) return;
    const player = findPlayerByRawQuery(q);
    fb.classList.remove('hidden');

    if (!player) {
      fb.className = 'rounded-xl px-3 py-2 text-xs font-bold bg-rose-950/70 border border-rose-500/40 text-rose-200';
      fb.innerHTML = `<i class="fa-solid fa-circle-exclamation ml-1"></i> لم يتم العثور على مشترك مطابق لـ "${esc(q)}"`;
      return;
    }

    const res = performSmartCheckIn(player);
    inp.value = '';

    if (!res.allowed) {
      const safeId = typeof sanitizeId === 'function' ? sanitizeId(player.id) : player.id;
      fb.className = 'rounded-xl px-3 py-2 text-xs font-bold bg-rose-950/80 border border-rose-500/50 text-rose-200 flex items-center justify-between gap-2';
      fb.innerHTML = `
        <span>⛔ <b>${esc(player.name)}</b> — ${res.reason === 'frozen' ? 'الاشتراك مجمّد حالياً ❄️' : `منتهي (${esc(res.sub.label)})`}</span>
        <button type="button" onclick="openRenewModal('${safeId}')" class="rounded-lg bg-amber-400 text-zinc-950 px-2.5 py-1 text-[11px] font-black shrink-0">تجديد الآن</button>
      `;
      return;
    }

    const debtWarn = Number(player.debtAmount) > 0 ? ` · <span class="text-amber-300">بذمته ${Number(player.debtAmount).toLocaleString('en-US')} د.ع</span>` : '';
    fb.className = 'rounded-xl px-3 py-2 text-xs font-bold bg-emerald-950/80 border border-emerald-500/45 text-emerald-200 flex items-center justify-between gap-2';
    fb.innerHTML = `
      <span>✅ <b>${esc(player.name)}</b> — ${res.alreadyToday ? 'مسجّل حضوره اليوم مسبقاً' : 'تم تسجيل الدخول بنجاح'} (${esc(res.sub.label)})${debtWarn}</span>
      <span class="text-[11px] font-black text-emerald-300 shrink-0">#${Number(player.attendanceCount || 1)}</span>
    `;
  };

  window.pgRenderGateSuggestions = function (val) {
    const box = $('pgGateSuggestions');
    if (!box) return;
    const q = String(val || '').trim().toLowerCase();
    if (!q) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    const list = (typeof players !== 'undefined' ? players : []).filter(p =>
      p.name.toLowerCase().includes(q) ||
      p.phone.includes(q) ||
      (p.code && p.code.toLowerCase().includes(q))
    ).slice(0, 6);

    if (!list.length) {
      box.classList.add('hidden');
      return;
    }

    box.classList.remove('hidden');
    box.innerHTML = list.map(p => {
      const sub = typeof getSubscriptionStatus === 'function' ? getSubscriptionStatus(p.endDate) : { label: '' };
      const safeId = typeof sanitizeId === 'function' ? sanitizeId(p.id) : p.id;
      return `
        <button type="button" onclick="pgSelectGatePlayer('${safeId}')" class="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-right hover:bg-zinc-900 transition">
          <div class="min-w-0">
            <p class="text-xs font-black text-white truncate">${esc(p.name)} <span class="text-[10px] text-amber-300" dir="ltr">(${esc(p.code || '')})</span></p>
            <p class="text-[10px] text-zinc-400" dir="ltr">${esc(p.phone)}</p>
          </div>
          <span class="text-[10px] font-bold text-zinc-300 shrink-0">${esc(sub.label)}</span>
        </button>
      `;
    }).join('');
  };

  window.pgSelectGatePlayer = function (playerId) {
    $('pgGateSuggestions')?.classList.add('hidden');
    if ($('pgGateSearchInput')) $('pgGateSearchInput').value = '';
    const p = (typeof players !== 'undefined' ? players : []).find(x => String(x.id) === String(playerId));
    if (p) renderGatePassForPlayer(p);
  };

  window.pgSubmitGateDesk = function (event) {
    event.preventDefault();
    const inp = $('pgGateSearchInput');
    if (!inp || !inp.value.trim()) return;
    const q = inp.value.trim();
    $('pgGateSuggestions')?.classList.add('hidden');
    const p = findPlayerByRawQuery(q);
    if (!p) {
      const card = $('pgGatePassResult');
      if (card) {
        card.className = 'pg-gate-pass pg-gate-pass--denied text-center py-6';
        card.innerHTML = `
          <i class="fa-solid fa-user-xmark text-3xl text-rose-400 mb-2"></i>
          <h3 class="text-base font-black text-white">لم يتم العثور على مشترك مطابق</h3>
          <p class="text-xs text-rose-200 mt-1">لا يوجد سجل للكود أو الاسم "${esc(q)}"</p>
        `;
      }
      return;
    }
    inp.value = '';
    renderGatePassForPlayer(p);
  };

  function renderGatePassForPlayer(player) {
    const card = $('pgGatePassResult');
    if (!card) return;
    const res = performSmartCheckIn(player);
    playGateTone(res.allowed ? 'ok' : 'denied');
    const safeId = typeof sanitizeId === 'function' ? sanitizeId(player.id) : player.id;
    const avatarSrc = typeof sanitizePhotoSource === 'function' ? sanitizePhotoSource(player.photo) : '';
    const hasDebt = Number(player.debtAmount) > 0;

    if (!res.allowed) {
      card.className = `pg-gate-pass ${res.reason === 'frozen' ? 'pg-gate-pass--warn' : 'pg-gate-pass--denied'}`;
      card.innerHTML = `
        <div class="flex flex-col sm:flex-row items-center gap-4 text-center sm:text-right">
          <img src="${avatarSrc}" alt="" class="w-20 h-20 rounded-2xl object-cover border-2 border-rose-400 shrink-0">
          <div class="flex-1 min-w-0">
            <span class="inline-flex items-center gap-1.5 rounded-full bg-rose-500 text-white px-3 py-0.5 text-xs font-black">
              <i class="fa-solid fa-ban"></i> ${res.reason === 'frozen' ? 'الاشتراك مجمّد مؤقتاً ❄️' : 'غير مسموح — الاشتراك منتهي ✕'}
            </span>
            <h3 class="text-xl font-black text-white mt-1.5">${esc(player.name)}</h3>
            <p class="text-xs text-rose-200 mt-0.5">${esc(player.planType || '')} · انتهى بتاريخ <b dir="ltr">${esc(player.endDate)}</b> (${esc(res.sub.label)})</p>
            ${hasDebt ? `<p class="text-xs font-black text-amber-300 mt-1">⚠️ بذمته دين سابق: ${Number(player.debtAmount).toLocaleString('en-US')} د.ع</p>` : ''}
          </div>
          <div class="flex sm:flex-col gap-2 w-full sm:w-auto">
            ${res.reason === 'frozen'
              ? `<button type="button" onclick="openFreezeModal?.()" class="flex-1 gold-gradient rounded-xl px-4 py-2.5 text-xs font-black">إلغاء التجميد</button>`
              : `<button type="button" onclick="openRenewModal('${safeId}')" class="flex-1 gold-gradient rounded-xl px-4 py-2.5 text-xs font-black"><i class="fa-solid fa-arrows-rotate ml-1"></i> تجديد فوري</button>`}
            <button type="button" onclick="openPlayerProfileModal('${safeId}')" class="rounded-xl bg-zinc-800 px-3.5 py-2.5 text-xs font-bold text-zinc-200">الملف 360°</button>
          </div>
        </div>
      `;
    } else {
      card.className = 'pg-gate-pass pg-gate-pass--ok';
      card.innerHTML = `
        <div class="flex flex-col sm:flex-row items-center gap-4 text-center sm:text-right">
          <img src="${avatarSrc}" alt="" class="w-20 h-20 rounded-2xl object-cover border-2 border-emerald-400 shrink-0">
          <div class="flex-1 min-w-0">
            <span class="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 text-zinc-950 px-3 py-0.5 text-xs font-black">
              <i class="fa-solid fa-circle-check"></i> ${res.alreadyToday ? 'مسموح الدخول (مسجّل حضوره اليوم)' : 'مسموح الدخول — تم تسجيل الحضور ✓'}
            </span>
            <h3 class="text-xl font-black text-white mt-1.5">${esc(player.name)} <span class="text-xs text-amber-300 font-bold" dir="ltr">(${esc(player.code || '')})</span></h3>
            <p class="text-xs text-emerald-200 mt-0.5">${esc(player.planType || '')} · ${esc(res.sub.label)} (لغاية <span dir="ltr">${esc(player.endDate)}</span>)</p>
            <div class="flex flex-wrap justify-center sm:justify-start items-center gap-2 mt-2 text-xs">
              <span class="rounded-lg bg-black/40 px-2.5 py-1 font-bold text-white">🔥 التمرين رقم: <b class="text-amber-300">${Number(player.attendanceCount || 1)}</b></span>
              ${hasDebt ? `<button type="button" onclick="openFinanceModal('debts')" class="rounded-lg bg-rose-500/25 border border-rose-400/50 px-2.5 py-1 font-black text-rose-200">💰 متبقي بذمته: ${Number(player.debtAmount).toLocaleString('en-US')} د.ع</button>` : '<span class="rounded-lg bg-emerald-500/15 px-2.5 py-1 font-bold text-emerald-300">خالي الذمة المالية ✓</span>'}
            </div>
          </div>
          <div class="flex sm:flex-col gap-2 w-full sm:w-auto">
            <button type="button" onclick="openPlayerProfileModal('${safeId}')" class="rounded-xl bg-zinc-900/90 border border-zinc-700 hover:border-amber-400 px-3.5 py-2 text-xs font-bold text-white">الملف الشامل</button>
            <button type="button" onclick="openPlayerCourseModal('${safeId}')" class="rounded-xl bg-zinc-900/90 border border-zinc-700 px-3.5 py-2 text-xs font-bold text-amber-300">الكورس</button>
          </div>
        </div>
      `;
    }

    renderGateTodayFeed();
  }

  function stopGateCamera() {
    if (gateTimer) clearInterval(gateTimer);
    if (gateStream) gateStream.getTracks().forEach(t => t.stop());
    gateTimer = null;
    gateStream = null;
    const wrap = $('pgGateScannerWrap');
    if (wrap) { wrap.classList.add('hidden'); wrap.innerHTML = ''; }
  }

  window.pgToggleGateCamera = async function () {
    const wrap = $('pgGateScannerWrap');
    if (!wrap) return;
    if (gateStream) {
      stopGateCamera();
      return;
    }
    if (!('BarcodeDetector' in window)) {
      const inp = $('pgGateSearchInput');
      if (inp) inp.focus();
      showToast?.('مسح QR بالكاميرا المباشرة غير متاح في متصفح الآيفون — اكتب الكود أو الاسم هنا لتسجيل الحضور فوراً.', 'warning');
      return;
    }
    try {
      gateStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      wrap.classList.remove('hidden');
      wrap.innerHTML = '<video id="pgGateVideo" autoplay playsinline muted class="w-full max-h-60 rounded-xl object-cover"></video>';
      const vid = $('pgGateVideo');
      vid.srcObject = gateStream;
      const detector = new BarcodeDetector({ formats: ['qr_code'] });
      gateTimer = setInterval(async () => {
        try {
          const codes = await detector.detect(vid);
          if (codes[0]?.rawValue) {
            const p = findPlayerByRawQuery(codes[0].rawValue);
            stopGateCamera();
            if (p) renderGatePassForPlayer(p);
            else showToast?.('لم يتم التعرف على باركود اللاعب', 'error');
          }
        } catch { /* ignore */ }
      }, 450);
    } catch {
      showToast?.('تعذر تشغيل الكاميرا — تأكد من منح الصلاحية', 'error');
    }
  };

  function renderGateTodayFeed() {
    const today = typeof getTodayDateString === 'function' ? getTodayDateString() : '';
    const listBox = $('pgGateTodayList');
    const countBadge = $('pgGateTodayCount');
    const wsGateBadge = $('wsGateBadge');

    let logs = [];
    try {
      const raw = JSON.parse(localStorage.getItem('pg_attendance_v1') || '[]');
      if (Array.isArray(raw)) logs = raw.filter(a => a.date === today);
    } catch { logs = []; }

    const list = typeof players !== 'undefined' && Array.isArray(players) ? players : [];
    const seenIds = new Set(logs.map(l => String(l.playerId)));
    list.filter(p => p.lastCheckIn === today && !seenIds.has(String(p.id))).forEach(p => {
      logs.push({ playerId: p.id, name: p.name, code: p.code, time: 'اليوم' });
    });

    if (countBadge) countBadge.textContent = logs.length;
    if (wsGateBadge) wsGateBadge.textContent = logs.length;

    if (!listBox) return;
    if (!logs.length) {
      listBox.innerHTML = `<div class="rounded-2xl border border-dashed border-zinc-800 p-8 text-center text-xs text-zinc-500">لم يسجل أي مشترك حضوره اليوم بعد</div>`;
      return;
    }

    listBox.innerHTML = logs.slice(0, 40).map(item => {
      const safeId = typeof sanitizeId === 'function' ? sanitizeId(item.playerId || '') : '';
      return `
        <div onclick="${safeId ? `openPlayerProfileModal('${safeId}')` : ''}" class="cursor-pointer flex items-center justify-between gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/80 hover:border-amber-500/35 px-3.5 py-2.5 transition">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center text-xs shrink-0"><i class="fa-solid fa-check"></i></span>
            <div class="min-w-0">
              <p class="text-xs font-black text-white truncate">${esc(item.name || 'مشترك')}</p>
              <p class="text-[10px] text-amber-300 font-bold" dir="ltr">${esc(item.code || '')}</p>
            </div>
          </div>
          <span class="text-[11px] font-bold text-zinc-400 shrink-0">${esc(item.time || '')}</span>
        </div>
      `;
    }).join('');
  }

  /* ---------------- 5. Executive Insights & Hall of Fame ---------------- */
  function renderInsightsHub() {
    const box = $('pgInsightsContent');
    if (!box) return;
    const list = typeof players !== 'undefined' && Array.isArray(players) ? players : [];
    const total = Math.max(1, list.length);
    const fin = typeof calculateFinancialMetrics === 'function'
      ? calculateFinancialMetrics()
      : { playersPaidTotal: 0, txIncome: 0, txExpense: 0, netProfit: 0, totalDebt: 0 };

    // Group by plan
    const planMap = {};
    list.forEach(p => {
      const k = p.planType || 'حديد عام (كمال أجسام)';
      if (!planMap[k]) planMap[k] = { count: 0, paid: 0 };
      planMap[k].count++;
      planMap[k].paid += Number(p.paidAmount) || 0;
    });
    const planEntries = Object.entries(planMap).sort((a, b) => b[1].count - a[1].count);

    // Top 6 Athletes by attendance
    const champions = list.slice()
      .sort((a, b) => (Number(b.attendanceCount) || 0) - (Number(a.attendanceCount) || 0))
      .slice(0, 6);

    // Active debtors
    const debtors = list.filter(p => (Number(p.debtAmount) || 0) > 0)
      .sort((a, b) => (Number(b.debtAmount) || 0) - (Number(a.debtAmount) || 0))
      .slice(0, 6);

    const isMgr = !window.pgAuth || window.pgAuth.isManager();

    box.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <!-- توزيع الأقسام -->
        <div class="card-bg rounded-3xl p-5 space-y-3.5">
          <div class="flex items-center justify-between border-b border-zinc-800 pb-3">
            <h3 class="text-sm sm:text-base font-black text-white flex items-center gap-2">
              <i class="fa-solid fa-layer-group text-amber-400"></i>
              <span>توزيع المشتركين والإيرادات حسب القسم</span>
            </h3>
            <span class="text-xs font-bold text-zinc-400">${list.length} مشترك</span>
          </div>
          <div class="space-y-3">
            ${planEntries.length ? planEntries.map(([planName, stat]) => {
              const pct = Math.round((stat.count / total) * 100);
              return `
                <div class="space-y-1">
                  <div class="flex items-center justify-between text-xs">
                    <span class="font-black text-white">${esc(planName)}</span>
                    <span class="text-zinc-300 font-bold">${stat.count} مشترك (${pct}%) · <b class="text-emerald-400">${stat.paid.toLocaleString('en-US')} د.ع</b></span>
                  </div>
                  <div class="h-2.5 w-full rounded-full bg-zinc-900 overflow-hidden">
                    <div class="h-full rounded-full gold-gradient" style="width:${Math.max(4, pct)}%"></div>
                  </div>
                </div>
              `;
            }).join('') : '<p class="text-xs text-zinc-500 text-center py-6">لا توجد بيانات أقسام بعد</p>'}
          </div>
        </div>

        <!-- لوحة شرف الأبطال الأكثر التزاماً -->
        <div class="card-bg rounded-3xl p-5 space-y-3.5">
          <div class="flex items-center justify-between border-b border-zinc-800 pb-3">
            <h3 class="text-sm sm:text-base font-black text-white flex items-center gap-2">
              <i class="fa-solid fa-trophy text-amber-400"></i>
              <span>لوحة شرف الأبطال الأكثر التزاماً 🔥</span>
            </h3>
            <span class="text-[11px] font-bold text-amber-300">حسب عدد التمارين</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            ${champions.length ? champions.map((p, idx) => {
              const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
              const safeId = typeof sanitizeId === 'function' ? sanitizeId(p.id) : p.id;
              return `
                <div onclick="openPlayerProfileModal('${safeId}')" class="cursor-pointer flex items-center justify-between gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/80 hover:border-amber-400/40 p-3 transition">
                  <div class="flex items-center gap-2.5 min-w-0">
                    <span class="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-300 font-black text-xs flex items-center justify-center shrink-0">${medal}</span>
                    <div class="min-w-0">
                      <p class="text-xs font-black text-white truncate">${esc(p.name)}</p>
                      <p class="text-[10px] text-zinc-400 truncate">${esc(p.planType || '')}</p>
                    </div>
                  </div>
                  <span class="rounded-lg bg-emerald-500/15 px-2 py-1 text-[11px] font-black text-emerald-300 shrink-0">${Number(p.attendanceCount || 0)} تمرين</span>
                </div>
              `;
            }).join('') : '<p class="col-span-full text-xs text-zinc-500 text-center py-6">ابدأ بتسجيل حضور اللاعبين لظهور لوحة الشرف</p>'}
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <!-- التحصيل السريع للديون -->
        <div class="card-bg rounded-3xl p-5 space-y-3.5">
          <div class="flex items-center justify-between border-b border-zinc-800 pb-3">
            <h3 class="text-sm sm:text-base font-black text-white flex items-center gap-2">
              <i class="fa-solid fa-hand-holding-dollar text-rose-400"></i>
              <span>أعلى الذمم المالية المستحقة</span>
            </h3>
            <button type="button" onclick="openFinanceModal('debts')" class="text-xs font-black text-amber-300 hover:underline">إدارة كل الديون ←</button>
          </div>
          <div class="space-y-2">
            ${debtors.length ? debtors.map(p => {
              const safeId = typeof sanitizeId === 'function' ? sanitizeId(p.id) : p.id;
              return `
                <div class="flex items-center justify-between gap-2 rounded-2xl border border-rose-500/25 bg-zinc-900/80 p-3">
                  <div class="min-w-0">
                    <p class="text-xs font-black text-white truncate">${esc(p.name)}</p>
                    <p class="text-[11px] font-black text-rose-400 mt-0.5">${Number(p.debtAmount).toLocaleString('en-US')} د.ع</p>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <button type="button" onclick="settlePlayerDebtFull?.('${safeId}')" class="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 px-2.5 py-1.5 text-[11px] font-black">تسديد كامل ✓</button>
                    <button type="button" onclick="sendPlayerDebtReminderById?.('${safeId}', 'whatsapp')" class="rounded-lg bg-zinc-800 hover:bg-zinc-700 text-emerald-300 px-2.5 py-1.5 text-[11px] font-bold"><i class="fa-brands fa-whatsapp"></i></button>
                  </div>
                </div>
              `;
            }).join('') : '<div class="rounded-2xl bg-emerald-950/20 border border-emerald-500/25 p-5 text-center text-xs font-bold text-emerald-300">ممتاز! لا توجد أي ديون معلقة على المشتركين حالياً ✓</div>'}
          </div>
        </div>

        <!-- بوابة الأدوات التنفيذية والمحاسبية -->
        <div class="card-bg rounded-3xl p-5 space-y-3.5">
          <div class="flex items-center justify-between border-b border-zinc-800 pb-3">
            <h3 class="text-sm sm:text-base font-black text-white flex items-center gap-2">
              <i class="fa-solid fa-cubes text-amber-400"></i>
              <span>مركز الأدوات التنفيذية والمحاسبية</span>
            </h3>
            ${isMgr ? `<span class="text-xs font-black text-emerald-400">صافي الربح: ${fin.netProfit.toLocaleString('en-US')} د.ع</span>` : ''}
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-right">
            ${isMgr ? `
              <button type="button" onclick="openSmartAccountingModal?.()" class="rounded-2xl border border-zinc-800 bg-zinc-900/85 hover:border-amber-400/45 p-3 space-y-1">
                <i class="fa-solid fa-calculator text-amber-400 text-base"></i>
                <p class="text-xs font-black text-white">المحاسب الذكي</p>
                <p class="text-[10px] text-zinc-400">تقارير وأرشفة مالية</p>
              </button>
              <button type="button" onclick="pgDailyClose?.()" class="rounded-2xl border border-zinc-800 bg-zinc-900/85 hover:border-amber-400/45 p-3 space-y-1">
                <i class="fa-solid fa-cash-register text-emerald-400 text-base"></i>
                <p class="text-xs font-black text-white">إغلاق الصندوق</p>
                <p class="text-[10px] text-zinc-400">جرد النقد اليومي</p>
              </button>
            ` : ''}
            <button type="button" onclick="openReceiptsModal?.()" class="rounded-2xl border border-zinc-800 bg-zinc-900/85 hover:border-amber-400/45 p-3 space-y-1">
              <i class="fa-solid fa-receipt text-amber-300 text-base"></i>
              <p class="text-xs font-black text-white">الوصولات الرسمية</p>
              <p class="text-[10px] text-zinc-400">طباعة وسجل الفواتير</p>
            </button>
            <button type="button" onclick="openMonthlyReportModal?.()" class="rounded-2xl border border-zinc-800 bg-zinc-900/85 hover:border-amber-400/45 p-3 space-y-1">
              <i class="fa-solid fa-file-lines text-sky-400 text-base"></i>
              <p class="text-xs font-black text-white">التقرير الشهري</p>
              <p class="text-[10px] text-zinc-400">كشف شامل للطباعة</p>
            </button>
            <button type="button" onclick="pgOpenInventory?.()" class="rounded-2xl border border-zinc-800 bg-zinc-900/85 hover:border-amber-400/45 p-3 space-y-1">
              <i class="fa-solid fa-boxes-stacked text-emerald-300 text-base"></i>
              <p class="text-xs font-black text-white">المخزن والمبيعات</p>
              <p class="text-[10px] text-zinc-400">بيع مباشر وجرد</p>
            </button>
            <button type="button" onclick="openSmartGymToolsModal?.()" class="rounded-2xl border border-zinc-800 bg-zinc-900/85 hover:border-amber-400/45 p-3 space-y-1">
              <i class="fa-solid fa-dumbbell text-rose-400 text-base"></i>
              <p class="text-xs font-black text-white">حاسبات الحديد والدايت</p>
              <p class="text-[10px] text-zinc-400">1RM · السعرات · البروتين</p>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  /* ---------------- 6. Today Ops Strip & Bulk Selection ---------------- */
  function renderTodayOpsBar() {
    const box = $('pgTodayOpsBar');
    if (!box) return;
    const today = typeof getTodayDateString === 'function' ? getTodayDateString() : '';
    const list = typeof players !== 'undefined' && Array.isArray(players) ? players : [];

    const newToday = list.filter(p => p.startDate === today).length;
    const renewalsToday = Array.isArray(financeLedger?.renewals)
      ? financeLedger.renewals.filter(r => r.date === today).length
      : 0;

    let salesToday = 0;
    try {
      const salesArr = JSON.parse(localStorage.getItem('pg_sales_v1') || '[]');
      if (Array.isArray(salesArr)) {
        salesToday = salesArr.filter(s => s.date === today).reduce((s, x) => s + (Number(x.total) || 0), 0);
      }
    } catch { /* ignore */ }

    const absentCount = list.filter(p => {
      if (!p.endDate || p.endDate < today) return false;
      const last = p.lastCheckIn || p.startDate;
      if (!last) return false;
      const diff = Math.round((new Date(today + 'T00:00:00Z') - new Date(String(last).slice(0, 10) + 'T00:00:00Z')) / 86400000);
      return diff >= 7;
    }).length;

    box.innerHTML = `
      <div class="card-bg rounded-2xl p-3.5 flex items-center justify-between gap-2">
        <div>
          <span class="block text-[10px] font-bold text-zinc-400">تسجيلات اليوم الجديدة</span>
          <strong class="text-lg font-black text-emerald-400 mt-0.5 block">${newToday} مشترك</strong>
        </div>
        <span class="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center"><i class="fa-solid fa-user-check"></i></span>
      </div>
      <div class="card-bg rounded-2xl p-3.5 flex items-center justify-between gap-2">
        <div>
          <span class="block text-[10px] font-bold text-zinc-400">تجديدات اليوم</span>
          <strong class="text-lg font-black text-amber-300 mt-0.5 block">${renewalsToday} اشتراك</strong>
        </div>
        <span class="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center"><i class="fa-solid fa-arrows-rotate"></i></span>
      </div>
      <button type="button" onclick="pgOpenInventory?.()" class="card-bg rounded-2xl p-3.5 flex items-center justify-between gap-2 text-right hover:border-amber-400/40">
        <div>
          <span class="block text-[10px] font-bold text-zinc-400">مبيعات المخزن اليوم</span>
          <strong class="text-base font-black text-sky-300 mt-0.5 block">${salesToday.toLocaleString('en-US')} د.ع</strong>
        </div>
        <span class="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center"><i class="fa-solid fa-boxes-stacked"></i></span>
      </button>
      <button type="button" onclick="openSmartWhatsAppCenter?.('absent')" class="card-bg rounded-2xl p-3.5 flex items-center justify-between gap-2 text-right hover:border-rose-400/40">
        <div>
          <span class="block text-[10px] font-bold text-zinc-400">غائبون (7+ أيام)</span>
          <strong class="text-lg font-black ${absentCount > 0 ? 'text-rose-400' : 'text-zinc-300'} mt-0.5 block">${absentCount} لاعب</strong>
        </div>
        <span class="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center"><i class="fa-solid fa-user-clock"></i></span>
      </button>
    `;
  }

  function decorateBulkCheckboxes() {
    const bar = $('pgBulkActionBar');
    const btn = $('pgBulkModeBtn');
    if (btn) {
      btn.className = bulkSelectMode
        ? 'gold-gradient px-3 py-1.5 rounded-xl font-black flex items-center gap-1.5 transition'
        : 'bg-zinc-900 hover:border-amber-400/45 text-zinc-200 border border-zinc-700 px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition';
    }
    if (!bar) return;

    if (!bulkSelectMode) {
      bar.classList.add('hidden');
      document.querySelectorAll('.pg-bulk-chk-wrap').forEach(el => el.remove());
      return;
    }

    bar.classList.remove('hidden');
    bar.innerHTML = `
      <div class="flex items-center gap-2">
        <span class="rounded-lg bg-amber-500/20 text-amber-300 px-2.5 py-1 font-black">المحدد: ${bulkSelectedIds.size} مشترك</span>
        <button type="button" onclick="pgBulkSelectAllVisible()" class="rounded-lg bg-zinc-800 hover:bg-zinc-700 px-2.5 py-1 font-bold text-zinc-200">تحديد الكل</button>
        <button type="button" onclick="pgBulkClearSelection()" class="rounded-lg bg-zinc-800 hover:bg-zinc-700 px-2.5 py-1 font-bold text-zinc-400">مسح</button>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <button type="button" onclick="pgBulkCheckInSelected()" class="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-black text-white flex items-center gap-1"><i class="fa-solid fa-calendar-check"></i><span>حضور جماعي</span></button>
        <button type="button" onclick="pgBulkExportSelected()" class="rounded-xl bg-sky-600 hover:bg-sky-500 px-3 py-1.5 font-black text-white flex items-center gap-1"><i class="fa-solid fa-file-csv"></i><span>تصدير المحدد</span></button>
        <button type="button" onclick="pgToggleBulkSelectMode()" class="rounded-xl bg-zinc-800 px-2.5 py-1.5 font-bold text-zinc-300">إنهاء ✕</button>
      </div>
    `;

    document.querySelectorAll('#playersGrid > article.pg-player-card').forEach(card => {
      if (card.querySelector('.pg-bulk-chk-wrap')) return;
      const profBtn = card.querySelector('button[onclick*="openPlayerProfileModal"]');
      const m = profBtn && profBtn.getAttribute('onclick')?.match(/openPlayerProfileModal\('([^']+)'\)/);
      if (!m) return;
      const pid = m[1];
      const wrap = document.createElement('label');
      wrap.className = 'pg-bulk-chk-wrap inline-flex items-center gap-1 cursor-pointer bg-amber-500/15 border border-amber-500/35 rounded-lg px-2 py-0.5 text-[10px] font-black text-amber-300';
      wrap.innerHTML = `<input type="checkbox" ${bulkSelectedIds.has(pid) ? 'checked' : ''} class="accent-amber-400 w-3.5 h-3.5"><span>تحديد</span>`;
      wrap.querySelector('input').addEventListener('change', e => {
        if (e.target.checked) bulkSelectedIds.add(pid);
        else bulkSelectedIds.delete(pid);
        decorateBulkCheckboxes();
      });
      const topRow = card.querySelector('.pg-player-card__top > div');
      if (topRow) topRow.prepend(wrap);
    });
  }

  window.pgDecorateBulkCheckboxes = decorateBulkCheckboxes;

  window.pgToggleBulkSelectMode = function () {
    bulkSelectMode = !bulkSelectMode;
    if (!bulkSelectMode) bulkSelectedIds.clear();
    if (typeof renderPlayers === 'function') renderPlayers({ skipGlobalStats: true });
    else decorateBulkCheckboxes();
  };

  window.pgBulkSelectAllVisible = function () {
    const filteredList = typeof window.pgGetFilteredPlayers === 'function' ? window.pgGetFilteredPlayers() : [];
    if (filteredList.length) {
      filteredList.forEach(p => { if (p && p.id) bulkSelectedIds.add(String(p.id)); });
    } else {
      document.querySelectorAll('#playersGrid button[onclick*="openPlayerProfileModal"]').forEach(btn => {
        const m = btn.getAttribute('onclick')?.match(/openPlayerProfileModal\('([^']+)'\)/);
        if (m) bulkSelectedIds.add(m[1]);
      });
    }
    if (typeof renderPlayers === 'function') renderPlayers({ skipGlobalStats: true });
  };

  window.pgBulkClearSelection = function () {
    bulkSelectedIds.clear();
    if (typeof renderPlayers === 'function') renderPlayers({ skipGlobalStats: true });
  };

  window.pgBulkCheckInSelected = function () {
    if (!bulkSelectedIds.size) { showToast?.('حدّد مشتركاً واحداً على الأقل أولاً', 'warning'); return; }
    let okCount = 0;
    const list = typeof players !== 'undefined' ? players : [];
    bulkSelectedIds.forEach(pid => {
      const p = list.find(x => String(x.id) === String(pid));
      if (p && performSmartCheckIn(p).allowed) okCount++;
    });
    showToast?.(`تم تسجيل حضور ${okCount} مشترك بنجاح 💪`, 'success');
    bulkSelectedIds.clear();
    bulkSelectMode = false;
    if (typeof renderPlayers === 'function') renderPlayers();
  };

  window.pgBulkExportSelected = function () {
    if (!bulkSelectedIds.size) { showToast?.('حدّد مشتركاً واحداً على الأقل للتصدير', 'warning'); return; }
    const list = (typeof players !== 'undefined' ? players : []).filter(p => bulkSelectedIds.has(String(p.id)));
    const headers = ['الكود', 'اسم اللاعب', 'الموبايل', 'القسم', 'البدء', 'الانتهاء', 'المدفوع', 'الدين'];
    const rows = list.map(p => [p.code || '', `"${String(p.name || '').replace(/"/g, '""')}"`, `"${p.phone || ''}"`, `"${p.planType || ''}"`, p.startDate || '', p.endDate || '', p.paidAmount || 0, p.debtAmount || 0]);
    const csv = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `محدد_مشتركي_بور_جم_${typeof getTodayDateString === 'function' ? getTodayDateString() : 'export'}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast?.(`تم تصدير ${list.length} مشترك بنجاح 📊`, 'success');
  };

  function renderExecutivePulseBar() {
    const bar = $('pgExecutivePulseBar');
    if (!bar) return;
    const isMgr = !window.pgAuth || window.pgAuth.isManager();
    const today = typeof getTodayDateString === 'function' ? getTodayDateString() : '';
    const list = typeof players !== 'undefined' && Array.isArray(players) ? players : [];
    const todayCheckIns = list.filter(p => p.lastCheckIn === today).length;
    const fin = typeof calculateFinancialMetrics === 'function' ? calculateFinancialMetrics() : null;
    const fmt = n => (typeof window.pgFormatMoney === 'function' ? window.pgFormatMoney(n, true) : `${Math.round(Number(n) || 0).toLocaleString('en-US')} د.ع`);

    const wsSwitcherHtml = `
      <div class="pg-inline-ws" role="tablist" aria-label="الأقسام الرئيسية">
        <button type="button" onclick="pgSwitchWorkspace('members')" class="pg-inline-ws__btn ${activeWorkspace === 'members' ? 'is-active' : ''}">
          <i class="fa-solid fa-users text-[11px]"></i>
          <span>المشتركون</span>
          <b class="pg-inline-ws__count">${list.length}</b>
        </button>
        <button type="button" onclick="pgSwitchWorkspace('gate')" class="pg-inline-ws__btn ${activeWorkspace === 'gate' ? 'is-active' : ''}">
          <i class="fa-solid fa-qrcode text-[11px]"></i>
          <span>بوابة الحضور</span>
          <b class="pg-inline-ws__count">${todayCheckIns}</b>
        </button>
        <button type="button" onclick="pgSwitchWorkspace('all')" class="pg-inline-ws__btn ${activeWorkspace === 'all' ? 'is-active' : ''}">
          <i class="fa-solid fa-chart-pie text-[11px]"></i>
          <span>التقارير والإدارة</span>
        </button>
      </div>
    `;

    if (!isMgr || !fin) {
      bar.innerHTML = `
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          ${wsSwitcherHtml}
          <div class="flex items-center gap-2">
            <span class="text-xs font-bold text-zinc-400">حضور اليوم: <b class="text-emerald-400">${todayCheckIns}</b></span>
            <button type="button" onclick="openFinanceModal('debts')" class="rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 px-3 py-1.5 text-xs font-bold text-rose-300 transition">
              ديون اللاعبين
            </button>
          </div>
        </div>
      `;
      return;
    }

    bar.innerHTML = `
      <div class="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        ${wsSwitcherHtml}

        <div class="flex flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-3">
          <div class="flex items-center gap-3 sm:gap-4 px-1 text-xs">
            <button type="button" onclick="openFinanceModal('treasury')" class="text-right group">
              <span class="block text-[10px] font-semibold text-zinc-400 group-hover:text-zinc-300">دخل اليوم</span>
              <strong class="font-black ${fin.today.netFlow >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fin.today.netFlow >= 0 ? '+' : ''}${fmt(fin.today.netFlow)}</strong>
            </button>
            <span class="h-6 w-px bg-white/[0.08]"></span>
            <button type="button" onclick="openFinanceModal('treasury')" class="text-right group">
              <span class="block text-[10px] font-semibold text-zinc-400 group-hover:text-zinc-300">ربح الشهر</span>
              <strong class="font-black text-amber-300">${fmt(fin.month.netProfit)}</strong>
            </button>
            <span class="h-6 w-px bg-white/[0.08]"></span>
            <button type="button" onclick="openFinanceModal('debts')" class="text-right group">
              <span class="block text-[10px] font-semibold text-zinc-400 group-hover:text-zinc-300">الديون</span>
              <strong class="font-black ${fin.totalDebt > 0 ? 'text-rose-400' : 'text-emerald-400'}">${fmt(fin.totalDebt)}</strong>
            </button>
          </div>

          <div class="flex items-center gap-1.5">
            <button type="button" onclick="openFinanceModal('treasury')" class="rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 px-3 py-1.5 text-xs font-black text-amber-300 flex items-center gap-1.5 transition">
              <i class="fa-solid fa-sack-dollar text-[11px]"></i>
              <span>مالية القاعة</span>
            </button>
            <a href="card.html" target="_blank" rel="noopener" class="rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 px-2.5 py-1.5 text-xs font-bold text-zinc-300 hover:text-amber-300 flex items-center gap-1 transition" title="بوابة اللاعبين الرقمية">
              <i class="fa-solid fa-id-card"></i>
            </a>
          </div>
        </div>
      </div>
    `;
  }

  /* ---------------- 7. Refresh Hook Called by renderPlayers() ---------------- */
  window.pgRefreshMainStudio = function () {
    const list = typeof players !== 'undefined' && Array.isArray(players) ? players : [];
    const total = list.length;
    const wsMembersBadge = $('wsMembersBadge');
    if (wsMembersBadge) wsMembersBadge.textContent = total;

    const debtorsCount = list.filter(p => (Number(p.debtAmount) || 0) > 0).length;
    const debtSub = $('statDebtCountSub');
    if (debtSub) debtSub.textContent = debtorsCount > 0 ? `${debtorsCount} مشترك بذمته دين` : 'لا توجد ديون معلقة';

    const activeNum = Number($('statActive')?.textContent) || 0;
    const soonNum = Number($('statSoon')?.textContent) || 0;
    const expNum = Number($('statExpired')?.textContent) || 0;

    const setQuick = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    setQuick('quickStatTotal', total);
    setQuick('quickStatActive', activeNum);
    setQuick('quickStatFollowup', soonNum + expNum);
    setQuick('quickStatDebtCount', debtorsCount);

    const activeSub = $('statActiveSub');
    if (activeSub && total > 0) {
      activeSub.textContent = `${Math.round((activeNum / total) * 100)}% من المشتركين`;
    }

    renderExecutivePulseBar();
    renderTodayOpsBar();
    renderGateTodayFeed();
    decorateBulkCheckboxes();
    if (activeWorkspace === 'all') {
      renderInsightsHub();
    }
  };

  function bootMainStudio() {
    applySavedLayoutPrefs();
    updateLiveClock();
    setInterval(updateLiveClock, 15000);

    let initialWs = 'members';
    try {
      const savedWs = sessionStorage.getItem(WS_KEY);
      if (savedWs && ['members', 'gate', 'all', 'insights'].includes(savedWs)) {
        initialWs = savedWs;
      }
    } catch { /* ignore */ }
    window.pgSwitchWorkspace(initialWs);

    window.pgRefreshMainStudio();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootMainStudio);
  } else {
    bootMainStudio();
  }
})();
