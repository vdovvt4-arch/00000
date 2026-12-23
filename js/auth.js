/* =========================================================
   js/auth.js v8.1 — بوابة الحماية السحابية برمز سري (PIN للكابتن + PIN للمشرف)
   * تمنع الدخول التلقائي على أي جهاز جديد بدون إدخال الرمز السري
   * تتحقق من الرمز عبر Supabase RPC (pg_verify_studio_pin) مع تمرير x-pg-studio-pin-hash
   * وتدعم وضع المعاينة المتوافق قبل رفع ترحيل SQL على السيرفر
   ========================================================= */
(function () {
  'use strict';

  const SUPABASE_URL = 'https://bpwjdjkqcfxerizrssbs.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_GwS8ghvuEC6cCFb4GJ0j5Q_NBpXAgKO';
  const LEGACY_STUDIO_TOKEN = 'pgst_9f4c2e8a71b64d03c5e91a28f74b6d10e3a95c82b47d1e60';
  const DEFAULT_GYM_ID = 'powergym-main';

  const SESSION_KEY = 'pg_studio_unlocked_session_v2';
  const REMEMBER_KEY = 'pg_studio_remembered_session_v2';
  const LOCAL_VAULT_KEY = 'pg_studio_pin_vault_v2';
  const OPS_SETTINGS_KEY = 'pg_ops_settings_v1';
  const REMEMBER_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

  const isCoachMode = new URLSearchParams(window.location.search).get('pgCoach') === '1';

  let supabaseClient = null;
  let serverRpcAvailable = null; // true | false | null
  let activeSession = null; // { role: 'captain'|'supervisor', displayName: string, pinHash: string, exp: number }

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  async function hashStudioPin(pin, gymId = DEFAULT_GYM_ID) {
    const clean = String(pin || '').trim();
    if (!clean) return '';
    const payload = `${clean}:pg_pin_v1:${gymId}`;
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return clean;
  }

  function readLocalVault() {
    try {
      const ops = JSON.parse(localStorage.getItem(OPS_SETTINGS_KEY) || '{}');
      if (ops && ops.studioPinVault && ops.studioPinVault.captainPinHash) {
        return ops.studioPinVault;
      }
    } catch { /* ignore */ }
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_VAULT_KEY) || 'null');
      if (raw && raw.captainPinHash) return raw;
    } catch { /* ignore */ }
    return null;
  }

  function writeLocalVault(vault) {
    const clean = {
      captainPinHash: String(vault.captainPinHash || ''),
      supervisorPinHash: String(vault.supervisorPinHash || ''),
      supervisorLabel: String(vault.supervisorLabel || 'مشرف القاعة').trim() || 'مشرف القاعة',
      updatedAt: new Date().toISOString()
    };
    try {
      localStorage.setItem(LOCAL_VAULT_KEY, JSON.stringify(clean));
      const ops = JSON.parse(localStorage.getItem(OPS_SETTINGS_KEY) || '{}');
      ops.studioPinVault = clean;
      localStorage.setItem(OPS_SETTINGS_KEY, JSON.stringify(ops));
    } catch { /* ignore */ }
    return clean;
  }

  function readSavedSession() {
    if (isCoachMode) {
      return { role: 'supervisor', displayName: 'وضع المدرب', pinHash: '', exp: Date.now() + REMEMBER_TTL_MS };
    }
    try {
      const sRaw = sessionStorage.getItem(SESSION_KEY);
      if (sRaw) {
        const parsed = JSON.parse(sRaw);
        if (parsed && parsed.pinHash && (parsed.role === 'captain' || parsed.role === 'supervisor')) {
          return parsed;
        }
      }
    } catch { /* ignore */ }
    try {
      const rRaw = localStorage.getItem(REMEMBER_KEY);
      if (rRaw) {
        const parsed = JSON.parse(rRaw);
        if (parsed && parsed.pinHash && parsed.exp > Date.now()) {
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(parsed));
          return parsed;
        }
        localStorage.removeItem(REMEMBER_KEY);
      }
    } catch { /* ignore */ }
    return null;
  }

  function persistUnlockedSession(session, rememberDevice = false) {
    const clean = {
      role: session.role === 'supervisor' ? 'supervisor' : 'captain',
      displayName: String(session.displayName || (session.role === 'supervisor' ? 'مشرف القاعة' : 'الكابتن المدير')).trim(),
      pinHash: String(session.pinHash || ''),
      exp: Date.now() + REMEMBER_TTL_MS
    };
    activeSession = clean;
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(clean));
      if (rememberDevice) {
        localStorage.setItem(REMEMBER_KEY, JSON.stringify(clean));
      } else {
        localStorage.removeItem(REMEMBER_KEY);
      }
    } catch { /* ignore */ }
    rebuildSupabaseClient();
    return clean;
  }

  function clearUnlockedSession() {
    activeSession = null;
    try {
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(REMEMBER_KEY);
    } catch { /* ignore */ }
    rebuildSupabaseClient();
  }

  function rebuildSupabaseClient() {
    if (!window.supabase || typeof window.supabase.createClient !== 'function') return null;
    const roleHeader = activeSession && activeSession.role === 'supervisor' ? 'supervisor' : 'captain';
    const headers = {
      'x-pg-studio-role': roleHeader
    };
    if (activeSession && activeSession.pinHash) {
      headers['x-pg-studio-pin-hash'] = activeSession.pinHash;
      headers['x-pg-studio-key'] = LEGACY_STUDIO_TOKEN;
    } else if (serverRpcAvailable === false) {
      // Only used after PIN unlock when previewing against pre-migration DB
    }

    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers }
    });
    window.pgSupabase = supabaseClient;
    return supabaseClient;
  }

  function createPublicAnonClient() {
    if (!window.supabase || typeof window.supabase.createClient !== 'function') return null;
    return window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
  }

  async function probeAuthConfiguration() {
    const anon = createPublicAnonClient();
    if (anon && navigator.onLine) {
      try {
        const { data, error } = await anon.rpc('pg_auth_status', { p_gym: DEFAULT_GYM_ID });
        if (!error && data && data.ok) {
          serverRpcAvailable = true;
          return {
            mode: 'rpc',
            configured: Boolean(data.configured),
            hasSupervisorPin: Boolean(data.hasSupervisorPin),
            supervisorLabel: data.supervisorLabel || 'مشرف القاعة',
            gymName: data.gymName || 'Power Gym | بور جم',
            branch: data.branch || 'كربلاء - الحر - قرب فلكة الثورة'
          };
        }
        if (error && (error.code === 'PGRST202' || /pg_auth_status/i.test(error.message || ''))) {
          serverRpcAvailable = false;
        }
      } catch {
        // Offline or RPC unavailable
      }
    }

    const vault = readLocalVault();
    return {
      mode: 'local_vault',
      configured: Boolean(vault && vault.captainPinHash),
      hasSupervisorPin: Boolean(vault && vault.supervisorPinHash),
      supervisorLabel: (vault && vault.supervisorLabel) || 'مشرف القاعة',
      gymName: 'Power Gym | بور جم',
      branch: 'كربلاء - الحر - قرب فلكة الثورة'
    };
  }

  async function setupPins(captainPin, supervisorPin, supervisorLabel) {
    const capClean = String(captainPin || '').trim();
    const supClean = String(supervisorPin || '').trim();
    const supLbl = String(supervisorLabel || '').trim() || 'مشرف القاعة';

    if (capClean.length < 4) return { ok: false, msg: 'رمز الكابتن المدير يجب أن يكون 4 أرقام أو أحرف على الأقل.' };
    if (supClean && supClean.length < 4) return { ok: false, msg: 'رمز المشرف يجب أن يكون 4 أرقام أو أحرف على الأقل.' };
    if (supClean && supClean === capClean) return { ok: false, msg: 'يجب أن يكون رمز المشرف مختلفاً عن رمز الكابتن المدير.' };

    const capHash = await hashStudioPin(capClean);
    const supHash = supClean ? await hashStudioPin(supClean) : '';

    if (serverRpcAvailable === true) {
      const anon = createPublicAnonClient();
      const { data, error } = await anon.rpc('pg_setup_studio_pins', {
        p_gym: DEFAULT_GYM_ID,
        p_captain_pin: capClean,
        p_supervisor_pin: supClean,
        p_supervisor_label: supLbl
      });
      if (error) return { ok: false, msg: 'تعذر حفظ الرمز على السحابة: ' + error.message };
      if (!data || !data.ok) {
        const map = {
          already_configured: 'تم إعداد الرموز مسبقاً — سجّل الدخول برمزك الحالي.',
          pins_must_differ: 'رمز المشرف يجب أن يختلف عن رمز الكابتن.',
          pin_too_short: 'الرمز السري قصير جداً (4 خانات على الأقل).'
        };
        return { ok: false, msg: map[data?.error] || 'تعذر إعداد الرمز السري.' };
      }
      writeLocalVault({ captainPinHash: data.pinHash || capHash, supervisorPinHash: supHash, supervisorLabel: supLbl });
      return { ok: true, role: 'captain', displayName: 'الكابتن المدير', pinHash: data.pinHash || capHash };
    }

    writeLocalVault({ captainPinHash: capHash, supervisorPinHash: supHash, supervisorLabel: supLbl });
    return { ok: true, role: 'captain', displayName: 'الكابتن المدير', pinHash: capHash };
  }

  async function verifyPin(pin) {
    const clean = String(pin || '').trim();
    if (!clean) return { ok: false, msg: 'أدخل الرمز السري أولاً.' };

    if (serverRpcAvailable === true && navigator.onLine) {
      const anon = createPublicAnonClient();
      const { data, error } = await anon.rpc('pg_verify_studio_pin', {
        p_gym: DEFAULT_GYM_ID,
        p_pin: clean
      });
      if (!error && data) {
        if (data.ok) {
          return {
            ok: true,
            role: data.role === 'supervisor' ? 'supervisor' : 'captain',
            displayName: data.displayName || (data.role === 'supervisor' ? 'مشرف القاعة' : 'الكابتن المدير'),
            pinHash: data.pinHash || (await hashStudioPin(clean))
          };
        }
        if (data.error === 'not_configured') {
          return { ok: false, notConfigured: true, msg: 'لم يتم إعداد رمز الحماية بعد.' };
        }
        return { ok: false, msg: 'الرمز السري غير صحيح — تأكد من رمز الكابتن أو المشرف.' };
      }
    }

    const vault = readLocalVault();
    if (!vault || !vault.captainPinHash) {
      return { ok: false, notConfigured: true, msg: 'يرجى إعداد رمز الحماية أولاً.' };
    }
    const candidateHash = await hashStudioPin(clean);
    if (candidateHash === vault.captainPinHash) {
      return { ok: true, role: 'captain', displayName: 'الكابتن المدير', pinHash: candidateHash };
    }
    if (vault.supervisorPinHash && candidateHash === vault.supervisorPinHash) {
      return { ok: true, role: 'supervisor', displayName: vault.supervisorLabel || 'مشرف القاعة', pinHash: candidateHash };
    }
    return { ok: false, msg: 'الرمز السري غير صحيح — حاول مرة أخرى.' };
  }

  function renderAccountBadgeInSidebar() {
    if (isCoachMode) return;
    const header = document.getElementById('sidebarBrandHeader');
    if (!header) return;

    let box = document.getElementById('pgAuthAccountCard');
    if (!box) {
      box = document.createElement('div');
      box.id = 'pgAuthAccountCard';
      header.appendChild(box);
    }

    box.className = 'mt-2.5 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 pg-sidebar-hide-collapsed';

    const isSup = !activeSession || activeSession.role === 'supervisor';
    const displayName = activeSession ? activeSession.displayName : 'مقفل';

    box.innerHTML = `
      <div class="flex items-center justify-between gap-2 text-[11px]">
        <div class="flex items-center gap-2 min-w-0">
          <span class="h-7 w-7 rounded-lg ${isSup ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'} flex items-center justify-center text-xs shrink-0">
            <i class="fa-solid ${isSup ? 'fa-user-shield' : 'fa-crown'}"></i>
          </span>
          <span class="truncate font-black text-white">${esc(displayName)}</span>
          <button type="button" onclick="pgCloudSyncNow?.()" id="pgCloudStatusBadge" class="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300 shrink-0" title="مزامنة السحابة الآن">
            <i class="fa-solid fa-cloud-check"></i><span>متصل</span>
          </button>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" onclick="pgOpenSecurityRoleModal(); closeMobileMenu?.();" class="rounded-lg bg-zinc-800 hover:bg-zinc-700 px-2 py-1 text-[10px] font-bold text-amber-300 transition" title="إدارة الرموز والصلاحية">
            ${isSup ? 'مشرف' : 'مدير'} 🔑
          </button>
          <button type="button" onclick="pgLockStudioSession(); closeMobileMenu?.();" class="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 px-2 py-1 text-[10px] font-bold text-rose-300 transition" title="قفل النظام فوراً">
            <i class="fa-solid fa-lock"></i>
          </button>
        </div>
      </div>
    `;
  }

  function unlockStudioUI() {
    document.documentElement.classList.remove('pg-auth-locked');
    const gate = document.getElementById('pgAuthGate');
    if (gate) gate.remove();
    renderAccountBadgeInSidebar();
    window.dispatchEvent(new CustomEvent('pg-auth-ready', {
      detail: {
        role: activeSession ? activeSession.role : 'supervisor',
        authenticated: true
      }
    }));
  }

  async function showAuthGate(forceSetup = false) {
    document.documentElement.classList.add('pg-auth-locked');
    // Dismiss startup splash behind gate so it doesn't overlap
    if (typeof window.dismissSplashScreenNow === 'function') {
      window.dismissSplashScreenNow();
    } else {
      const sp = document.getElementById('smartSplashScreen');
      if (sp) sp.style.display = 'none';
    }

    let gate = document.getElementById('pgAuthGate');
    if (!gate) {
      gate = document.createElement('div');
      gate.id = 'pgAuthGate';
      gate.className = 'fixed inset-0 z-[98] flex items-center justify-center p-4 overflow-y-auto bg-[#07070b]';
      document.body.appendChild(gate);
    }

    gate.innerHTML = `
      <div class="text-center text-zinc-400 text-xs font-bold flex items-center gap-2">
        <i class="fa-solid fa-circle-notch fa-spin text-amber-400 text-base"></i>
        <span>جارٍ التحقق من بوابة الحماية السحابية...</span>
      </div>
    `;

    const status = await probeAuthConfiguration();
    const spUrl = new URLSearchParams(window.location.search);
    const urlRoleHint = spUrl.get('pgRole') === 'supervisor' ? 'supervisor' : '';
    const isSetupView = forceSetup || !status.configured;

    gate.innerHTML = `
      <div class="pointer-events-none fixed inset-0 opacity-45" style="background: radial-gradient(circle at 50% 25%, rgba(245, 158, 11, 0.16), transparent 55%), radial-gradient(circle at 15% 85%, rgba(16, 185, 129, 0.1), transparent 45%);"></div>
      <section class="relative w-full max-w-md rounded-3xl border border-amber-500/35 bg-zinc-950/95 backdrop-blur-xl p-6 sm:p-7 shadow-[0_24px_80px_rgba(0,0,0,0.85)] space-y-5 my-auto">
        <div class="text-center space-y-2">
          <div class="w-20 h-20 rounded-3xl bg-zinc-900 border-2 border-amber-400/60 flex items-center justify-center mx-auto p-2.5 shadow-2xl relative">
            <img src="logo.svg" alt="Power Gym" class="w-full h-full object-contain">
            <span class="absolute -bottom-2 -right-2 w-7 h-7 rounded-xl gold-gradient flex items-center justify-center text-zinc-950 text-xs shadow-lg">
              <i class="fa-solid fa-shield-halved"></i>
            </span>
          </div>
          <h1 class="text-xl sm:text-2xl font-black text-white pt-1">${esc(status.gymName)}</h1>
          <p class="text-[11px] font-bold text-zinc-400 flex items-center justify-center gap-1.5">
            <i class="fa-solid fa-lock text-amber-400"></i>
            <span>${isSetupView ? 'إعداد بوابة الحماية السحابية لأول مرة' : 'بوابة الإدارة المحمية — أدخل رمز الدخول'}</span>
          </p>
        </div>

        ${isSetupView ? `
          <form id="pgGateSetupForm" class="space-y-3.5">
            <div class="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-3 text-[11px] text-amber-200 leading-5 font-bold">
              <i class="fa-solid fa-circle-info text-amber-400 ml-1"></i>
              اضبط رمزاً سرياً للكابتن المدير (صلاحية كاملة)، ويمكنك تخصيص رمز منفصل للمشرف (يدخل بدون رؤية الأرباح والإعدادات).
            </div>

            <div>
              <label class="block text-xs font-black text-amber-300 mb-1.5">
                <i class="fa-solid fa-crown ml-1"></i> رمز الكابتن المدير (إلزامي — 4 خانات فأكثر)
              </label>
              <input id="pgSetupCaptainPin" type="password" inputmode="numeric" dir="ltr" required minlength="4" maxlength="16" placeholder="••••" autocomplete="new-password"
                class="w-full rounded-2xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-center text-lg font-black tracking-[0.35em] text-amber-300 focus:border-amber-400 focus:outline-none">
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label class="block text-[11px] font-bold text-emerald-300 mb-1">
                  <i class="fa-solid fa-user-shield ml-1"></i> رمز المشرف (اختياري)
                </label>
                <input id="pgSetupSupervisorPin" type="password" inputmode="numeric" dir="ltr" minlength="4" maxlength="16" placeholder="••••" autocomplete="new-password"
                  class="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2.5 text-center text-sm font-black tracking-widest text-emerald-300 focus:border-emerald-400 focus:outline-none">
              </div>
              <div>
                <label class="block text-[11px] font-bold text-zinc-300 mb-1">اسم/لقب المشرف</label>
                <input id="pgSetupSupervisorLabel" type="text" value="${esc(status.supervisorLabel)}" placeholder="مشرف القاعة"
                  class="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2.5 text-xs font-bold text-white focus:border-amber-400 focus:outline-none">
              </div>
            </div>

            <label class="flex items-center gap-2 text-xs font-bold text-zinc-300 cursor-pointer pt-0.5">
              <input id="pgSetupRememberChk" type="checkbox" checked class="accent-amber-400 w-4 h-4 rounded">
              <span>تذكر دخولي على هذا الجهاز لمدة 12 ساعة</span>
            </label>

            <p id="pgGateErrorBox" class="hidden rounded-xl bg-rose-500/15 border border-rose-500/35 px-3 py-2 text-xs font-bold text-rose-300 text-center"></p>

            <button type="submit" id="pgGateSubmitBtn" class="w-full gold-gradient rounded-2xl py-3.5 text-sm font-black shadow-xl flex items-center justify-center gap-2">
              <i class="fa-solid fa-shield-check"></i>
              <span>تفعيل الحماية والدخول للمنظومة</span>
            </button>
          </form>
        ` : `
          <form id="pgGateLoginForm" class="space-y-4">
            ${urlRoleHint === 'supervisor' ? `
              <div class="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] font-bold text-emerald-300 text-center">
                <i class="fa-solid fa-user-shield ml-1"></i> أدخل رمز المشرف لفتح المنظومة بوضع الإشراف
              </div>
            ` : `
              <div class="grid grid-cols-2 gap-2 text-[11px] font-bold text-center">
                <div class="rounded-xl border border-amber-500/25 bg-zinc-900/90 p-2 text-amber-300">
                  <i class="fa-solid fa-crown ml-1"></i> رمز الكابتن ← مدير كامل
                </div>
                <div class="rounded-xl border border-emerald-500/25 bg-zinc-900/90 p-2 text-emerald-300">
                  <i class="fa-solid fa-user-shield ml-1"></i> رمز المشرف ← بدون أرباح
                </div>
              </div>
            `}

            <div>
              <input id="pgLoginPinInput" type="password" inputmode="numeric" dir="ltr" required autofocus maxlength="16" placeholder="أدخل الرمز السري (PIN)" autocomplete="current-password"
                class="w-full rounded-2xl border border-zinc-700 bg-zinc-900 px-4 py-3.5 text-center text-xl font-black tracking-[0.3em] text-amber-300 focus:border-amber-400 focus:outline-none">
            </div>

            <label class="flex items-center justify-between gap-2 text-xs font-bold text-zinc-300 cursor-pointer">
              <span class="flex items-center gap-2">
                <input id="pgLoginRememberChk" type="checkbox" class="accent-amber-400 w-4 h-4 rounded">
                <span>تذكر هذا الجهاز لمدة 12 ساعة</span>
              </span>
              <a href="card.html" class="text-[11px] text-emerald-400 hover:underline font-black">بوابة اللاعبين 🪪</a>
            </label>

            <p id="pgGateErrorBox" class="hidden rounded-xl bg-rose-500/15 border border-rose-500/35 px-3 py-2 text-xs font-bold text-rose-300 text-center"></p>

            <button type="submit" id="pgGateSubmitBtn" class="w-full gold-gradient rounded-2xl py-3.5 text-sm font-black shadow-xl flex items-center justify-center gap-2">
              <i class="fa-solid fa-unlock-keyhole"></i>
              <span>فتح القفل والدخول</span>
            </button>
          </form>
        `}

        <div class="pt-2 border-t border-zinc-800/80 flex items-center justify-between text-[11px] text-zinc-500 font-bold">
          <span>حماية سحابية مشفرة SHA-256</span>
          <a href="store.html" class="text-amber-400 hover:text-amber-300">متجر القاعة 🛒</a>
        </div>
      </section>
    `;

    const showErr = msg => {
      const errEl = document.getElementById('pgGateErrorBox');
      if (!errEl) return;
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    };

    const setupForm = document.getElementById('pgGateSetupForm');
    if (setupForm) {
      setupForm.onsubmit = async e => {
        e.preventDefault();
        const btn = document.getElementById('pgGateSubmitBtn');
        const capPin = document.getElementById('pgSetupCaptainPin')?.value || '';
        const supPin = document.getElementById('pgSetupSupervisorPin')?.value || '';
        const supLbl = document.getElementById('pgSetupSupervisorLabel')?.value || 'مشرف القاعة';
        const remember = Boolean(document.getElementById('pgSetupRememberChk')?.checked);

        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>جارٍ التشفير والحفظ...</span>'; }
        const res = await setupPins(capPin, supPin, supLbl);
        if (!res.ok) {
          if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-shield-check"></i><span>تفعيل الحماية والدخول للمنظومة</span>'; }
          showErr(res.msg);
          return;
        }
        persistUnlockedSession(res, remember);
        unlockStudioUI();
        if (typeof showToast === 'function') {
          showToast('تم تفعيل بوابة الحماية السحابية بنجاح 🔒👑', 'success');
        }
      };
      setTimeout(() => document.getElementById('pgSetupCaptainPin')?.focus(), 50);
    }

    const loginForm = document.getElementById('pgGateLoginForm');
    if (loginForm) {
      loginForm.onsubmit = async e => {
        e.preventDefault();
        const btn = document.getElementById('pgGateSubmitBtn');
        const pinInput = document.getElementById('pgLoginPinInput');
        const pinVal = pinInput?.value || '';
        const remember = Boolean(document.getElementById('pgLoginRememberChk')?.checked);

        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>جارٍ التحقق...</span>'; }
        const res = await verifyPin(pinVal);
        if (!res.ok) {
          if (res.notConfigured) {
            showAuthGate(true);
            return;
          }
          if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-unlock-keyhole"></i><span>فتح القفل والدخول</span>'; }
          if (pinInput) { pinInput.value = ''; pinInput.focus(); }
          showErr(res.msg);
          return;
        }
        persistUnlockedSession(res, remember);
        unlockStudioUI();
        if (typeof showToast === 'function') {
          showToast(
            res.role === 'supervisor'
              ? `مرحباً ${res.displayName} — تم الدخول بصلاحية المشرف 🛡️`
              : 'مرحباً كابتن! تم الدخول بصلاحية المدير الكاملة 👑',
            'success'
          );
        }
      };
      setTimeout(() => document.getElementById('pgLoginPinInput')?.focus(), 50);
    }
  }

  window.pgLockStudioSession = function () {
    clearUnlockedSession();
    showAuthGate(false);
  };

  window.pgOpenSecurityRoleModal = function () {
    const isSup = !activeSession || activeSession.role === 'supervisor';
    const vault = readLocalVault() || {};
    const old = document.getElementById('pgRoleSwitchModal');
    if (old) old.remove();

    const modal = document.createElement('div');
    modal.id = 'pgRoleSwitchModal';
    modal.className = 'fixed inset-0 z-[95] modal-backdrop flex items-center justify-center p-4 overflow-y-auto';
    modal.onclick = e => { if (e.target === modal) modal.remove(); };

    modal.innerHTML = `
      <section class="card-bg w-full max-w-md rounded-3xl p-5 space-y-4 border border-amber-500/35 my-auto">
        <header class="flex items-center justify-between border-b border-zinc-800 pb-3">
          <div>
            <h3 class="text-base font-black text-white flex items-center gap-2">
              <i class="fa-solid fa-shield-halved text-amber-400"></i> الحماية السحابية والصلاحيات
            </h3>
            <p class="text-[11px] text-zinc-400 mt-0.5">الجلسة الحالية: <strong class="${isSup ? 'text-emerald-400' : 'text-amber-300'}">${isSup ? esc(activeSession?.displayName || 'مشرف القاعة') + ' (بدون أرباح)' : 'الكابتن المدير (صلاحية كاملة)'}</strong></p>
          </div>
          <button type="button" onclick="document.getElementById('pgRoleSwitchModal').remove()" class="rounded-xl bg-zinc-800 px-3 py-1.5 text-xs font-bold text-zinc-200">✕</button>
        </header>

        ${isSup ? `
          <div class="space-y-3">
            <p class="text-xs text-zinc-300 font-bold">للانتقال إلى صلاحية الكابتن المدير على هذا الجهاز، أدخل رمز الكابتن السري:</p>
            <input id="pgUpgradeCaptainPin" type="password" inputmode="numeric" dir="ltr" placeholder="رمز الكابتن المدير" class="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-center text-base font-black tracking-widest text-amber-300">
            <button type="button" onclick="pgUpgradeSessionToCaptain()" class="w-full gold-gradient rounded-xl py-2.5 text-xs font-black">تفعيل وضع الكابتن المدير 👑</button>
          </div>
        ` : `
          <div class="space-y-3">
            <div class="grid grid-cols-2 gap-2">
              <button type="button" onclick="document.getElementById('pgRoleSwitchModal').remove(); openCloudSyncModal?.();" class="rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 py-2.5 px-3 text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5">
                <i class="fa-solid fa-database"></i><span>مزامنة السحابة</span>
              </button>
              <button type="button" onclick="pgDowngradeToSupervisorNow()" class="rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 py-2.5 px-3 text-xs font-bold text-amber-300 flex items-center justify-center gap-1.5">
                <i class="fa-solid fa-user-shield"></i><span>تحويل لمشرف</span>
              </button>
            </div>

            <div class="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5 space-y-2.5">
              <h4 class="text-xs font-black text-amber-300 flex items-center gap-1.5">
                <i class="fa-solid fa-key"></i> تحديث رموز الدخول السرية (الكابتن والمشرف)
              </h4>
              <input id="pgCurCapPin" type="password" inputmode="numeric" dir="ltr" placeholder="رمز الكابتن الحالي (للتأكيد)" class="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-center font-bold text-white">
              <div class="grid grid-cols-2 gap-2">
                <input id="pgNewCapPin" type="password" inputmode="numeric" dir="ltr" placeholder="رمز كابتن جديد (اختياري)" class="rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-center font-bold text-amber-300">
                <input id="pgNewSupPin" type="password" inputmode="numeric" dir="ltr" placeholder="رمز مشرف جديد" class="rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-center font-bold text-emerald-300">
              </div>
              <input id="pgNewSupLabel" type="text" value="${esc(vault.supervisorLabel || 'مشرف القاعة')}" placeholder="اسم المشرف (مثلاً: كابتن علي)" class="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-bold text-white">
              <button type="button" onclick="pgSaveUpdatedPins()" class="w-full rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 py-2 text-xs font-black text-amber-300">
                حفظ وتحديث الرموز السرية ✓
              </button>
            </div>
          </div>
        `}

        <div class="pt-2 border-t border-zinc-800 flex justify-between items-center">
          <button type="button" onclick="document.getElementById('pgRoleSwitchModal').remove(); pgLockStudioSession();" class="w-full rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 py-2.5 text-xs font-black text-rose-300 flex items-center justify-center gap-1.5">
            <i class="fa-solid fa-lock"></i>
            <span>قفل النظام الآن والعودة لشاشة الرمز</span>
          </button>
        </div>
      </section>
    `;
    document.body.appendChild(modal);
  };

  window.pgSwitchRoleQuick = window.pgOpenSecurityRoleModal;

  window.pgUpgradeSessionToCaptain = async function () {
    const pin = document.getElementById('pgUpgradeCaptainPin')?.value || '';
    const res = await verifyPin(pin);
    if (!res.ok || res.role !== 'captain') {
      showToast?.('رمز الكابتن المدير غير صحيح', 'error');
      return;
    }
    persistUnlockedSession(res, false);
    document.getElementById('pgRoleSwitchModal')?.remove();
    renderAccountBadgeInSidebar();
    window.dispatchEvent(new CustomEvent('pg-auth-ready', { detail: { role: 'captain' } }));
    showToast?.('تم تفعيل صلاحية الكابتن المدير الكاملة 👑', 'success');
  };

  window.pgDowngradeToSupervisorNow = function () {
    const vault = readLocalVault() || {};
    persistUnlockedSession({
      role: 'supervisor',
      displayName: vault.supervisorLabel || 'مشرف القاعة',
      pinHash: vault.supervisorPinHash || (activeSession && activeSession.pinHash) || ''
    }, false);
    document.getElementById('pgRoleSwitchModal')?.remove();
    renderAccountBadgeInSidebar();
    window.dispatchEvent(new CustomEvent('pg-auth-ready', { detail: { role: 'supervisor' } }));
    showToast?.('تم تحويل الجلسة الحالية إلى وضع المشرف 🛡️', 'success');
  };

  window.pgSaveUpdatedPins = async function () {
    const curPin = (document.getElementById('pgCurCapPin')?.value || '').trim();
    const newCap = (document.getElementById('pgNewCapPin')?.value || '').trim();
    const newSup = (document.getElementById('pgNewSupPin')?.value || '').trim();
    const supLbl = (document.getElementById('pgNewSupLabel')?.value || '').trim() || 'مشرف القاعة';

    if (!curPin) {
      showToast?.('أدخل رمز الكابتن الحالي لتأكيد التحديث', 'warning');
      return;
    }
    if (newCap && newCap.length < 4) {
      showToast?.('رمز الكابتن الجديد يجب أن يكون 4 خانات على الأقل', 'warning');
      return;
    }
    if (newSup && newSup.length < 4) {
      showToast?.('رمز المشرف الجديد يجب أن يكون 4 خانات على الأقل', 'warning');
      return;
    }

    const check = await verifyPin(curPin);
    if (!check.ok || check.role !== 'captain') {
      showToast?.('رمز الكابتن الحالي غير صحيح', 'error');
      return;
    }

    const vault = readLocalVault() || {};
    const nextCapHash = newCap ? await hashStudioPin(newCap) : (vault.captainPinHash || check.pinHash);
    const nextSupHash = newSup ? await hashStudioPin(newSup) : (vault.supervisorPinHash || '');

    if (nextSupHash && nextSupHash === nextCapHash) {
      showToast?.('يجب أن يختلف رمز المشرف عن رمز الكابتن المدير', 'warning');
      return;
    }

    if (serverRpcAvailable === true && navigator.onLine) {
      const anon = createPublicAnonClient();
      const { data, error } = await anon.rpc('pg_update_studio_pins', {
        p_gym: DEFAULT_GYM_ID,
        p_current_captain_pin: curPin,
        p_new_captain_pin: newCap,
        p_new_supervisor_pin: newSup || null,
        p_supervisor_label: supLbl
      });
      if (error || !data || !data.ok) {
        showToast?.('تعذر تحديث الرمز على السحابة: ' + (error?.message || data?.error || ''), 'error');
        return;
      }
    }

    writeLocalVault({
      captainPinHash: nextCapHash,
      supervisorPinHash: nextSupHash,
      supervisorLabel: supLbl
    });
    persistUnlockedSession({
      role: 'captain',
      displayName: 'الكابتن المدير',
      pinHash: nextCapHash
    }, Boolean(localStorage.getItem(REMEMBER_KEY)));

    document.getElementById('pgRoleSwitchModal')?.remove();
    showToast?.('تم تشفير وتحديث رموز الدخول السرية بنجاح 🔐', 'success');
  };

  window.pgAuth = {
    getClient: () => (activeSession || isCoachMode ? supabaseClient : null),
    getUser: () => (activeSession ? { id: 'studio-pin-auth', email: '' } : null),
    getMembership: () => ({
      gym_id: DEFAULT_GYM_ID,
      role: activeSession && activeSession.role === 'supervisor' ? 'supervisor' : 'owner',
      display_name: activeSession ? activeSession.displayName : 'مقفل',
      email: ''
    }),
    getGymId: () => DEFAULT_GYM_ID,
    getRole: () => (activeSession && activeSession.role === 'supervisor' ? 'supervisor' : 'owner'),
    isManager: () => Boolean(activeSession && activeSession.role !== 'supervisor'),
    isAuthenticated: () => Boolean(isCoachMode || (activeSession && activeSession.pinHash)),
    lock: window.pgLockStudioSession,
    refreshBadge: renderAccountBadgeInSidebar
  };

  window.PG_SUPABASE_CONFIG = Object.freeze({
    url: SUPABASE_URL,
    publishableKey: SUPABASE_PUBLISHABLE_KEY,
    defaultGymId: DEFAULT_GYM_ID
  });

  function bootStudioSecurityGate() {
    const saved = readSavedSession();
    if (isCoachMode) {
      activeSession = saved;
      rebuildSupabaseClient();
      unlockStudioUI();
      return;
    }

    // Check ifops_settings synced a vault from cloud previously
    if (saved && saved.pinHash) {
      activeSession = saved;
      rebuildSupabaseClient();
      unlockStudioUI();
      return;
    }

    clearUnlockedSession();
    showAuthGate(false);
  }

  // Keep local vault synced whenever cloud-sync pulls fresh ops_settings
  window.addEventListener('pg-cloud-sync-ok', () => {
    try {
      const ops = JSON.parse(localStorage.getItem(OPS_SETTINGS_KEY) || '{}');
      if (ops && ops.studioPinVault && ops.studioPinVault.captainPinHash) {
        localStorage.setItem(LOCAL_VAULT_KEY, JSON.stringify(ops.studioPinVault));
      }
    } catch { /* ignore */ }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootStudioSecurityGate);
  } else {
    bootStudioSecurityGate();
  }
})();
