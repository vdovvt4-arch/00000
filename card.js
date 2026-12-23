/* =========================================================
   card.js v8.1 — بوابة اللاعب وبطاقة العضوية الرقمية (Power Gym)
   * عرض بطاقة عضوية رقمية هولوغرافية + QR دخول سريع لبوابة الاستقبال
   * عدّاد الأيام المتبقية + حالة الديون + سلسلة الالتزام (Streak 🔥) وخريطة 14 يوماً
   * مؤشر ازدحام القاعة المباشر (قسم الحديد + قسم الكارديو)
   * زر مباشر لدخول متجر القاعة (store.html) وطلب التجديد عبر واتساب
   ========================================================= */
(function () {
  'use strict';

  const SUPABASE_URL = 'https://bpwjdjkqcfxerizrssbs.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_GwS8ghvuEC6cCFb4GJ0j5Q_NBpXAgKO';
  const PREVIEW_SYNC_TOKEN = 'pgst_9f4c2e8a71b64d03c5e91a28f74b6d10e3a95c82b47d1e60';
  const SAVED_CREDS_KEY = 'pg_member_portal_saved_v1';
  const PORTAL_THEME_KEY = 'pg_member_portal_theme_v1';
  const THEMES = ['gold', 'emerald', 'light'];
  const DEFAULT_AVATAR = 'https://cdn-icons-png.flaticon.com/512/847/847969.png';

  const params = new URLSearchParams(window.location.search);
  const GYM_ID = params.get('g') || 'powergym-main';

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  const anonClient = window.supabase
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
      })
    : null;

  let currentPayload = null;
  let currentLookup = { code: '', phone: '', key: '' };
  let toastTimer = null;

  function showPortalToast(msg, kind = 'success') {
    const box = $('portalToast');
    if (!box) return;
    const cls = kind === 'error'
      ? 'bg-rose-950/95 border-rose-500 text-rose-200'
      : kind === 'warning'
      ? 'bg-amber-950/95 border-amber-400 text-amber-200'
      : 'bg-emerald-950/95 border-emerald-500 text-emerald-200';
    box.className = `fixed top-4 left-4 right-4 sm:left-auto sm:right-6 sm:w-96 z-[95] pointer-events-none`;
    box.innerHTML = `
      <div class="flex items-center gap-2.5 rounded-2xl border-r-4 px-4 py-3 text-xs font-black shadow-2xl backdrop-blur-md ${cls}">
        <i class="fa-solid ${kind === 'error' ? 'fa-circle-exclamation text-rose-400' : 'fa-circle-check text-emerald-400'} text-base"></i>
        <span>${esc(msg)}</span>
      </div>
    `;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.add('hidden'), 3000);
  }

  function getBaghdadToday() {
    return new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
  }

  function dayDiff(fromStr, toStr) {
    const a = new Date(String(fromStr).slice(0, 10) + 'T00:00:00Z');
    const b = new Date(String(toStr).slice(0, 10) + 'T00:00:00Z');
    return Math.round((b - a) / 86400000);
  }

  function addDays(dateStr, delta) {
    const d = new Date(String(dateStr).slice(0, 10) + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
  }

  function normalizeCode(raw) {
    const clean = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!clean) return '';
    if (/^\d+$/.test(clean)) {
      return 'PG-' + clean.padStart(4, '0');
    }
    if (/^PG\d+$/i.test(clean)) {
      return 'PG-' + clean.slice(2).padStart(4, '0');
    }
    return clean;
  }

  function digitsOnly(raw) {
    return String(raw || '').replace(/\D/g, '');
  }

  function toIraqiWhatsapp(raw) {
    let d = digitsOnly(raw);
    if (!d) return '';
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('07') && d.length === 11) return '964' + d.slice(1);
    if (d.startsWith('7') && d.length === 10) return '964' + d;
    if (d.startsWith('9647') && d.length === 13) return d;
    return d;
  }

  function computeMemberPortalKey(player) {
    const raw = `${player.id || ''}:${String(player.code || '').toUpperCase()}:pg_card_v1`;
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= ch + (i & 0xff);
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'));
  }

  function verifyMemberIdentity(member, phone, key) {
    if (!member) return false;
    if (key && key === computeMemberPortalKey(member)) return true;
    const inputDigits = digitsOnly(phone);
    const memberDigits = digitsOnly(member.phone);
    if (inputDigits.length >= 7 && memberDigits.length >= 7) {
      return memberDigits.slice(-8) === inputDigits.slice(-8);
    }
    return false;
  }

  function extractCardFromStateBundle(playersList, attList, freezesList, gymObj, crowdObj, storeInfo, code, phone, key) {
    const normCode = normalizeCode(code);
    const matched = (Array.isArray(playersList) ? playersList : []).find(
      p => p && normalizeCode(p.code) === normCode
    );
    if (!matched) return { ok: false, error: 'member_not_found' };
    if (!verifyMemberIdentity(matched, phone, key)) {
      return { ok: false, error: phone ? 'phone_mismatch' : 'verification_required' };
    }

    const activeFreeze = (Array.isArray(freezesList) ? freezesList : []).find(
      f => String(f.playerId || f.member_id) === String(matched.id) && !f.endedAt && !f.ended_at
    );

    const datesSet = new Set();
    if (matched.lastCheckIn) datesSet.add(String(matched.lastCheckIn).slice(0, 10));
    (Array.isArray(attList) ? attList : []).forEach(a => {
      const pid = a.playerId || a.member_id;
      const d = a.date || a.check_in_date;
      if (String(pid) === String(matched.id) && d) {
        datesSet.add(String(d).slice(0, 10));
      }
    });
    const attendanceDates = Array.from(datesSet).sort((a, b) => b.localeCompare(a)).slice(0, 45);

    return {
      ok: true,
      member: {
        id: matched.id,
        code: matched.code,
        name: matched.name,
        planType: matched.planType || 'حديد عام (كمال أجسام)',
        durationMonths: matched.durationMonths || 1,
        startDate: matched.startDate,
        endDate: matched.endDate,
        paidAmount: Number(matched.paidAmount) || 0,
        debtAmount: Number(matched.debtAmount) || 0,
        attendanceCount: Number(matched.attendanceCount) || attendanceDates.length,
        lastCheckIn: matched.lastCheckIn || attendanceDates[0] || '',
        photo: matched.photo || '',
        courseNotes: String(matched.courseNotes || '').trim(),
        courseImages: Array.isArray(matched.courseImages) ? matched.courseImages : [],
        isFrozen: Boolean(activeFreeze),
        freezeStartDate: activeFreeze ? (activeFreeze.startDate || activeFreeze.start_date || '') : null
      },
      attendanceDates,
      gym: {
        gymId: GYM_ID,
        gymName: (gymObj && gymObj.gymName) || (storeInfo && storeInfo.store_name) || 'Power Gym | بور جم',
        branch: (gymObj && gymObj.gymBranch) || 'كربلاء - الحر - قرب فلكة الثورة',
        crowdIron: (crowdObj && crowdObj.iron) || 'medium',
        crowdCardio: (crowdObj && crowdObj.cardio) || 'low',
        crowdUpdatedAt: (crowdObj && crowdObj.updatedAt) || '',
        whatsapp: (storeInfo && storeInfo.whatsapp) || '',
        storeOpen: storeInfo ? Boolean(storeInfo.is_open !== false) : true
      }
    };
  }

  async function fetchPublicStoreAndCrowd() {
    let storeInfo = null;
    let localCrowd = null;
    try {
      localCrowd = JSON.parse(localStorage.getItem('pg_crowd_status_v1') || 'null');
    } catch { /* ignore */ }

    if (anonClient && navigator.onLine) {
      try {
        const { data } = await anonClient.rpc('store_get_info', { p_gym: GYM_ID });
        if (data) storeInfo = data;
      } catch { /* ignore */ }
    }
    return { storeInfo, localCrowd };
  }

  async function lookupMemberCard(code, phone, key) {
    const normCode = normalizeCode(code);
    if (!normCode) return { ok: false, error: 'missing_code' };

    // 1. Try dedicated server-side security-definer RPC first
    if (anonClient && navigator.onLine) {
      try {
        const { data, error } = await anonClient.rpc('pg_get_member_card', {
          p_gym: GYM_ID,
          p_code: normCode,
          p_phone: phone || '',
          p_key: key || ''
        });
        if (!error && data) {
          return data;
        }
      } catch { /* fallback below */ }
    }

    const { storeInfo, localCrowd } = await fetchPublicStoreAndCrowd();

    // 2. Same-device fast offline/local lookup
    try {
      const localPlayers = JSON.parse(localStorage.getItem('power_gym_players_v1') || '[]');
      if (Array.isArray(localPlayers) && localPlayers.length > 0) {
        const localAtt = JSON.parse(localStorage.getItem('pg_attendance_v1') || '[]');
        const localFreezes = JSON.parse(localStorage.getItem('pg_freezes_v1') || '[]');
        const localProfile = JSON.parse(localStorage.getItem('power_gym_profile_v2') || '{}');
        const localRes = extractCardFromStateBundle(
          localPlayers, localAtt, localFreezes, localProfile, localCrowd, storeInfo, normCode, phone, key
        );
        if (localRes.ok || localRes.error === 'phone_mismatch') {
          return localRes;
        }
      }
    } catch { /* ignore */ }

    // 3. Pre-migration live preview fallback (validates identity strictly before returning single member)
    if (window.supabase && navigator.onLine) {
      try {
        const previewClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          global: { headers: { 'x-pg-studio-key': PREVIEW_SYNC_TOKEN, 'x-pg-studio-role': 'supervisor' } }
        });
        const { data, error } = await previewClient.rpc('pg_pull_full_state', { p_gym: GYM_ID });
        if (!error && data && data.ok) {
          const g = data.gym || {};
          return extractCardFromStateBundle(
            data.players,
            data.attendance,
            data.freezes,
            { gymName: g.gymName, gymBranch: g.gymBranch },
            g.crowd || localCrowd,
            storeInfo,
            normCode,
            phone,
            key
          );
        }
      } catch { /* ignore */ }
    }

    return { ok: false, error: navigator.onLine ? 'member_not_found' : 'offline_no_cache' };
  }

  function renderCrowdBoxes(containerId, ironLevel, cardioLevel) {
    const box = $(containerId);
    if (!box) return;
    const meta = {
      low: {
        label: 'هادئ الآن 🟢',
        advice: 'وقت مثالي للتمرين بدون انتظار',
        cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/45',
        bars: 1
      },
      medium: {
        label: 'متوسط 🟡',
        advice: 'حركة طبيعية وأجواء حماسية',
        cls: 'bg-amber-500/20 text-amber-300 border-amber-500/45',
        bars: 2
      },
      high: {
        label: 'مزدحم 🔴',
        advice: 'ساعة ذروة — يفضّل التأجيل قليلاً',
        cls: 'bg-rose-500/20 text-rose-300 border-rose-500/45',
        bars: 3
      }
    };

    const renderZone = (title, icon, bgCls, level) => {
      const m = meta[level] || meta.medium;
      return `
        <div class="pg-zone-card ${bgCls} flex-col !items-stretch gap-2 !p-3.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-black text-white flex items-center gap-1.5">
              <i class="fa-solid ${icon}"></i>
              <span>${title}</span>
            </span>
            <span class="rounded-lg border px-2.5 py-0.5 text-[11px] font-black ${m.cls}">${m.label}</span>
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="text-[10px] font-bold text-zinc-300">${m.advice}</span>
            <div class="flex items-end gap-1 h-3.5 shrink-0">
              <span class="w-1.5 h-1.5 rounded-sm ${m.bars >= 1 ? 'bg-emerald-400' : 'bg-zinc-700'}"></span>
              <span class="w-1.5 h-2.5 rounded-sm ${m.bars >= 2 ? 'bg-amber-400' : 'bg-zinc-700'}"></span>
              <span class="w-1.5 h-3.5 rounded-sm ${m.bars >= 3 ? 'bg-rose-400' : 'bg-zinc-700'}"></span>
            </div>
          </div>
        </div>
      `;
    };

    box.innerHTML =
      renderZone('قسم الحديد', 'fa-dumbbell text-amber-400', 'pg-zone-card--iron', ironLevel) +
      renderZone('قسم الكارديو', 'fa-heart-pulse text-rose-400', 'pg-zone-card--cardio', cardioLevel);
  }

  function computeWorkoutStreak(datesArr, today) {
    if (!Array.isArray(datesArr) || !datesArr.length) return 0;
    const sorted = Array.from(new Set(datesArr.map(d => String(d).slice(0, 10)))).sort((a, b) => b.localeCompare(a));
    // Allow up to 1 rest day gap in gym workout streaks so realistic every-other-day training counts!
    if (dayDiff(sorted[0], today) > 2) return 0;
    let streak = 1;
    for (let i = 1; i < sorted.length; i++) {
      const gap = dayDiff(sorted[i], sorted[i - 1]);
      if (gap >= 1 && gap <= 2) streak++;
      else break;
    }
    return streak;
  }

  function initialsAvatar(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
    const txt = esc(parts.map(w => w.charAt(0)).join('') || 'PG');
    const hue = [...String(name || '')].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 0);
    return `<div class="pg-avatar pg-avatar--card border-2 border-amber-400/60 shadow-xl" style="--hue:${hue}">${txt}</div>`;
  }

  function sanitizeAvatar(photo) {
    const s = String(photo || '').trim();
    if (!s || s === DEFAULT_AVATAR) return '';
    if (s.startsWith('data:image/') || s.startsWith('https://')) return s;
    return '';
  }

  function renderMemberCardPayload(payload) {
    currentPayload = payload;
    const m = payload.member;
    const g = payload.gym || {};
    const today = getBaghdadToday();

    $('portalLoadingView')?.classList.add('hidden');
    $('portalLoginView')?.classList.add('hidden');
    $('portalCardView')?.classList.remove('hidden');
    const logoutBtn = $('portalLogoutBtn');
    if (logoutBtn) {
      logoutBtn.classList.remove('hidden');
      logoutBtn.classList.add('inline-flex');
    }

    const gymTitle = g.gymName || 'Power Gym | بور جم';
    $('cardPortalGymName').textContent = gymTitle;
    $('cardPortalBranch').textContent = g.branch || 'كربلاء - الحر - قرب فلكة الثورة';
    $('cardPortalCode').textContent = m.code || 'PG-0001';
    $('cardPortalMemberName').textContent = m.name || '';
    $('cardPortalPlan').textContent = m.planType || 'حديد عام (كمال أجسام)';
    $('cardPortalStart').textContent = m.startDate || '-';
    $('cardPortalEnd').textContent = m.endDate || '-';

    const storeUrl = GYM_ID !== 'powergym-main' ? `store.html?g=${encodeURIComponent(GYM_ID)}` : 'store.html';
    const storeBtn = $('cardPortalStoreBtn');
    if (storeBtn) storeBtn.href = storeUrl;

    const cleanAvatar = sanitizeAvatar(m.photo);
    $('cardPortalAvatarBox').innerHTML = cleanAvatar
      ? `<img src="${esc(cleanAvatar)}" alt="${esc(m.name)}" class="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border-2 border-amber-400 shadow-xl bg-zinc-900">`
      : initialsAvatar(m.name);

    const qrPayload = encodeURIComponent(`PowerGym|${m.code}|${m.name}|${m.endDate}`);
    const qrSmallUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&margin=4&data=${qrPayload}`;
    const qrLargeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=6&data=${qrPayload}`;
    $('cardPortalQrImg').src = qrSmallUrl;
    $('portalQrModalImg').src = qrLargeUrl;
    $('portalQrModalName').textContent = m.name || '';
    $('portalQrModalCode').textContent = m.code || '';

    // Subscription countdown & status
    const diff = m.endDate ? dayDiff(today, m.endDate) : 0;
    const totalSpan = (m.startDate && m.endDate) ? Math.max(1, dayDiff(m.startDate, m.endDate)) : 30;
    const elapsed = m.startDate ? Math.min(totalSpan, Math.max(0, dayDiff(m.startDate, today))) : 0;
    const remainingPct = diff < 0 ? 0 : Math.min(100, Math.max(4, Math.round(((totalSpan - elapsed) / totalSpan) * 100)));

    const badge = $('cardPortalStatusBadge');
    const ring = $('cardPortalCountdownRing');
    const progWrap = $('cardPortalProgressWrap');
    const progBar = $('cardPortalProgressBar');

    if (m.isFrozen) {
      badge.className = 'pg-badge pg-badge--frozen shrink-0';
      badge.textContent = '❄️ مجمّد مؤقتاً';
      $('cardPortalDaysNum').textContent = '❄️';
      $('cardPortalDaysUnit').textContent = 'مجمّد';
      $('cardPortalDaysHeadline').textContent = 'اشتراكك مجمّد ومحفوظ لحين عودتك';
      $('cardPortalProgressHint').textContent = m.freezeStartDate ? `تاريخ بدء التجميد: ${m.freezeStartDate}` : 'سيتم تمديد أيام التجميد تلقائياً';
      ring.style.setProperty('--ring-color', '#38bdf8');
      ring.style.setProperty('--ring-pct', '100%');
      progWrap.className = 'pg-progress';
      progBar.style.setProperty('--p', `${remainingPct}%`);
    } else if (diff < 0) {
      badge.className = 'pg-badge pg-badge--expired shrink-0';
      badge.textContent = 'منتهي الاشتراك';
      $('cardPortalDaysNum').textContent = String(Math.abs(diff));
      $('cardPortalDaysUnit').textContent = 'يوم مضى';
      $('cardPortalDaysHeadline').textContent = `انتهى اشتراكك منذ ${Math.abs(diff)} يوم`;
      $('cardPortalProgressHint').textContent = 'جدّد اشتراكك الآن لمواصلة سلسلة تمارينك 💪';
      ring.style.setProperty('--ring-color', '#f43f5e');
      ring.style.setProperty('--ring-pct', '100%');
      progWrap.className = 'pg-progress pg-progress--expired';
      progBar.style.setProperty('--p', '100%');
    } else if (diff <= 3) {
      badge.className = 'pg-badge pg-badge--soon shrink-0';
      badge.textContent = diff === 0 ? 'ينتهي اليوم!' : `باقي ${diff} أيام`;
      $('cardPortalDaysNum').textContent = String(diff);
      $('cardPortalDaysUnit').textContent = 'يوم متبقٍ';
      $('cardPortalDaysHeadline').textContent = diff === 0 ? 'اشتراكك ينتهي اليوم — بانتظار تجديدك!' : `قارب على الانتهاء (متبقي ${diff} يوم)`;
      $('cardPortalProgressHint').textContent = `استهلكت ${elapsed} من أصل ${totalSpan} يوم`;
      ring.style.setProperty('--ring-color', '#f59e0b');
      ring.style.setProperty('--ring-pct', `${Math.max(14, remainingPct)}%`);
      progWrap.className = 'pg-progress pg-progress--soon';
      progBar.style.setProperty('--p', `${remainingPct}%`);
    } else {
      badge.className = 'pg-badge pg-badge--active shrink-0';
      badge.textContent = 'اشتراك فعّال ✓';
      $('cardPortalDaysNum').textContent = String(diff);
      $('cardPortalDaysUnit').textContent = 'يوم متبقٍ';
      $('cardPortalDaysHeadline').textContent = `متبقي ${diff} يوم في اشتراكك الحالي`;
      $('cardPortalProgressHint').textContent = `مضى ${elapsed} يوم من أصل ${totalSpan} يوم`;
      ring.style.setProperty('--ring-color', '#10b981');
      ring.style.setProperty('--ring-pct', `${remainingPct}%`);
      progWrap.className = 'pg-progress';
      progBar.style.setProperty('--p', `${remainingPct}%`);
    }

    // Debt card
    const debt = Number(m.debtAmount) || 0;
    const debtBox = $('cardPortalDebtCard');
    if (debt > 0) {
      debtBox.innerHTML = `
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold text-rose-300">الذمة المالية</span>
          <span class="rounded-lg bg-rose-500/15 border border-rose-500/35 px-2 py-0.5 text-[10px] font-black text-rose-300">مستحق</span>
        </div>
        <div>
          <strong class="text-xl font-black text-rose-400 block">${debt.toLocaleString('en-US')} د.ع</strong>
          <p class="text-[11px] text-zinc-400 mt-1">يرجى مراجعة استقبال القاعة عند حضورك القادم لتسوية الرصيد.</p>
        </div>
      `;
    } else {
      debtBox.innerHTML = `
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold text-zinc-400">الحالة المالية</span>
          <span class="rounded-lg bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-black text-emerald-300">خالص ✓</span>
        </div>
        <div class="flex items-center gap-2.5">
          <div class="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center text-base shrink-0">
            <i class="fa-solid fa-shield-check"></i>
          </div>
          <div>
            <strong class="text-sm font-black text-emerald-400 block">لا توجد أي ديون مستحقة</strong>
            <p class="text-[11px] text-zinc-400 mt-0.5">حسابك المالي صافٍ بالكامل في القاعة</p>
          </div>
        </div>
      `;
    }

    // Attendance & Streak 🔥
    const attDates = Array.isArray(payload.attendanceDates) ? payload.attendanceDates.map(d => String(d).slice(0, 10)) : [];
    if (m.lastCheckIn && !attDates.includes(String(m.lastCheckIn).slice(0, 10))) {
      attDates.unshift(String(m.lastCheckIn).slice(0, 10));
    }
    const attSet = new Set(attDates);
    const streak = computeWorkoutStreak(attDates, today);
    const totalWorkouts = Math.max(Number(m.attendanceCount) || 0, attSet.size);

    $('cardPortalStreakNum').textContent = String(streak);
    $('cardPortalTotalWorkouts').textContent = String(totalWorkouts);
    $('cardPortalLastCheckInText').textContent = m.lastCheckIn
      ? (String(m.lastCheckIn).slice(0, 10) === today ? 'حاضر اليوم في القاعة — عاشت إيدك يا بطل 💪' : `آخر حضور مسجل: ${String(m.lastCheckIn).slice(0, 10)}`)
      : 'امسح باركود بطاقتك عند الاستقبال لتسجيل أول حضور لك!';

    const arShortDays = ['أحد', 'إثن', 'ثلا', 'أرب', 'خمي', 'جمع', 'سبت'];
    const heatDays = [];
    for (let i = 13; i >= 0; i--) {
      const dStr = addDays(today, -i);
      const dt = new Date(dStr + 'T00:00:00Z');
      const trained = attSet.has(dStr);
      heatDays.push(`
        <div class="portal-day-dot ${trained ? 'is-trained' : ''}" title="${dStr}">
          <span class="block text-[9px] font-bold opacity-75">${arShortDays[dt.getUTCDay()]}</span>
          <strong class="block text-xs font-black mt-0.5" dir="ltr">${dStr.slice(8, 10)}</strong>
          <span class="block text-[9px] mt-0.5">${trained ? '🔥' : '·'}</span>
        </div>
      `);
    }
    $('cardPortalHeatmap').innerHTML = heatDays.join('');

    // Live Crowd Meter
    renderCrowdBoxes('cardPortalCrowdGrid', g.crowdIron || 'medium', g.crowdCardio || 'low');

    // Member Course Notes & Course Images
    renderMemberCourseSection(m);
  }

  function sanitizeCourseImgUrl(img) {
    const s = String(img || '').trim();
    return /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : '';
  }

  function renderMemberCourseSection(m) {
    const sec = $('portalCourseSection');
    const notesBox = $('portalCourseNotesBox');
    const imgsGrid = $('portalCourseImagesGrid');
    const badge = $('portalCourseImagesBadge');
    if (!sec || !notesBox || !imgsGrid) return;

    const notes = String(m.courseNotes || '').trim();
    const images = Array.isArray(m.courseImages) ? m.courseImages.map(sanitizeCourseImgUrl).filter(Boolean).slice(0, 5) : [];
    const wantCourseTab = params.get('tab') === 'course' || window.location.hash === '#course';

    if (!notes && !images.length) {
      if (wantCourseTab) {
        sec.classList.remove('hidden');
        notesBox.classList.add('hidden');
        if (badge) badge.classList.add('hidden');
        imgsGrid.innerHTML = '<p class="col-span-full text-center text-xs text-zinc-400 py-4">لا توجد صور أو تفاصيل كورس مضافة لحسابك حالياً.</p>';
      } else {
        sec.classList.add('hidden');
      }
      return;
    }

    sec.classList.remove('hidden');
    if (notes) {
      notesBox.textContent = notes;
      notesBox.classList.remove('hidden');
    } else {
      notesBox.classList.add('hidden');
    }

    if (badge) {
      if (images.length) {
        badge.textContent = `${images.length} ${images.length === 1 ? 'صورة' : 'صور'}`;
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }

    if (images.length) {
      imgsGrid.innerHTML = images.map((src, i) => `
        <div class="rounded-2xl border border-zinc-800 bg-zinc-950/85 overflow-hidden flex flex-col">
          <button type="button" onclick="openPortalCourseImgModal(${i})" class="block w-full bg-white p-1.5 cursor-zoom-in">
            <img src="${src}" alt="صورة الكورس ${i + 1}" class="w-full max-h-80 object-contain rounded-xl">
          </button>
          <div class="flex items-center justify-between gap-2 px-3 py-2 text-[11px] bg-zinc-900/90 border-t border-zinc-800">
            <span class="font-bold text-zinc-300">صورة الكورس ${i + 1}</span>
            <div class="flex items-center gap-1.5">
              <button type="button" onclick="openPortalCourseImgModal(${i})" class="rounded-lg bg-zinc-800 hover:bg-zinc-700 px-2.5 py-1 text-zinc-200 font-bold">تكبير</button>
              <a href="${src}" download="course_${esc(m.code || 'pg')}_${i + 1}.jpg" class="rounded-lg bg-amber-500/20 border border-amber-400/35 px-2.5 py-1 text-amber-300 font-black">حفظ ⬇️</a>
            </div>
          </div>
        </div>
      `).join('');
    } else {
      imgsGrid.innerHTML = '';
    }

    if (wantCourseTab) {
      setTimeout(() => {
        sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        sec.classList.add('ring-2', 'ring-amber-400');
      }, 150);
    }
  }

  window.openPortalCourseImgModal = function (index) {
    const m = currentPayload?.member;
    const images = Array.isArray(m?.courseImages) ? m.courseImages.map(sanitizeCourseImgUrl).filter(Boolean) : [];
    const src = images[index];
    if (!src) return;
    $('portalCourseImgModalTitle').textContent = `صورة الكورس ${index + 1} من ${images.length}`;
    $('portalCourseImgModalSrc').src = src;
    const dl = $('portalCourseImgDownloadBtn');
    if (dl) {
      dl.href = src;
      dl.download = `course_${m.code || 'pg'}_${index + 1}.jpg`;
    }
    $('portalCourseImgModal')?.classList.remove('hidden');
  };

  window.closePortalCourseImgModal = function () {
    $('portalCourseImgModal')?.classList.add('hidden');
  };

  function showLoginView(prefillCode = '') {
    $('portalLoadingView')?.classList.add('hidden');
    $('portalCardView')?.classList.add('hidden');
    $('portalLoginView')?.classList.remove('hidden');
    const logoutBtn = $('portalLogoutBtn');
    if (logoutBtn) {
      logoutBtn.classList.add('hidden');
      logoutBtn.classList.remove('inline-flex');
    }
    if (prefillCode && $('portalCodeInput')) {
      $('portalCodeInput').value = prefillCode;
    }

    fetchPublicStoreAndCrowd().then(({ localCrowd }) => {
      renderCrowdBoxes(
        'portalPublicCrowdStrip',
        (localCrowd && localCrowd.iron) || 'medium',
        (localCrowd && localCrowd.cardio) || 'low'
      );
    });
  }

  window.openFullscreenQrModal = function () {
    $('portalQrModal')?.classList.remove('hidden');
  };

  window.closeFullscreenQrModal = function () {
    $('portalQrModal')?.classList.add('hidden');
  };

  function syncPortalThemeMeta(themeId) {
    const meta = document.getElementById('pgThemeColorMeta') || document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    meta.content = themeId === 'light' ? '#f8fafc' : (themeId === 'emerald' ? '#050a08' : '#07070b');
  }

  window.portalCycleTheme = function () {
    const cur = document.documentElement.getAttribute('data-pg-theme') || 'gold';
    const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
    document.documentElement.setAttribute('data-pg-theme', next);
    syncPortalThemeMeta(next);
    try { localStorage.setItem(PORTAL_THEME_KEY, next); } catch { /* ignore */ }
  };

  window.portalLogout = function () {
    currentPayload = null;
    currentLookup = { code: '', phone: '', key: '' };
    try { localStorage.removeItem(SAVED_CREDS_KEY); } catch { /* ignore */ }
    const cleanUrl = new URL('card.html', window.location.href);
    if (GYM_ID !== 'powergym-main') cleanUrl.searchParams.set('g', GYM_ID);
    window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search);
    showLoginView('');
  };

  window.portalRefreshCard = async function (showMsg = false) {
    if (!currentLookup.code) return;
    const ic = $('portalRefreshIcon');
    if (ic) ic.classList.add('fa-spin');
    const res = await lookupMemberCard(currentLookup.code, currentLookup.phone, currentLookup.key);
    if (ic) ic.classList.remove('fa-spin');
    if (res && res.ok) {
      renderMemberCardPayload(res);
      if (showMsg) showPortalToast('تم تحديث بيانات اشتراكك وحالة الازدحام ✓', 'success');
    } else if (showMsg) {
      showPortalToast('تعذر التحديث حالياً — تحقق من اتصالك بالإنترنت', 'warning');
    }
  };

  window.portalRequestRenewalWhatsApp = function () {
    if (!currentPayload || !currentPayload.member) return;
    const m = currentPayload.member;
    const g = currentPayload.gym || {};
    const msg = [
      `السلام عليكم إدارة *${g.gymName || 'Power Gym'}* الكرام 💪`,
      `أرغب بتجديد اشتراكي في القاعة:`,
      `👤 الاسم: *${m.name}*`,
      `🪪 رقم العضوية: *${m.code}*`,
      `🏋️ القسم الحالي: ${m.planType || 'حديد عام'}`,
      `📅 تاريخ انتهاء الاشتراك: ${m.endDate || '-'}`
    ].join('\n');

    const gymWa = toIraqiWhatsapp(g.whatsapp);
    const waUrl = /^9647\d{9}$/.test(gymWa)
      ? `https://wa.me/${gymWa}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  window.portalCopyMyLink = async function () {
    if (!currentPayload || !currentPayload.member) return;
    const m = currentPayload.member;
    const url = new URL('card.html', window.location.href);
    if (GYM_ID !== 'powergym-main') url.searchParams.set('g', GYM_ID);
    url.searchParams.set('c', m.code || '');
    if (currentLookup.key) {
      url.searchParams.set('k', currentLookup.key);
    } else if (m.id) {
      url.searchParams.set('k', computeMemberPortalKey(m));
    }
    try {
      await navigator.clipboard.writeText(url.toString());
      showPortalToast('تم نسخ رابط بطاقتك الرقمية الخاصة بنجاح 🪪', 'success');
    } catch {
      prompt('انسخ رابط بطاقتك الخاصة:', url.toString());
    }
  };

  async function bootMemberPortal() {
    syncPortalThemeMeta(document.documentElement.getAttribute('data-pg-theme') || 'gold');
    // Register SW for offline caching & fast updates
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
    }

    const urlCode = params.get('c') || params.get('code') || '';
    const urlKey = params.get('k') || '';

    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SAVED_CREDS_KEY) || 'null'); } catch { /* ignore */ }

    const initialCode = urlCode || (saved && saved.code) || '';
    const initialKey = urlCode ? urlKey : ((saved && saved.key) || '');
    const initialPhone = urlCode ? '' : ((saved && saved.phone) || '');

    if (initialCode && (initialKey || initialPhone)) {
      $('portalLoadingView')?.classList.remove('hidden');
      const res = await lookupMemberCard(initialCode, initialPhone, initialKey);
      if (res && res.ok) {
        currentLookup = {
          code: normalizeCode(initialCode),
          phone: initialPhone,
          key: initialKey || (res.member?.id ? computeMemberPortalKey(res.member) : '')
        };
        try {
          localStorage.setItem(SAVED_CREDS_KEY, JSON.stringify(currentLookup));
        } catch { /* ignore */ }
        renderMemberCardPayload(res);
        return;
      }
    }

    showLoginView(urlCode ? normalizeCode(urlCode) : '');
  }

  const form = $('portalLookupForm');
  if (form) {
    form.onsubmit = async e => {
      e.preventDefault();
      const errBox = $('portalLoginError');
      const btn = $('portalLookupBtn');
      if (errBox) errBox.classList.add('hidden');

      const codeVal = normalizeCode($('portalCodeInput')?.value || '');
      const phoneVal = ($('portalPhoneInput')?.value || '').trim();
      const remember = Boolean($('portalRememberChk')?.checked);

      if (!codeVal) {
        if (errBox) { errBox.textContent = 'أدخل كود العضوية أولاً (مثل PG-0001).'; errBox.classList.remove('hidden'); }
        return;
      }
      if (digitsOnly(phoneVal).length < 7) {
        if (errBox) { errBox.textContent = 'أدخل رقم الموبايل الصحيح المسجل في القاعة.'; errBox.classList.remove('hidden'); }
        return;
      }

      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>جارٍ التحقق من العضوية...</span>';
      }

      const res = await lookupMemberCard(codeVal, phoneVal, '');
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-qrcode"></i><span>عرض بطاقتي الرقمية الآن</span>';
      }

      if (!res || !res.ok) {
        const msgMap = {
          member_not_found: `لم نجد مشتركاً بالكود (${codeVal}) — تأكد من الكود المكتوب في وصل القاعة.`,
          phone_mismatch: 'رقم الموبايل لا يطابق الرقم المسجل لهذا الكود في القاعة.',
          offline_no_cache: 'لا يوجد اتصال بالإنترنت حالياً لفتح البطاقة لأول مرة.'
        };
        if (errBox) {
          errBox.textContent = msgMap[res?.error] || 'تعذر التحقق من بيانات العضوية، حاول مرة أخرى.';
          errBox.classList.remove('hidden');
        }
        return;
      }

      currentLookup = {
        code: codeVal,
        phone: phoneVal,
        key: res.member?.id ? computeMemberPortalKey(res.member) : ''
      };

      if (remember) {
        try { localStorage.setItem(SAVED_CREDS_KEY, JSON.stringify(currentLookup)); } catch { /* ignore */ }
      }
      renderMemberCardPayload(res);
    };
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      window.closeFullscreenQrModal?.();
      window.closePortalCourseImgModal?.();
    }
  });

  bootMemberPortal();
})();
