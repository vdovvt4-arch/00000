'use strict';
// =========================================================
// ميزات إضافية - Power Gym
// 1) القفل التلقائي عند الخمول (يعمل فقط إذا كان رمز PIN مفعلاً)
// 2) إرسال كورس اللاعب (من ملاحظات الكورس) إلى التليكرام الخاص به
// يعتمد على دوال app.js: players, gymProfile, telegramDirectory, getTelegramSettings,
// formatIraqiPhone, dataURLtoBlob, escapeTelegramHtml, sanitizeCourseImage, showToast, logActivity
// =========================================================
(function () {
  const $ = id => document.getElementById(id);

  // ---------- 1) القفل التلقائي ----------
  const AUTOLOCK_KEY = 'power_gym_autolock_minutes_v1';
  const AUTOLOCK_OPTIONS = [0, 1, 2, 5, 10, 15, 30];
  let lastActivity = Date.now();

  function getAutoLockMinutes() {
    const raw = localStorage.getItem(AUTOLOCK_KEY);
    const n = raw === null ? 5 : Number(raw);
    return AUTOLOCK_OPTIONS.includes(n) ? n : 5;
  }

  function touch() { lastActivity = Date.now(); }

  function lockIfIdle() {
    const minutes = getAutoLockMinutes();
    if (!minutes) return;
    if (!localStorage.getItem(STORAGE_KEYS.PIN_HASH)) return; // لا قفل بدون PIN
    const lock = $('lockScreenModal');
    if (!lock || !lock.classList.contains('hidden')) return;
    if (Date.now() - lastActivity < minutes * 60 * 1000) return;
    $('unlockPinInput').value = '';
    $('lockErrorMsg').classList.add('hidden');
    lock.classList.remove('hidden');
    logActivity(`قفل تلقائي بعد ${minutes} دقيقة خمول`);
  }

  function initAutoLock() {
    // شاشة القفل يجب أن تعلو كل النوافذ الأخرى
    const lock = $('lockScreenModal');
    if (lock) lock.style.zIndex = '9999';
    ['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel', 'scroll'].forEach(ev =>
      window.addEventListener(ev, touch, { passive: true, capture: true }));
    setInterval(lockIfIdle, 10000);

    const row = $('newPinInput') && $('newPinInput').closest('.flex');
    if (!row) return;
    const box = document.createElement('div');
    box.className = 'mt-3';
    box.innerHTML = `
      <label class="block text-xs font-bold text-slate-300 mb-1">القفل التلقائي عند عدم استخدام النظام</label>
      <select id="autoLockSelect" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white">
        ${AUTOLOCK_OPTIONS.map(m => `<option value="${m}">${m === 0 ? 'معطّل' : `بعد ${m} دقيقة`}</option>`).join('')}
      </select>
      <p class="text-[11px] text-slate-400 mt-1">يعمل فقط بعد تعيين رمز PIN. الافتراضي 5 دقائق.</p>`;
    row.insertAdjacentElement('afterend', box);
    const select = $('autoLockSelect');
    select.value = String(getAutoLockMinutes());
    select.addEventListener('change', () => {
      localStorage.setItem(AUTOLOCK_KEY, select.value);
      touch();
      showToast(Number(select.value) ? `تم ضبط القفل التلقائي بعد ${select.value} دقيقة 🔒` : 'تم تعطيل القفل التلقائي', 'info');
      if (Number(select.value) && !localStorage.getItem(STORAGE_KEYS.PIN_HASH)) {
        showToast('لن يعمل القفل قبل تعيين رمز PIN.', 'warning');
      }
    });
  }

  // ---------- 2) إرسال الكورس للاعب عبر التليكرام ----------
  let courseViewPlayerId = '';
  let sending = false;

  function resolveChatId(player) {
    return player.playerChatId ||
      telegramDirectory?.phoneToChatId?.[formatIraqiPhone(player.phone)]?.chatId || '';
  }

  function chunkText(text, size) {
    const out = [];
    for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
    return out;
  }

  // يرجع { ok, reason }
  async function sendCourseToPlayer(player, silent) {
    const notes = String(player.courseNotes || '').trim();
    const images = (Array.isArray(player.courseImages) ? player.courseImages : []).map(sanitizeCourseImage).filter(Boolean);
    const warn = msg => { if (!silent) showToast(msg, 'warning'); return { ok: false, reason: msg }; };
    if (!notes && images.length === 0) return warn('لا يوجد كورس مكتوب لهذا اللاعب. اكتب تفاصيل الكورس أولاً.');
    const { botToken } = getTelegramSettings();
    if (!botToken) return warn('أدخل توكن بوت التليكرام من الإعدادات أولاً.');
    const chatId = resolveChatId(player);
    if (!chatId) return warn('اللاعب غير مربوط بالتليكرام: يجب أن يضغط Start على البوت أو أدخل Chat ID له.');

    const header = `<b>📋 كورسك التدريبي - ${escapeTelegramHtml(gymProfile.gymName)}</b>\n👤 ${escapeTelegramHtml(player.name)}`;
    const footer = gymProfile.supervisorName ? `\n\n— الكابتن: ${escapeTelegramHtml(gymProfile.supervisorName)}` : '';
    const body = notes ? `\n\n${escapeTelegramHtml(notes)}` : '';
    const parts = chunkText(header + body + footer, 3900);
    const api = `https://api.telegram.org/bot${botToken}`;

    try {
      for (const part of parts) {
        const r = await fetch(`${api}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: part, parse_mode: 'HTML' })
        });
        const d = await r.json();
        if (!d.ok) return warn(`تيليكرام رفض الإرسال: ${d.description || 'خطأ غير معروف'}`);
      }
      let failedImages = 0;
      for (let i = 0; i < images.length; i++) {
        const fd = new FormData();
        fd.append('chat_id', chatId);
        fd.append('photo', dataURLtoBlob(images[i]), `course-${i + 1}.jpg`);
        fd.append('caption', `صفحة ${i + 1} من ${images.length} - كورس ${player.name}`);
        const r = await fetch(`${api}/sendPhoto`, { method: 'POST', body: fd });
        const d = await r.json();
        if (!d.ok) failedImages++;
      }
      logActivity(`إرسال كورس اللاعب ${player.name} إلى التليكرام`);
      if (!silent) {
        showToast(failedImages
          ? `أُرسل النص لكن فشل إرسال ${failedImages} صورة.`
          : `تم إرسال الكورس إلى ${player.name} على التليكرام ✅`, failedImages ? 'warning' : 'success');
      }
      return { ok: failedImages === 0 };
    } catch (e) {
      console.warn('Course send error:', e);
      return warn('تعذر الاتصال بتليكرام. تحقق من الإنترنت.');
    }
  }

  window.sendCurrentCourseToPlayer = async function () {
    if (sending) return;
    const player = players.find(p => p.id === courseViewPlayerId);
    if (!player) return;
    const btn = $('btnSendCourseTg');
    sending = true;
    if (btn) { btn.disabled = true; btn.style.opacity = '0.6'; }
    try {
      await sendCourseToPlayer(player, false);
    } finally {
      sending = false;
      if (btn) { btn.disabled = false; btn.style.opacity = ''; }
    }
  };

  function injectCourseUi() {
    // خيار إرسال الكورس وصوره مباشرة لرقم اللاعب على واتساب عند الحفظ (بدون تليكرام)
    const notes = $('courseNotes');
    if (notes && !$('sendCourseWhatsAppOnSave')) {
      const holder = notes.parentElement;
      const label = document.createElement('label');
      label.className = 'flex items-center gap-2 text-xs text-emerald-300 font-bold mt-2 cursor-pointer';
      label.innerHTML = '<input type="checkbox" id="sendCourseWhatsAppOnSave" class="accent-emerald-400 w-4 h-4 rounded"> <i class="fa-brands fa-whatsapp text-emerald-400"></i> <span>إرسال الكورس وصوره على رقم اللاعب بالواتساب عند الحفظ</span>';
      holder.appendChild(label);
    }
  }

  function wrapHooks() {
    const origOpen = window.openPlayerCourseModal;
    window.openPlayerCourseModal = function (playerId) {
      courseViewPlayerId = playerId;
      return origOpen.apply(this, arguments);
    };

    const origSave = window.savePlayer;
    window.savePlayer = async function () {
      const editingId = $('editingPlayerId').value;
      const wantSendCourseWa = Boolean($('sendCourseWhatsAppOnSave') && $('sendCourseWhatsAppOnSave').checked);
      const knownIds = new Set(players.map(p => p.id));
      if (wantSendCourseWa) {
        window.__pgSkipSaveWhatsAppOnce = true;
      }
      try {
        await origSave.apply(this, arguments);
      } finally {
        if (wantSendCourseWa) {
          const saved = editingId
            ? players.find(p => p.id === editingId)
            : players.find(p => !knownIds.has(p.id));
          if (saved && typeof window.sendPlayerCourseWhatsApp === 'function') {
            await window.sendPlayerCourseWhatsApp(saved.id);
          }
        }
      }
    };
  }

  // ---------- 3) تصوير الكورس بالكاميرا ----------
  let camStream = null;

  function stopCamera() {
    if (camStream) camStream.getTracks().forEach(t => t.stop());
    camStream = null;
    const v = $('camVideo');
    if (v) v.srcObject = null;
  }

  async function startCamera(deviceId) {
    stopCamera();
    const status = $('camStatus');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      status.textContent = 'الكاميرا غير مدعومة في هذا الجهاز.';
      return;
    }
    try {
      status.textContent = 'جاري تشغيل الكاميرا...';
      camStream = await navigator.mediaDevices.getUserMedia({
        video: deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false
      });
      $('camVideo').srcObject = camStream;
      await $('camVideo').play().catch(() => {});
      status.textContent = '';
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
      const sel = $('camSelect');
      const current = camStream.getVideoTracks()[0].getSettings().deviceId;
      sel.innerHTML = devices.map((d, i) => `<option value="${escapeHtml(d.deviceId)}">${escapeHtml(d.label || `كاميرا ${i + 1}`)}</option>`).join('');
      if (current) sel.value = current;
      sel.style.display = devices.length > 1 ? '' : 'none';
    } catch (e) {
      console.warn('Camera error:', e);
      status.textContent = e && e.name === 'NotAllowedError'
        ? 'تم رفض إذن الكاميرا. اسمح للتطبيق باستخدام الكاميرا من إعدادات ويندوز (الخصوصية > الكاميرا).'
        : 'لا توجد كاميرا متاحة أو أنها مستخدمة من برنامج آخر.';
    }
  }

  function updateCamCounter() {
    const el = $('camCounter');
    if (el) el.textContent = `الصور المحفوظة: ${courseImagesDraft.length} / 5`;
  }

  window.openCourseCamera = function () {
    if (courseImagesDraft.length >= 5) { showToast('وصلت للحد الأقصى: 5 صور.', 'warning'); return; }
    $('camModal').classList.remove('hidden');
    updateCamCounter();
    startCamera();
  };

  window.closeCourseCamera = function () {
    stopCamera();
    $('camModal').classList.add('hidden');
  };

  window.switchCourseCamera = function (id) { startCamera(id); };

  window.captureCoursePhoto = async function () {
    const video = $('camVideo');
    if (!camStream || !video.videoWidth) { showToast('الكاميرا غير جاهزة بعد.', 'warning'); return; }
    if (courseImagesDraft.length >= 5) { showToast('وصلت للحد الأقصى: 5 صور.', 'warning'); return; }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) { showToast('تعذر التقاط الصورة.', 'error'); return; }
    try {
      const file = new File([blob], 'course-photo.jpg', { type: 'image/jpeg' });
      courseImagesDraft.push(await compressCourseImage(file));
      renderCourseImagesPreview();
      updateCamCounter();
      showToast('تم التقاط صفحة الكورس 📸', 'success');
      if (courseImagesDraft.length >= 5) window.closeCourseCamera();
    } catch (e) {
      showToast(e.message || 'تعذرت معالجة الصورة.', 'error');
    }
  };

  function injectCameraUi() {
    const fileInput = $('courseImagesInput');
    if (fileInput) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('onclick', 'openCourseCamera()');
      btn.className = 'mb-2 w-full bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/30 rounded-xl py-2 text-xs font-black';
      btn.innerHTML = '<i class="fa-solid fa-camera ml-1"></i> تصوير الكورس بالكاميرا';
      fileInput.insertAdjacentElement('beforebegin', btn);
    }
    const modal = document.createElement('div');
    modal.id = 'camModal';
    modal.className = 'fixed inset-0 modal-backdrop hidden flex items-center justify-center p-4';
    modal.style.zIndex = '60';
    modal.innerHTML = `
      <div class="card-bg w-full max-w-2xl rounded-3xl p-5 border border-slate-700 shadow-2xl">
        <div class="flex justify-between items-center pb-3 border-b border-slate-800 mb-3">
          <h3 class="text-lg font-black text-white"><i class="fa-solid fa-camera text-sky-400 ml-2"></i>تصوير الكورس</h3>
          <button type="button" onclick="closeCourseCamera()" class="text-slate-400 hover:text-white w-8 h-8 rounded-lg bg-slate-800"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <video id="camVideo" autoplay playsinline muted class="w-full max-h-[55vh] bg-black rounded-2xl object-contain"></video>
        <p id="camStatus" class="text-xs text-sky-300 mt-2"></p>
        <div class="flex flex-wrap items-center gap-2 mt-3">
          <select id="camSelect" onchange="switchCourseCamera(this.value)" style="display:none" class="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"></select>
          <button type="button" onclick="captureCoursePhoto()" class="flex-1 bg-sky-500 hover:bg-sky-400 text-black font-black py-2.5 rounded-xl"><i class="fa-solid fa-camera ml-1"></i> التقاط</button>
          <button type="button" onclick="closeCourseCamera()" class="px-5 bg-slate-800 text-slate-200 font-bold py-2.5 rounded-xl">تم</button>
        </div>
        <p id="camCounter" class="text-[11px] text-slate-400 mt-2"></p>
        <p class="text-[11px] text-slate-400">الصور تُحفظ ضمن ملف الكورس، ويمكنك إرسالها مباشرة لرقم اللاعب على واتساب بعد الحفظ.</p>
      </div>`;
    document.body.appendChild(modal);
  }

  // ---------- 4) نسخة الويب / الهاتف (PWA + التحديث الفوري الأنيق) ----------
  function showPwaUpdateBanner(waitingWorker, reg) {
    if (!waitingWorker) return;
    let banner = $('pgPwaUpdateBanner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'pgPwaUpdateBanner';
      banner.className = 'pg-pwa-update-banner';
      banner.setAttribute('role', 'status');
      banner.setAttribute('aria-live', 'polite');
      document.body.appendChild(banner);
    }

    banner.classList.remove('hidden');
    banner.innerHTML = `
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-2xl gold-gradient flex items-center justify-center text-zinc-950 text-base shrink-0 shadow-lg">
          <i class="fa-solid fa-bolt"></i>
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between gap-2">
            <h4 class="text-xs sm:text-sm font-black text-white">تحديث جديد جاهز للموقع ⚡</h4>
            <span class="rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-black text-emerald-300">جاهز للتفعيل</span>
          </div>
          <p class="text-[11px] text-zinc-300 mt-1 leading-5">تم تحميل أحدث نسخة من المنظومة في الخلفية. حدّث الآن لتفعيل المميزات وتحسينات السرعة فوراً.</p>
          <div class="flex items-center gap-2 mt-2.5">
            <button type="button" id="pgPwaApplyUpdateBtn" class="flex-1 gold-gradient rounded-xl py-2 px-3 text-xs font-black flex items-center justify-center gap-1.5">
              <i class="fa-solid fa-rotate"></i>
              <span>تحديث فوري الآن</span>
            </button>
            <button type="button" id="pgPwaDismissUpdateBtn" class="rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 py-2 px-3 text-xs font-bold">
              لاحقاً
            </button>
          </div>
        </div>
      </div>
    `;

    const applyBtn = $('pgPwaApplyUpdateBtn');
    const dismissBtn = $('pgPwaDismissUpdateBtn');
    if (applyBtn) {
      applyBtn.onclick = () => {
        applyBtn.disabled = true;
        applyBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>جارٍ التحديث...</span>';
        try { sessionStorage.setItem('pg_pwa_updated_toast', '1'); } catch { /* ignore */ }
        const target = (reg && reg.waiting) || waitingWorker;
        target.postMessage({ type: 'SKIP_WAITING' });
        setTimeout(() => window.location.reload(), 1600);
      };
    }
    if (dismissBtn) {
      dismissBtn.onclick = () => banner.classList.add('hidden');
    }
  }

  function initPwa() {
    const isDesktopApp = Boolean(window.powerGymDesktop && window.powerGymDesktop.isDesktop);
    if (isDesktopApp || !/^https?:$/.test(location.protocol)) return;

    try {
      if (sessionStorage.getItem('pg_pwa_updated_toast') === '1') {
        sessionStorage.removeItem('pg_pwa_updated_toast');
        setTimeout(() => {
          if (typeof showToast === 'function') {
            showToast('تم تحديث المنظومة إلى أحدث نسخة بنجاح ✨', 'success');
          }
        }, 1100);
      }
    } catch { /* ignore */ }

    if ('serviceWorker' in navigator) {
      let refreshingOnControllerChange = false;
      const hadInitialController = Boolean(navigator.serviceWorker.controller);

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadInitialController || refreshingOnControllerChange) return;
        refreshingOnControllerChange = true;
        window.location.reload();
      });

      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
        .then(reg => {
          const watchInstallingWorker = worker => {
            if (!worker) return;
            worker.addEventListener('statechange', () => {
              if (worker.state === 'installed' && navigator.serviceWorker.controller) {
                showPwaUpdateBanner(reg.waiting || worker, reg);
              }
            });
          };

          if (reg.waiting && navigator.serviceWorker.controller) {
            showPwaUpdateBanner(reg.waiting, reg);
          }
          if (reg.installing) {
            watchInstallingWorker(reg.installing);
          }

          reg.addEventListener('updatefound', () => {
            watchInstallingWorker(reg.installing);
          });

          window.pgCheckForAppUpdate = async function (manualFeedback = false) {
            try {
              await reg.update();
              if (reg.waiting && navigator.serviceWorker.controller) {
                showPwaUpdateBanner(reg.waiting, reg);
                return true;
              }
              if (manualFeedback && typeof showToast === 'function') {
                showToast('أنت تعمل على أحدث إصدار من المنظومة ✓', 'success');
              }
              return false;
            } catch {
              if (manualFeedback && typeof showToast === 'function') {
                showToast('تعذر التحقق من التحديثات حالياً — تأكد من الاتصال بالإنترنت', 'warning');
              }
              return false;
            }
          };

          // فحص تلقائي للتحديثات عند الفتح وعند العودة للتطبيق على الموبايل وكل 5 دقائق
          setTimeout(() => reg.update().catch(() => {}), 3000);
          document.addEventListener('visibilitychange', () => {
            if (!document.hidden && navigator.onLine) reg.update().catch(() => {});
          });
          window.addEventListener('online', () => reg.update().catch(() => {}));
          setInterval(() => {
            if (!document.hidden && navigator.onLine) reg.update().catch(() => {});
          }, 5 * 60 * 1000);
        })
        .catch(e => console.warn('SW register failed:', e));
    }

    // طلب تخزين دائم حتى لا يمسح المتصفح بيانات القاعة عند امتلاء المساحة
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(() => {});
    }

    const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (standalone) return;

    const DISMISS_KEY = 'pg_pwa_install_dismissed_at_v1';
    const isDismissedRecently = () => {
      try {
        const ts = Number(localStorage.getItem(DISMISS_KEY) || 0);
        return ts > 0 && (Date.now() - ts) < 7 * 24 * 60 * 60 * 1000;
      } catch {
        return false;
      }
    };

    let deferredPrompt = null;
    const renderInstallBanner = ({ title, subtitle, btnLabel, iconClass, onAction }) => {
      if (isDismissedRecently()) return;
      let banner = $('pgPwaInstallBanner');
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'pgPwaInstallBanner';
        banner.className = 'pg-pwa-install-pill';
        document.body.appendChild(banner);
      }
      banner.classList.remove('hidden');
      banner.innerHTML = `
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-9 h-9 rounded-xl gold-gradient flex items-center justify-center text-zinc-950 text-sm shrink-0 shadow">
            <i class="${iconClass}"></i>
          </div>
          <div class="min-w-0">
            <p class="text-xs font-black text-white truncate">${title}</p>
            <p class="text-[10px] text-zinc-400 font-bold truncate">${subtitle}</p>
          </div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" id="pwaInstallActionBtn" class="gold-gradient rounded-xl px-3 py-2 text-[11px] font-black whitespace-nowrap">${btnLabel}</button>
          <button type="button" id="pwaInstallDismissBtn" aria-label="إغلاق إشعار التثبيت" class="w-8 h-8 rounded-xl bg-zinc-800/90 hover:bg-zinc-700 text-zinc-400 hover:text-white flex items-center justify-center text-xs"><i class="fa-solid fa-xmark"></i></button>
        </div>
      `;
      $('pwaInstallActionBtn')?.addEventListener('click', onAction);
      $('pwaInstallDismissBtn')?.addEventListener('click', () => {
        try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* ignore */ }
        banner.remove();
      });
    };

    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      deferredPrompt = e;
      renderInstallBanner({
        title: 'تثبيت تطبيق Power Gym',
        subtitle: 'وصول أسرع بوضع التطبيق الكامل على أندرويد',
        btnLabel: 'تثبيت الآن',
        iconClass: 'fa-solid fa-mobile-screen-button',
        onAction: async () => {
          if (!deferredPrompt) return;
          deferredPrompt.prompt();
          await deferredPrompt.userChoice.catch(() => {});
          deferredPrompt = null;
          $('pgPwaInstallBanner')?.remove();
        }
      });
    });

    window.addEventListener('appinstalled', () => {
      $('pgPwaInstallBanner')?.remove();
      showToast('تم تثبيت التطبيق على جهازك ✅', 'success');
    });

    // آيفون وآيباد iOS / iPadOS (لا يدعمان beforeinstallprompt)
    const ua = navigator.userAgent || '';
    const isIos = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && Number(navigator.maxTouchPoints || 0) > 1);
    if (isIos) {
      setTimeout(() => {
        if (deferredPrompt) return;
        renderInstallBanner({
          title: 'إضافة للشاشة الرئيسية للآيفون',
          subtitle: 'اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية»',
          btnLabel: 'الطريقة',
          iconClass: 'fa-brands fa-apple',
          onAction: () => {
            showToast('في سفاري: اضغط زر المشاركة (المربع مع السهم للأعلى ↑) ثم اختر «إضافة إلى الشاشة الرئيسية».', 'info');
            try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* ignore */ }
            $('pgPwaInstallBanner')?.remove();
          }
        });
      }, 4500);
    }
  }

  // ---------- 5) إشعار انتهاء الاشتراك للاعب ----------
  // يُرسل مرة واحدة لكل تاريخ انتهاء، ويُسجَّل داخل threeDayRemindersSent بمفتاح `${endDate}_expired`
  // (يُصفَّر تلقائياً عند التجديد). نغطي آخر 3 أيام فقط لتفادي إرسال رسائل للمنتهين منذ زمن بعيد.
  let expiryRunning = false;

  function buildExpiredText(player) {
    const sub = getSubscriptionStatus(player.endDate);
    const debt = Number(player.debtAmount) || 0;
    const phone = (financeLedger.receiptSettings && financeLedger.receiptSettings.phone) || '';
    const endLine =
      sub.diffDays === 1 ? `نُعلمك بأن اشتراكك يُصنَّف الآن <b>منتهياً</b> (يتبقى يوم واحد وينتهي بتاريخ <b>${escapeTelegramHtml(getArabicDayName(player.endDate))} ${escapeTelegramHtml(player.endDate)}</b>).` :
      sub.diffDays === 0 ? `نُعلمك بأن اشتراكك <b>ينتهي اليوم</b> بتاريخ <b>${escapeTelegramHtml(getArabicDayName(player.endDate))} ${escapeTelegramHtml(player.endDate)}</b>.` :
      `نُعلمك بأن اشتراكك <b>انتهى</b> بتاريخ <b>${escapeTelegramHtml(getArabicDayName(player.endDate))} ${escapeTelegramHtml(player.endDate)}</b>.`;
    return [
      `⛔ <b>إشعار انتهاء الاشتراك في القاعة</b>`,
      `🏋️‍♂️ <b>${escapeTelegramHtml(gymProfile.gymName)}</b> (${escapeTelegramHtml(gymProfile.gymBranch)})`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `مرحباً كابتن <b>${escapeTelegramHtml(player.name)}</b> 💪`,
      endLine,
      debt > 0 ? `💰 المتبقي عليك: <b>${debt.toLocaleString('en-US')}</b> د.ع` : '',
      `━━━━━━━━━━━━━━━━━━━━`,
      `تعال للقاعة لتجديد الاشتراك وكمّل رحلتك بدون انقطاع يا بطل! 🔥`,
      phone ? `📞 ${escapeTelegramHtml(phone)}` : ''
    ].filter(Boolean).join('\n');
  }

  async function runExpiryNotices() {
    if (expiryRunning) return;
    const { botToken } = getTelegramSettings();
    if (!botToken) return;
    expiryRunning = true;
    let sent = 0;
    try {
      for (const player of players.slice()) {
        const { status, diffDays } = getSubscriptionStatus(player.endDate);
        if (status !== 'expired' || diffDays >= 0 || diffDays < -3) continue;
        const key = `${player.endDate}_expired`;
        if (!Array.isArray(player.threeDayRemindersSent)) player.threeDayRemindersSent = [];
        if (player.threeDayRemindersSent.includes(key)) continue;
        if (!resolveChatId(player) || typeof sendDirectTelegramMessageToPlayer !== 'function') continue;
        player.playerChatId = player.playerChatId || resolveChatId(player);
        const ok = await sendDirectTelegramMessageToPlayer(player, buildExpiredText(player));
        if (ok) {
          player.threeDayRemindersSent.push(key);
          sent++;
          await new Promise(r => setTimeout(r, 350));
        }
      }
    } catch (e) {
      console.warn('Expiry notice error:', e);
    } finally {
      expiryRunning = false;
    }
    if (sent > 0) {
      savePlayersToStorage();
      logActivity(`إرسال إشعار انتهاء الاشتراك لـ ${sent} لاعب`);
      showToast(`تم إرسال إشعار انتهاء الاشتراك لـ ${sent} لاعب على التليكرام ⛔`, 'info');
    }
  }

  function initExpiryNotices() {
    setTimeout(runExpiryNotices, 6000);
    setInterval(runExpiryNotices, 5 * 60 * 1000);
  }

  // ---------- 6) زر "حفظ فقط" بدون إرسال أي رسائل ----------
  function updateSaveBtnLabel() {
    const btn = $('saveBtn');
    const chk = $('sendActivationOnSave');
    if (!btn || !chk || btn.disabled) return;
    const editing = Boolean($('editingPlayerId').value);
    btn.textContent = chk.checked
      ? (editing ? 'حفظ التعديلات وإشعار واتساب' : 'حفظ وإشعار واتساب')
      : (editing ? 'حفظ التعديلات' : 'حفظ اللاعب');
  }

  function initSaveOnly() {
    const saveBtn = $('saveBtn');
    const form = $('playerForm');
    if (!saveBtn || !form) return;

    const only = document.createElement('button');
    only.type = 'button';
    only.id = 'saveOnlyBtn';
    only.className = 'px-4 bg-slate-700 hover:bg-slate-600 text-white font-black py-3 rounded-xl text-sm whitespace-nowrap';
    only.innerHTML = '<i class="fa-solid fa-floppy-disk ml-1"></i> حفظ فقط';
    only.title = 'حفظ البيانات بدون إرسال أي رسالة للاعب (تفعيل أو كورس)';
    saveBtn.insertAdjacentElement('afterend', only);

    only.addEventListener('click', () => {
      if (!form.reportValidity()) return;
      const act = $('sendActivationOnSave');
      const course = $('sendCourseWhatsAppOnSave');
      const prevAct = act ? act.checked : false;
      const prevCourse = course ? course.checked : false;
      if (act) act.checked = false;
      if (course) course.checked = false;
      // savePlayer يقرأ الخيارات بشكل متزامن عند بدء الحفظ، ثم نعيدها كما كانت
      window.__pgSkipSaveWhatsAppOnce = true;
      form.requestSubmit();
      window.__pgSkipSaveWhatsAppOnce = false;
      if (act) act.checked = prevAct;
      if (course) course.checked = prevCourse;
    });

    const act = $('sendActivationOnSave');
    if (act) act.addEventListener('change', updateSaveBtnLabel);

    // عند فتح نافذة الإضافة أو التعديل: إعادة ضبط خيار إرسال الكورس تلقائياً
    const origEdit = window.openEditModal;
    window.openEditModal = function () {
      origEdit.apply(this, arguments);
      if ($('sendActivationOnSave')) $('sendActivationOnSave').checked = false;
      if ($('sendCourseWhatsAppOnSave')) $('sendCourseWhatsAppOnSave').checked = false;
      updateSaveBtnLabel();
    };
    const origAdd = window.openAddModal;
    window.openAddModal = function () {
      origAdd.apply(this, arguments);
      if ($('sendCourseWhatsAppOnSave')) $('sendCourseWhatsAppOnSave').checked = false;
      updateSaveBtnLabel();
    };

    // زر تجديد فقط في نافذة التجديد السريع (بدون إرسال رسالة تليكرام)
    const renewConfirmBtn = document.querySelector('#renewModal button[onclick="confirmRenewSubscription()"]');
    if (renewConfirmBtn && !$('renewOnlyBtn')) {
      const renewOnly = document.createElement('button');
      renewOnly.type = 'button';
      renewOnly.id = 'renewOnlyBtn';
      renewOnly.className = 'px-4 bg-slate-700 hover:bg-slate-600 text-white font-black py-2.5 rounded-xl text-sm whitespace-nowrap transition';
      renewOnly.innerHTML = '<i class="fa-solid fa-floppy-disk ml-1"></i> تجديد وحفظ فقط';
      renewOnly.title = 'تجديد الاشتراك وحفظه بدون إرسال رسالة تليكرام';
      renewConfirmBtn.insertAdjacentElement('afterend', renewOnly);
      renewOnly.addEventListener('click', async () => {
        window.__skipRenewTelegramOnce = true;
        try {
          await window.confirmRenewSubscription();
        } finally {
          window.__skipRenewTelegramOnce = false;
        }
      });
    }
  }

  // ---------- 7) واجهة الهاتف المحمول المستقلة وشريط التنقل السفلي ----------
  window.reloadPowerGymStateFromPhoneDB = function () {
    try {
      if (typeof loadDataFromStorage === 'function') loadDataFromStorage();
      if (typeof applyGymBrandingToUI === 'function') applyGymBrandingToUI();
      if (typeof updateBotIndicator === 'function') updateBotIndicator();
      if (typeof renderPlayers === 'function') renderPlayers();
    } catch (e) {
      console.warn('PhoneDB reload warning:', e);
    }
  };

  window.closeAllModalsForMobileNav = function () {
    ['playerModal', 'courseRecordModal', 'financeModal', 'smartCalendarModal', 'renewModal', 'idCardModal', 'auditLogModal', 'settingsModal', 'rcListModal', 'rcViewModal', 'rcSettingsModal', 'rcCloseModal', 'rcMiscModal', 'monthlyReportModal', 'camModal', 'pgPlayerProfileModal', 'pgCmdPaletteModal'].forEach(id => {
      const el = $(id);
      if (el && !el.classList.contains('hidden')) el.classList.add('hidden');
    });
    ['pgStoreModal', 'pgAdvancedModal', 'pgSmartWaModal', 'pgTplModal', 'pgFreezeModal'].forEach(id => {
      const el = $(id);
      if (el) el.remove();
    });
    if (typeof closeMobileMenu === 'function') closeMobileMenu();
  };

  window.setMobileNavActive = function (tabId) {
    document.querySelectorAll('#mobileBottomNav .mnav-btn').forEach(btn => {
      btn.classList.toggle('is-active', btn.id === tabId);
    });
  };

  window.shareDatabaseOnPhone = async function () {
    try {
      const backupData = {
        schemaVersion: typeof SCHEMA_VERSION !== 'undefined' ? SCHEMA_VERSION : '2.0.0',
        gymProfile,
        financeLedger,
        exportedAt: new Date().toISOString(),
        players
      };
      const fileName = `power_gym_backup_${getTodayDateString()}.json`;
      const jsonStr = JSON.stringify(backupData, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const file = new File([blob], fileName, { type: 'application/json' });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `نسخة احتياطية - ${gymProfile.gymName}`,
          text: `نسخة احتياطية لبيانات التلفون (${players.length} لاعب) بتاريخ ${getTodayDateString()}`,
          files: [file]
        });
        logActivity('مشاركة النسخة الاحتياطية من التلفون');
        showToast('تمت مشاركة النسخة الاحتياطية بنجاح 📲', 'success');
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    if (typeof exportDatabase === 'function') exportDatabase();
  };

  function updatePhoneStorageCard() {
    const infoEl = $('phoneStorageStatsText');
    if (!infoEl) return;
    const bytes = (window.powerGymPhoneStorage && typeof window.powerGymPhoneStorage.getUsedBytes === 'function')
      ? window.powerGymPhoneStorage.getUsedBytes()
      : 0;
    const kb = Math.max(1, Math.round(bytes / 1024));
    const sizeText = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
    infoEl.textContent = `محفوظة محلياً داخل التلفون (${players.length} لاعب · ${sizeText})`;
  }

  function injectMobileBottomNav() {
    if ($('mobileBottomNav')) return;

    // إضافة رابط التقرير الشهري في القائمة الجانبية إن لم يكن موجوداً
    const calBtn = document.querySelector('#desktopSidebar button[onclick*="openSmartCalendarModal"]');
    if (calBtn && !document.querySelector('#desktopSidebar button[onclick*="openMonthlyReportModal"]')) {
      const repBtn = document.createElement('button');
      repBtn.className = 'sidebar-link';
      repBtn.setAttribute('onclick', 'if(typeof openMonthlyReportModal==="function") openMonthlyReportModal(); closeMobileMenu();');
      repBtn.innerHTML = '<i class="fa-solid fa-file-lines"></i><span>التقرير الشهري</span>';
      calBtn.insertAdjacentElement('afterend', repBtn);
    }

    const nav = document.createElement('nav');
    nav.id = 'mobileBottomNav';
    nav.setAttribute('aria-label', 'شريط تنقل الهاتف');
    nav.innerHTML = `
      <button type="button" id="mnav-players" class="mnav-btn is-active" onclick="closeAllModalsForMobileNav(); pgSwitchWorkspace?.('members'); setMobileNavActive('mnav-players');">
        <i class="fa-solid fa-users"></i>
        <span>المشتركون</span>
      </button>
      <button type="button" id="mnav-attendance" class="mnav-btn" onclick="closeAllModalsForMobileNav(); pgSwitchWorkspace?.('gate'); setMobileNavActive('mnav-attendance');">
        <i class="fa-solid fa-qrcode"></i>
        <span>الحضور</span>
      </button>
      <button type="button" id="mnav-add" class="mnav-fab" onclick="closeAllModalsForMobileNav(); openAddModal();">
        <i class="fa-solid fa-user-plus"></i>
        <span>+ مشترك</span>
      </button>
      <button type="button" id="mnav-insights" class="mnav-btn" onclick="closeAllModalsForMobileNav(); openFinanceModal('treasury'); setMobileNavActive('mnav-insights');">
        <i class="fa-solid fa-sack-dollar"></i>
        <span>المالية</span>
      </button>
      <button type="button" id="mnav-menu" class="mnav-btn" onclick="toggleMobileMenu();">
        <i class="fa-solid fa-grip"></i>
        <span>القائمة</span>
      </button>
    `;
    document.body.appendChild(nav);

    // إضافة بطاقة ذاكرة التلفون المستقلة وزر مشاركة النسخة الاحتياطية داخل نافذة الإعدادات
    const exportBtn = document.querySelector('#settingsModal button[onclick="exportDatabase()"]');
    if (exportBtn && exportBtn.parentElement && !$('phoneShareBackupBtn')) {
      const grid = exportBtn.parentElement;
      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.id = 'phoneShareBackupBtn';
      shareBtn.setAttribute('onclick', 'shareDatabaseOnPhone()');
      shareBtn.className = 'col-span-2 bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-sky-300 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2';
      shareBtn.innerHTML = '<i class="fa-solid fa-share-nodes text-sky-400"></i> مشاركة النسخة الاحتياطية للهاتف (واتساب / ملفات)';
      grid.appendChild(shareBtn);

      const storageCard = document.createElement('div');
      storageCard.id = 'phoneStorageStatusCard';
      storageCard.className = 'mt-3 bg-emerald-950/30 border border-emerald-500/30 rounded-2xl p-3 text-xs flex items-center justify-between gap-2';
      storageCard.innerHTML = `
        <div class="flex items-center gap-2">
          <i class="fa-solid fa-mobile-screen-button text-emerald-400 text-base"></i>
          <div>
            <p class="font-black text-emerald-300 text-[11px]">ذاكرة التلفون المستقلة (IndexedDB + Local)</p>
            <p id="phoneStorageStatsText" class="text-[10px] text-slate-300 mt-0.5">كل البيانات محفوظة داخل جهازك بشكل مستقل وآمن</p>
          </div>
        </div>
        <span class="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-black whitespace-nowrap">نشط ✅</span>
      `;
      grid.insertAdjacentElement('afterend', storageCard);
    }

    const origOpenSettings = window.openSettingsModal;
    if (typeof origOpenSettings === 'function') {
      window.openSettingsModal = function () {
        origOpenSettings.apply(this, arguments);
        updatePhoneStorageCard();
      };
    }
  }

  // ---------- 8) تحويل القوائم والخيارات إلى شريط الخيارات المنزلق (.radio-container / .glider) ----------
  function mountGliderForSelect(selectId, radioGroupName, extraClass) {
    const sel = $(selectId);
    if (!sel || sel.dataset.gliderMounted === '1') return null;
    sel.dataset.gliderMounted = '1';
    sel.classList.add('hidden');

    const opts = Array.from(sel.options);
    const box = document.createElement('div');
    box.className = `radio-container ${extraClass || ''}`;
    box.style.setProperty('--total-radio', String(opts.length));

    let html = '';
    opts.forEach((opt, idx) => {
      const rid = `${radioGroupName}_${idx}`;
      const checked = sel.value === opt.value ? 'checked' : '';
      html += `
        <input type="radio" id="${rid}" name="${radioGroupName}" value="${escapeHtml(opt.value)}" ${checked}>
        <label for="${rid}">
          <span>${escapeHtml(opt.textContent)}</span>
          <i class="fa-solid fa-circle-check text-xs opacity-80"></i>
        </label>
      `;
    });
    html += `<div class="glider-container"><div class="glider"></div></div>`;
    box.innerHTML = html;
    sel.insertAdjacentElement('afterend', box);

    box.querySelectorAll('input[type="radio"]').forEach(inp => {
      inp.addEventListener('change', () => {
        if (!inp.checked) return;
        sel.value = inp.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        if (typeof sel.onchange === 'function') sel.onchange();
      });
    });

    const syncFromSelect = () => {
      const targetVal = String(sel.value);
      box.querySelectorAll('input[type="radio"]').forEach(inp => {
        inp.checked = (inp.value === targetVal);
      });
    };

    return { syncFromSelect };
  }

  function initGliderRadioOptions() {
    const planGlider = mountGliderForSelect('planType', 'pg_plan_radio', 'pg-radio-blue');
    const durGlider = mountGliderForSelect('durationMonths', 'pg_dur_radio', '');
    const renewGlider = mountGliderForSelect('renewDurationMonths', 'pg_renew_dur_radio', '');

    const syncAll = () => {
      if (planGlider) planGlider.syncFromSelect();
      if (durGlider) durGlider.syncFromSelect();
      if (renewGlider) renewGlider.syncFromSelect();
    };

    ['openAddModal', 'openEditModal', 'openRenewModal', 'applyCalculatedDatesToNewPlayer'].forEach(fnName => {
      const orig = window[fnName];
      if (typeof orig === 'function') {
        window[fnName] = function () {
          const res = orig.apply(this, arguments);
          setTimeout(syncAll, 0);
          return res;
        };
      }
    });
  }

  // ---------- 9) البطاقة العائمة للخصوصية والحفظ المستقل (Floating SVG Emblem Card) ----------
  const PRIVACY_ACK_KEY = 'power_gym_privacy_card_ack_v1';

  window.openPrivacyCardModal = function () {
    const m = $('pgPrivacyCardModal');
    if (m) m.classList.remove('hidden');
  };

  window.closePrivacyCardModal = function (markAck) {
    const m = $('pgPrivacyCardModal');
    if (m) m.classList.add('hidden');
    if (markAck) {
      try { localStorage.setItem(PRIVACY_ACK_KEY, '1'); } catch (e) {}
    }
  };

  function initPrivacyFloatingCard() {
    if ($('pgPrivacyCardModal')) return;
    const modal = document.createElement('div');
    modal.id = 'pgPrivacyCardModal';
    modal.className = 'fixed inset-0 modal-backdrop z-[55] hidden flex items-center justify-center p-4';
    modal.innerHTML = `
      <div class="[--shadow:rgba(60,64,67,0.3)_0_1px_2px_0,rgba(60,64,67,0.15)_0_2px_6px_2px] w-4/5 h-auto rounded-2xl bg-white text-zinc-800 [box-shadow:var(--shadow)] max-w-[330px] border border-sky-500/30 mt-8">
        <div class="flex flex-col items-center justify-between pt-9 px-6 pb-6 relative">
          <span class="relative mx-auto -mt-16 mb-6 bg-white p-3 rounded-full shadow-lg border border-sky-200">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" height="46" width="65">
              <path stroke="#000" fill="#EAB789" d="M49.157 15.69L44.58.655l-12.422 1.96L21.044.654l-8.499 2.615-6.538 5.23-4.576 9.153v11.114l4.576 8.5 7.846 5.23 10.46 1.96 7.845-2.614 9.153 2.615 11.768-2.615 7.846-7.846 1.96-5.884.655-7.191-7.846-1.308-6.537-3.922z"></path>
              <path fill="#9C6750" d="M32.286 3.749c-6.94 3.65-11.69 11.053-11.69 19.591 0 8.137 4.313 15.242 10.724 19.052a20.513 20.513 0 01-8.723 1.937c-11.598 0-21-9.626-21-21.5 0-11.875 9.402-21.5 21-21.5 3.495 0 6.79.874 9.689 2.42z" clip-rule="evenodd" fill-rule="evenodd"></path>
              <path fill="#634647" d="M64.472 20.305a.954.954 0 00-1.172-.824 4.508 4.508 0 01-3.958-.934.953.953 0 00-1.076-.11c-.46.252-.977.383-1.502.382a3.154 3.154 0 01-2.97-2.11.954.954 0 00-.833-.634 4.54 4.54 0 01-4.205-4.507c.002-.23.022-.46.06-.687a.952.952 0 00-.213-.767 3.497 3.497 0 01-.614-3.5.953.953 0 00-.382-1.138 3.522 3.522 0 01-1.5-3.992.951.951 0 00-.762-1.227A22.611 22.611 0 0032.3 2.16 22.41 22.41 0 0022.657.001a22.654 22.654 0 109.648 43.15 22.644 22.644 0 0032.167-22.847zM22.657 43.4a20.746 20.746 0 110-41.493c2.566-.004 5.11.473 7.501 1.407a22.64 22.64 0 00.003 38.682 20.6 20.6 0 01-7.504 1.404zm19.286 0a20.746 20.746 0 112.131-41.384 5.417 5.417 0 001.918 4.635 5.346 5.346 0 00-.133 1.182A5.441 5.441 0 0046.879 11a5.804 5.804 0 00-.028.568 6.456 6.456 0 005.38 6.345 5.053 5.053 0 006.378 2.472 6.412 6.412 0 004.05 1.12 20.768 20.768 0 01-20.716 21.897z"></path>
              <path fill="#644647" d="M54.962 34.3a17.719 17.719 0 01-2.602 2.378.954.954 0 001.14 1.53 19.637 19.637 0 002.884-2.634.955.955 0 00-1.422-1.274z"></path>
              <path stroke-width="1.8" stroke="#644647" fill="#845556" d="M44.5 32.829c-.512 0-1.574.215-2 .5-.426.284-.342.263-.537.736a2.59 2.59 0 104.98.99c0-.686-.458-1.241-.943-1.726-.485-.486-.814-.5-1.5-.5zm-30.916-2.5c-.296 0-.912.134-1.159.311-.246.177-.197.164-.31.459a1.725 1.725 0 00-.086.932c.058.312.2.6.41.825.21.226.477.38.768.442.291.062.593.03.867-.092s.508-.329.673-.594a1.7 1.7 0 00.253-.896c0-.428-.266-.774-.547-1.076-.281-.302-.471-.31-.869-.311zm17.805-11.375c-.143-.492-.647-1.451-1.04-1.78-.392-.33-.348-.255-.857-.31a2.588 2.588 0 10.441 5.06c.66-.194 1.064-.788 1.395-1.39.33-.601.252-.92.06-1.58zm-22 2c-.143-.492-.647-1.451-1.04-1.78-.391-.33-.347-.255-.856-.31a2.589 2.589 0 10.44 5.06c.66-.194 1.064-.788 1.395-1.39.33-.601.252-.92.06-1.58zM38.112 7.329c-.395 0-1.216.179-1.545.415-.328.236-.263.218-.415.611-.151.393-.19.826-.114 1.243.078.417.268.8.548 1.1.28.301.636.506 1.024.59.388.082.79.04 1.155-.123.366-.163.678-.438.898-.792.22-.354.337-.77.337-1.195 0-.57-.354-1.031-.73-1.434-.374-.403-.628-.415-1.158-.415zm-19.123.703c.023-.296-.062-.92-.219-1.18-.157-.26-.148-.21-.432-.347a1.726 1.726 0 00-.922-.159 1.654 1.654 0 00-.856.344 1.471 1.471 0 00-.501.73c-.085.285-.077.589.023.872.1.282.287.532.538.718a1.7 1.7 0 00.873.323c.427.033.793-.204 1.116-.46.324-.256.347-.445.38-.841z"></path>
              <path fill="#634647" d="M15.027 15.605a.954.954 0 00-1.553 1.108l1.332 1.863a.955.955 0 001.705-.77.955.955 0 00-.153-.34l-1.331-1.861z"></path>
              <path fill="#644647" d="M43.31 23.21a.954.954 0 101.553-1.11l-1.266-1.772a.954.954 0 10-1.552 1.11l1.266 1.772z"></path>
              <path fill="#634647" d="M19.672 35.374a.954.954 0 00-.954.953v2.363a.954.954 0 001.907 0v-2.362a.954.954 0 00-.953-.954z"></path>
              <path fill="#644647" d="M33.129 29.18l-2.803 1.065a.953.953 0 00-.053 1.764.957.957 0 00.73.022l2.803-1.065a.953.953 0 00-.677-1.783v-.003zm24.373-3.628l-2.167.823a.956.956 0 00-.054 1.764.954.954 0 00.73.021l2.169-.823a.954.954 0 10-.678-1.784v-.001z"></path>
            </svg>
          </span>

          <h5 class="text-sm font-black mb-2 text-right ml-auto text-zinc-800">
            خصوصية وأمان بيانات قاعتك تهمّنا 🛡️
          </h5>

          <p class="w-full mb-5 text-xs leading-6 text-right text-zinc-600 font-bold">
            تتم معالجة وحفظ جميع بيانات المشتركين والاشتراكات والصور محلياً داخل جهازك بشكل مستقل وآمن 100% (IndexedDB + LocalStorage).
            <br />
            لمزيد من الخيارات راجع
            <a onclick="closePrivacyCardModal(true); openSettingsModal();" class="text-xs cursor-pointer font-black transition-colors text-[#634647] hover:underline underline-offset-2">
              إعدادات الحماية والنسخ الاحتياطي
            </a>
          </p>

          <div class="flex items-center justify-between w-full pt-1">
            <button type="button" onclick="closePrivacyCardModal(true); openSettingsModal();" class="text-xs text-zinc-600 cursor-pointer font-black transition-colors hover:text-[#634647] hover:underline underline-offset-2">
              خيارات متقدمة
            </button>
            <button type="button" onclick="closePrivacyCardModal(true)" class="font-black cursor-pointer py-2 px-7 w-max break-keep text-xs rounded-lg transition-colors text-[#634647] hover:text-[#ddad81] bg-[#ddad81] hover:bg-[#634647]">
              موافق ومتابعة
            </button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  }

  function init() {
    initAutoLock();
    injectCourseUi();
    injectCameraUi();
    wrapHooks();
    initSaveOnly();
    initPwa();
    initExpiryNotices();
    injectMobileBottomNav();
    initGliderRadioOptions();
    initPrivacyFloatingCard();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
