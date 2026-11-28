/* =========================================================
   js/auth.js — اتصال السحابة المباشر للموقع الرئيسي بدون تسجيل دخول Google
   (تسجيل دخول Google مخصص فقط لمتجر القاعة store.html)
   + نظام صلاحيات الكابتن المدير / المشرف محمي برمز PIN
   ========================================================= */
(function () {
  'use strict';

  const SUPABASE_URL = 'https://bpwjdjkqcfxerizrssbs.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_GwS8ghvuEC6cCFb4GJ0j5Q_NBpXAgKO';
  const STUDIO_SYNC_TOKEN = 'pgst_9f4c2e8a71b64d03c5e91a28f74b6d10e3a95c82b47d1e60';
  const DEFAULT_GYM_ID = 'powergym-main';
  const ROLE_STORAGE_KEY = 'pg_device_role_v1';

  const isCoachMode = new URLSearchParams(window.location.search).get('pgCoach') === '1';

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function readRoleState() {
    const def = { role: 'captain', supervisorName: 'الكابتن', captainPinHash: '' };
    try {
      const raw = localStorage.getItem(ROLE_STORAGE_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw);
      return {
        role: parsed.role === 'supervisor' ? 'supervisor' : 'captain',
        supervisorName: String(parsed.supervisorName || '').trim() || (parsed.role === 'supervisor' ? 'مشرف' : 'الكابتن'),
        captainPinHash: String(parsed.captainPinHash || '')
      };
    } catch {
      return def;
    }
  }

  function writeRoleState(next) {
    const clean = {
      role: next.role === 'supervisor' ? 'supervisor' : 'captain',
      supervisorName: String(next.supervisorName || '').trim() || (next.role === 'supervisor' ? 'مشرف' : 'الكابتن'),
      captainPinHash: String(next.captainPinHash || '')
    };
    try { localStorage.setItem(ROLE_STORAGE_KEY, JSON.stringify(clean)); } catch { /* ignore */ }
    rebuildSupabaseClient();
    renderAccountBadgeInSidebar();
    window.dispatchEvent(new CustomEvent('pg-auth-ready', { detail: { role: clean.role } }));
    return clean;
  }

  // التفعيل التلقائي لوضع المشرف إذا فُتح الرابط بمعامل ?pgRole=supervisor
  (function checkSupervisorUrlParam() {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('pgRole') === 'supervisor') {
      const cur = readRoleState();
      const supName = sp.get('name') || (cur.supervisorName === 'الكابتن' ? 'مشرف القاعة' : cur.supervisorName);
      try {
        localStorage.setItem(ROLE_STORAGE_KEY, JSON.stringify({
          role: 'supervisor',
          supervisorName: supName,
          captainPinHash: cur.captainPinHash || ''
        }));
      } catch { /* ignore */ }
      sp.delete('pgRole');
      sp.delete('name');
      const qs = sp.toString();
      window.history.replaceState({}, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash);
    }
  })();

  async function hashPin(pin) {
    const clean = String(pin || '').trim();
    if (!clean) return '';
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clean + '_pg_role_salt'));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return clean;
  }

  let supabaseClient = null;

  function rebuildSupabaseClient() {
    if (!window.supabase || typeof window.supabase.createClient !== 'function') return null;
    const r = readRoleState();
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        headers: {
          'x-pg-studio-key': STUDIO_SYNC_TOKEN,
          'x-pg-studio-role': r.role === 'supervisor' ? 'supervisor' : 'captain'
        }
      }
    });
    window.pgSupabase = supabaseClient;
    return supabaseClient;
  }

  rebuildSupabaseClient();

  window.PG_SUPABASE_CONFIG = Object.freeze({
    url: SUPABASE_URL,
    publishableKey: SUPABASE_PUBLISHABLE_KEY,
    defaultGymId: DEFAULT_GYM_ID
  });

  function renderAccountBadgeInSidebar() {
    if (isCoachMode) return;
    const header = document.getElementById('sidebarBrandHeader');
    if (!header) return;

    let box = document.getElementById('pgAuthAccountCard');
    if (!box) {
      box = document.createElement('div');
      box.id = 'pgAuthAccountCard';
      box.className = 'mt-3 rounded-2xl border border-zinc-800 bg-zinc-900/90 p-2.5 pg-sidebar-hide-collapsed';
      header.appendChild(box);
    }

    const r = readRoleState();
    const isSup = r.role === 'supervisor';
    const roleBadge = isSup
      ? '<span class="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black text-emerald-300">مشرف القاعة 🛡️</span>'
      : '<span class="rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-black text-amber-300">كابتن مدير 👑</span>';

    box.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <div class="h-8 w-8 rounded-xl ${isSup ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'} flex items-center justify-center text-xs font-black shrink-0">
            <i class="fa-solid ${isSup ? 'fa-user-shield' : 'fa-crown'}"></i>
          </div>
          <div class="min-w-0">
            <p class="truncate text-xs font-black text-white">${esc(r.supervisorName)}</p>
            <p class="truncate text-[10px] text-zinc-400">دخول مباشر · بدون حساب Google</p>
          </div>
        </div>
        <button type="button" onclick="pgSwitchRoleQuick()" title="تبديل الصلاحية (مدير / مشرف)" class="rounded-lg bg-zinc-800 hover:bg-zinc-700 px-2.5 py-1.5 text-[10px] font-bold text-amber-300 transition shrink-0">
          تبديل
        </button>
      </div>
      <div class="mt-2 flex items-center justify-between gap-1 text-[10px]">
        ${roleBadge}
        <button type="button" onclick="pgCloudSyncNow?.()" id="pgCloudStatusBadge" class="flex items-center gap-1 rounded-lg bg-zinc-950 border border-zinc-800 px-2 py-0.5 font-bold text-emerald-300 hover:border-amber-400/40">
          <i class="fa-solid fa-database"></i><span>متصل بـ PostgreSQL</span>
        </button>
      </div>
    `;
  }

  window.pgSwitchRoleQuick = function () {
    const info = readRoleState();
    const isSup = info.role === 'supervisor';
    const hasPin = Boolean(info.captainPinHash);
    const old = document.getElementById('pgRoleSwitchModal');
    if (old) old.remove();

    const modal = document.createElement('div');
    modal.id = 'pgRoleSwitchModal';
    modal.className = 'fixed inset-0 z-[95] modal-backdrop flex items-center justify-center p-4';
    modal.onclick = e => { if (e.target === modal) modal.remove(); };
    modal.innerHTML = `
      <section class="card-bg w-full max-w-md rounded-3xl p-5 space-y-4 border border-amber-500/30">
        <header class="flex items-center justify-between border-b border-zinc-800 pb-3">
          <div>
            <h3 class="text-base font-black text-white flex items-center gap-2">
              <i class="fa-solid fa-user-shield text-amber-400"></i> إدارة صلاحية هذا الجهاز
            </h3>
            <p class="text-[11px] text-zinc-400 mt-0.5">الصلاحية الحالية: <strong class="${isSup ? 'text-emerald-400' : 'text-amber-300'}">${isSup ? 'مشرف القاعة (بدون الأرباح)' : 'كابتن مدير (صلاحية كاملة)'}</strong></p>
          </div>
          <button onclick="document.getElementById('pgRoleSwitchModal').remove()" class="rounded-xl bg-zinc-800 px-3 py-1.5 text-xs font-bold text-zinc-200">✕</button>
        </header>

        <div class="space-y-3">
          ${isSup ? '' : `
            <div>
              <label class="block text-xs font-bold text-zinc-300 mb-1">اسم المشرف عند التحويل</label>
              <input id="pgRoleNameInput" value="${esc(info.supervisorName === 'الكابتن' ? 'مشرف القاعة' : info.supervisorName)}" class="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white" />
            </div>
          `}
          <div>
            <label class="block text-xs font-bold text-zinc-300 mb-1">
              ${isSup ? 'أدخل رمز الكابتن السري للعودة إلى صلاحية المدير' : (hasPin ? 'أدخل رمز الكابتن لتأكيد التحويل إلى مشرف' : 'أنشئ رمزاً سرياً للكابتن (4 خانات على الأقل) لحماية الصلاحية')}
            </label>
            <input id="pgRolePinInput" type="password" dir="ltr" placeholder="••••" class="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-center text-base tracking-widest text-amber-300" />
          </div>
        </div>

        <div class="flex flex-wrap gap-2 pt-1">
          ${isSup ? `
            <button onclick="pgConfirmRoleSwitch('captain')" class="flex-1 gold-gradient rounded-xl py-2.5 text-xs font-black">العودة إلى كابتن مدير 👑</button>
          ` : `
            <button onclick="pgConfirmRoleSwitch('supervisor')" class="flex-1 gold-gradient rounded-xl py-2.5 text-xs font-black">تحويل الجهاز إلى مشرف 🛡️</button>
          `}
        </div>
      </section>
    `;
    document.body.appendChild(modal);
  };

  window.pgConfirmRoleSwitch = async function (targetRole) {
    const info = readRoleState();
    const pin = (document.getElementById('pgRolePinInput')?.value || '').trim();
    if (pin.length < 4) {
      showToast?.('الرمز السري يجب أن يكون 4 خانات على الأقل', 'warning');
      return;
    }
    const candidateHash = await hashPin(pin);
    if (info.captainPinHash && candidateHash !== info.captainPinHash) {
      showToast?.('رمز الكابتن غير صحيح', 'error');
      return;
    }

    if (targetRole === 'captain') {
      writeRoleState({ role: 'captain', supervisorName: 'الكابتن', captainPinHash: info.captainPinHash || candidateHash });
      document.getElementById('pgRoleSwitchModal')?.remove();
      showToast?.('تم تفعيل صلاحية الكابتن المدير الكاملة 👑', 'success');
    } else {
      const supName = (document.getElementById('pgRoleNameInput')?.value || '').trim() || 'مشرف القاعة';
      writeRoleState({ role: 'supervisor', supervisorName: supName, captainPinHash: info.captainPinHash || candidateHash });
      document.getElementById('pgRoleSwitchModal')?.remove();
      showToast?.('تم تحويل الجهاز إلى وضع المشرف بنجاح 🛡️', 'success');
    }
  };

  window.pgAuth = {
    getClient: () => supabaseClient,
    getUser: () => ({ id: 'studio-direct', email: '' }),
    getMembership: () => {
      const r = readRoleState();
      return {
        gym_id: DEFAULT_GYM_ID,
        role: r.role === 'supervisor' ? 'supervisor' : 'owner',
        display_name: r.supervisorName,
        email: ''
      };
    },
    getGymId: () => DEFAULT_GYM_ID,
    getRole: () => (readRoleState().role === 'supervisor' ? 'supervisor' : 'owner'),
    isManager: () => readRoleState().role !== 'supervisor',
    isAuthenticated: () => true,
    refreshBadge: renderAccountBadgeInSidebar
  };

  function bootDirectStudioAccess() {
    document.documentElement.classList.remove('pg-auth-locked');
    const oldGate = document.getElementById('pgAuthGate');
    if (oldGate) oldGate.remove();
    renderAccountBadgeInSidebar();
    window.dispatchEvent(new CustomEvent('pg-auth-ready', { detail: { direct: true } }));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootDirectStudioAccess);
  } else {
    bootDirectStudioAccess();
  }
})();
