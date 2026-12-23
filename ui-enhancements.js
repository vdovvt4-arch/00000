'use strict';

(() => {
  const searchInput = document.getElementById('searchInput');
  const networkStatus = document.getElementById('networkStatus');
  const hero = document.querySelector('.pg-hero');
  const heroImage = document.getElementById('heroSlideshowImage');
  const heroSlideStatus = document.getElementById('heroSlideStatus');

  const BOOT_TIME = Date.now();
  const BOOT_GRACE_MS = 2800;
  const OFFLINE_CONFIRM_MS = 1400;

  let offlineConfirmTimer = null;
  let recoveryHideTimer = null;
  let wasConfirmedOffline = false;
  let cloudConfirmedOnline = false;

  const heroSlides = [];
  let heroSlideIndex = 0;

  function isSplashStillVisible() {
    const splash = document.getElementById('smartSplashScreen');
    return Boolean(splash && !splash.classList.contains('hidden') && splash.style.display !== 'none' && splash.style.opacity !== '0');
  }

  function renderOfflineBanner() {
    if (!networkStatus) return;
    if (recoveryHideTimer) {
      clearTimeout(recoveryHideTimer);
      recoveryHideTimer = null;
    }
    networkStatus.classList.remove('is-recovered', 'hidden');
    networkStatus.innerHTML = '<i class="fa-solid fa-wifi-slash text-amber-400"></i><span>وضع عدم الاتصال — الحفظ محلي تلقائي</span>';
    wasConfirmedOffline = true;
  }

  function hideOfflineBanner(showRecoveredPulse = false) {
    if (offlineConfirmTimer) {
      clearTimeout(offlineConfirmTimer);
      offlineConfirmTimer = null;
    }
    if (!networkStatus) return;

    if (showRecoveredPulse && wasConfirmedOffline) {
      wasConfirmedOffline = false;
      networkStatus.classList.add('is-recovered');
      networkStatus.classList.remove('hidden');
      networkStatus.innerHTML = '<i class="fa-solid fa-cloud-check text-emerald-400"></i><span>عاد الاتصال — جارٍ مزامنة البيانات تلقائياً</span>';
      if (recoveryHideTimer) clearTimeout(recoveryHideTimer);
      recoveryHideTimer = setTimeout(() => {
        networkStatus.classList.add('hidden');
        networkStatus.classList.remove('is-recovered');
      }, 2400);
      return;
    }

    wasConfirmedOffline = false;
    networkStatus.classList.add('hidden');
    networkStatus.classList.remove('is-recovered');
  }

  function scheduleOfflineCheck(delayMs) {
    if (offlineConfirmTimer) clearTimeout(offlineConfirmTimer);
    offlineConfirmTimer = setTimeout(() => {
      offlineConfirmTimer = null;
      if (navigator.onLine || cloudConfirmedOnline) {
        hideOfflineBanner(false);
        return;
      }
      if (isSplashStillVisible() && Date.now() - BOOT_TIME < BOOT_GRACE_MS + 1500) {
        scheduleOfflineCheck(900);
        return;
      }
      renderOfflineBanner();
    }, delayMs);
  }

  function evaluateNetworkStatus(isInitialBoot = false) {
    if (navigator.onLine) {
      hideOfflineBanner(!isInitialBoot);
      return;
    }
    cloudConfirmedOnline = false;
    const elapsed = Date.now() - BOOT_TIME;
    const waitMs = isInitialBoot
      ? Math.max(OFFLINE_CONFIRM_MS, BOOT_GRACE_MS - elapsed)
      : OFFLINE_CONFIRM_MS;
    scheduleOfflineCheck(waitMs);
  }

  function labelIconOnlyButtons(root = document) {
    const buttons = root.matches && root.matches('button, a')
      ? [root, ...root.querySelectorAll('button, a')]
      : [...root.querySelectorAll('button, a')];
    buttons.forEach(element => {
      if ((element.textContent || '').trim() || element.getAttribute('aria-label') || element.title) return;

      const icon = element.querySelector('i');
      if (!icon) return;
      const iconNames = {
        'fa-xmark': 'إغلاق النافذة',
        'fa-eye': 'إظهار أو إخفاء توكن البوت',
        'fa-pen-to-square': 'تعديل البيانات',
        'fa-trash-can': 'حذف',
        'fa-whatsapp': 'فتح واتساب',
        'fa-calendar-check': 'تسجيل الحضور',
        'fa-id-card': 'عرض بطاقة العضوية',
        'fa-notes-medical': 'فتح ملف الكورس',
        'fa-bell': 'إرسال تذكير',
        'fa-arrows-rotate': 'تجديد الاشتراك',
        'fa-telegram': 'إرسال رسالة عبر تليكرام'
      };
      const iconName = [...icon.classList].find(name => iconNames[name]);
      if (!iconName) return;

      let label = iconNames[iconName];
      if (iconName === 'fa-xmark') {
        const modal = element.closest('.modal-backdrop');
        const heading = modal && modal.querySelector('h2, h3');
        if (heading && heading.textContent.trim()) label = `إغلاق ${heading.textContent.trim()}`;
      }

      element.setAttribute('aria-label', label);
      element.title = label;
    });
  }

  function makeClickTargetsKeyboardAccessible(root = document) {
    const targets = root.matches && root.matches('[onclick]')
      ? [root, ...root.querySelectorAll('[onclick]')]
      : [...root.querySelectorAll('[onclick]')];
    targets.forEach(element => {
      if (['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL'].includes(element.tagName) ||
          element.id === 'mobileMenuBackdrop' ||
          element.classList.contains('modal-backdrop') ||
          element.querySelector('button, a, input, select, textarea')) return;

      if (!element.hasAttribute('role')) element.setAttribute('role', 'button');
      if (!element.hasAttribute('tabindex')) element.tabIndex = 0;
      if (element.dataset.keyboardAction) return;

      element.dataset.keyboardAction = 'true';
      element.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        element.click();
      });
    });
  }

  function enhanceActions(root = document) {
    labelIconOnlyButtons(root);
    makeClickTargetsKeyboardAccessible(root);
  }

  // Always start hidden on boot; only show after confirming real offline state post-boot/sync
  if (networkStatus) networkStatus.classList.add('hidden');

  window.addEventListener('online', () => {
    evaluateNetworkStatus(false);
  });
  window.addEventListener('offline', () => {
    cloudConfirmedOnline = false;
    evaluateNetworkStatus(false);
  });
  window.addEventListener('pg-cloud-sync-ok', () => {
    cloudConfirmedOnline = true;
    hideOfflineBanner(true);
  });

  evaluateNetworkStatus(true);
  enhanceActions();

  // Batch DOM accessibility enhancements in requestAnimationFrame to keep card scrolling 60fps
  const pendingNodes = new Set();
  let enhanceRafId = 0;
  new MutationObserver(records => {
    for (let i = 0; i < records.length; i++) {
      const added = records[i].addedNodes;
      for (let j = 0; j < added.length; j++) {
        const node = added[j];
        if (node instanceof Element) pendingNodes.add(node);
      }
    }
    if (pendingNodes.size && !enhanceRafId) {
      enhanceRafId = window.requestAnimationFrame(() => {
        enhanceRafId = 0;
        pendingNodes.forEach(node => {
          if (node.isConnected) enhanceActions(node);
        });
        pendingNodes.clear();
      });
    }
  }).observe(document.body, { childList: true, subtree: true });

  function showHeroSlide(index) {
    if (!heroImage || heroSlides.length < 1) return;
    heroSlideIndex = (index + heroSlides.length) % heroSlides.length;
    heroImage.classList.remove('is-visible');
    heroImage.src = heroSlides[heroSlideIndex];
    if (heroSlideStatus) heroSlideStatus.textContent = `صورة ${heroSlideIndex + 1} من ${heroSlides.length}`;
  }

  if (heroImage) {
    heroImage.addEventListener('load', () => heroImage.classList.add('is-visible'));
    heroImage.addEventListener('error', () => heroImage.classList.remove('is-visible'));
    if (heroImage.complete && heroImage.naturalWidth) heroImage.classList.add('is-visible');
  }

  if (hero && heroSlides.length > 1 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    window.setInterval(() => {
      if (!document.hidden) showHeroSlide(heroSlideIndex + 1);
    }, 8000);
  }

  document.addEventListener('keydown', event => {
    const isSearchShortcut = event.key === '/' && !event.altKey && !event.ctrlKey && !event.metaKey;
    const target = event.target;
    const isEditing = target instanceof Element &&
      target.closest('input, textarea, select, [contenteditable="true"]');

    if (isSearchShortcut && !isEditing && searchInput) {
      event.preventDefault();
      searchInput.focus();
    }
  });
})();
