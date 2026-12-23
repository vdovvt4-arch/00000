/* =========================================================
   store.js v5.0 — متجر القاعة الفرعي الاحترافي (PostgreSQL + Google Sign-In)
   * سلة حجوزات متعددة المنتجات + حجز فوري سريع
   * مفضلة محلية + عرض تفصيلي سريع + مشاركة منتج و QR للمتجر
   * فلاتر وترتيب ذكي + حفظ بيانات الزبون + متوافق مع جميع الشاشات
   ========================================================= */
(function () {
  'use strict';

  const CFG = {
    url: 'https://bpwjdjkqcfxerizrssbs.supabase.co',
    key: 'sb_publishable_GwS8ghvuEC6cCFb4GJ0j5Q_NBpXAgKO'
  };
  const params = new URLSearchParams(location.search);
  const GYM = params.get('g') || 'powergym-main';
  const DEEP_PRODUCT_ID = params.get('p') || '';

  const CART_KEY = `pg_store_cart_v2_${GYM}`;
  const FAV_KEY = `pg_store_favs_v1_${GYM}`;
  const CUST_KEY = 'pg_store_customer_v1';
  const VISITOR_THEME_KEY = 'pg_store_visitor_theme_v1';

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const supabase = window.supabase
    ? window.supabase.createClient(CFG.url, CFG.key, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'pg_supabase_auth_token_v2' }
      })
    : null;

  const ERRORS = {
    invalid_name: 'اكتب اسمك الكامل (حرفان على الأقل)',
    invalid_phone: 'أدخل رقم هاتف صحيح (7 أرقام على الأقل)',
    invalid_qty: 'الكمية المطلوبة غير صالحة',
    product_unavailable: 'أحد المنتجات نفد أو المتجر مغلق حالياً',
    too_many: 'أرسلت حجوزات كثيرة خلال دقائق، انتظر قليلاً ثم أعد المحاولة'
  };

  const STATUS_META = {
    new: { label: 'قيد المراجعة', cls: 'res-status--new' },
    contacted: { label: 'تم التواصل', cls: 'res-status--contacted' },
    delivered: { label: 'تم التسليم ✓', cls: 'res-status--delivered' },
    cancelled: { label: 'ملغي', cls: 'res-status--cancelled' }
  };

  let products = [];
  let info = {};
  let storeUser = null;
  let cart = loadJson(CART_KEY, {}); // { [productId]: qty }
  let favs = new Set(loadJson(FAV_KEY, []));
  let viewMode = 'grid'; // 'grid' | 'list'
  let activeCategory = 'الكل';
  let promoIdx = 0;
  let promoTimer = null;
  let toastTimer = null;

  let prefs = {
    t: '',
    c: '#f59e0b',
    bg: 'dark',
    open: 1,
    so: 1,
    nt: 1,
    hr: '',
    cur: 'د.ع',
    cat: '',
    promoOn: 1,
    promoSpd: 4,
    promos: [
      { badge: 'عرض خاص', title: 'أقوى المكملات والملابس الرياضية متوفرة الآن', sub: 'احجز طلبك أونلاين واستلم من القاعة مباشرة', color: '#f59e0b' },
      { badge: 'تنبيه القاعة', title: 'خصومات حصرية لمشتركي Power Gym', sub: 'تابع العروض اليومية المتجددة داخل المتجر', color: '#0891b2' }
    ]
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  }

  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* ignore */ }
  }

  function showStoreToast(msg) {
    const el = $('storeToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  const money = n => Math.round(Number(n) || 0).toLocaleString('en-US') + ' ' + (prefs.cur || 'د.ع');

  function hexToRgbTuple(hex) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
    return m ? `${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}` : '245, 158, 11';
  }

  function finalPrice(p) {
    const d = Math.min(100, Math.max(0, Number(p.discount_percent) || 0));
    return Math.round((Number(p.price) || 0) * (1 - d / 100));
  }

  function maxAllowedQty(p) {
    const stock = Number(p.stock_qty);
    if (Number.isFinite(stock) && stock > 0) return Math.min(50, stock);
    return 50;
  }

  function parseProductCategory(desc, rowCats) {
    if (Array.isArray(rowCats) && rowCats.length) {
      const m = String(desc || '').match(/^\[([^\]]{1,80})\]\s*\n?([\s\S]*)$/);
      return { cats: rowCats.map(x => String(x).trim()).filter(Boolean), cat: rowCats.join(' · '), text: m ? m[2].trim() : String(desc || '').trim() };
    }
    const m = String(desc || '').match(/^\[([^\]]{1,80})\]\s*\n?([\s\S]*)$/);
    if (!m) return { cats: [], cat: '', text: String(desc || '').trim() };
    const cats = m[1].split(/[,،]/).map(x => x.trim()).filter(Boolean);
    return { cats, cat: cats.join(' · '), text: m[2].trim() };
  }

  function parsePrefs(rawNote) {
    const s = String(rawNote || '').trim();
    if (s.startsWith('{')) {
      try {
        prefs = Object.assign({}, prefs, JSON.parse(s));
        return;
      } catch { /* fallback */ }
    }
    if (s) prefs.t = s;
  }

  function applyTheme(customTheme) {
    const root = document.documentElement;
    if (prefs.c && /^#[0-9a-fA-F]{6}$/.test(prefs.c)) {
      root.style.setProperty('--brand', prefs.c);
      root.style.setProperty('--brand-rgb', hexToRgbTuple(prefs.c));
      // Use white ink on darker brand colors (crimson, black, violet, emerald, cyan)
      const [r, g, b] = hexToRgbTuple(prefs.c).split(',').map(Number);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      root.style.setProperty('--brand-ink', lum > 0.6 ? '#09090b' : '#ffffff');
    }

    const activeBg = customTheme || sessionStorage.getItem(VISITOR_THEME_KEY) || prefs.bg || 'dark';
    document.body.classList.remove('theme-soft', 'theme-dark');
    if (activeBg === 'soft') document.body.classList.add('theme-soft');
    else if (activeBg === 'dark') document.body.classList.add('theme-dark');

    const icon = $('themeCycleBtn')?.querySelector('i');
    if (icon) {
      icon.className = activeBg === 'dark' ? 'fa-solid fa-sun' : (activeBg === 'soft' ? 'fa-solid fa-circle-half-stroke' : 'fa-solid fa-moon');
    }
    const meta = document.getElementById('pgStoreThemeColorMeta') || document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.content = activeBg === 'dark' ? '#07070b' : (activeBg === 'soft' ? '#eef2f6' : '#f8fafc');
    }
  }

  function toIntlIraqiPhone(raw) {
    let d = String(raw || '').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('07') && d.length === 11) d = '964' + d.slice(1);
    else if (d.startsWith('7') && d.length === 10) d = '964' + d;
    return d;
  }

  /* ---------------- Auth Bar & My Reservations ---------------- */
  function renderStoreAuthBar() {
    const bar = $('storeAuthBar');
    if (!bar || !supabase) return;

    if (!storeUser) {
      bar.innerHTML = `
        <button type="button" id="storeGoogleBtn" class="pill-btn">
          <svg width="14" height="14" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"/>
            <path fill="#FF3D00" d="m6.306 14.691 6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"/>
            <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"/>
            <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"/>
          </svg>
          <span>دخول Google</span>
        </button>
      `;
      $('storeGoogleBtn').onclick = async () => {
        const redirectTo = window.location.origin + window.location.pathname + window.location.search;
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo, queryParams: { prompt: 'select_account' } }
        });
        if (error) showStoreToast('تعذر تسجيل الدخول حالياً: ' + error.message);
      };
      return;
    }

    const name = storeUser.user_metadata?.full_name || storeUser.user_metadata?.name || storeUser.email || 'مشترك';
    const avatar = storeUser.user_metadata?.avatar_url || storeUser.user_metadata?.picture || '';
    bar.innerHTML = `
      <span class="user-chip" title="${esc(storeUser.email || '')}">
        ${avatar ? `<img src="${esc(avatar)}" alt="" referrerpolicy="no-referrer">` : '<i class="fa-solid fa-circle-user"></i>'}
        <span>${esc(name)}</span>
      </span>
      <button type="button" id="storeMyOrdersBtn" class="pill-btn"><i class="fa-solid fa-clock-rotate-left"></i><span>حجوزاتي</span></button>
      <button type="button" id="storeLogoutBtn" class="pill-btn pill-btn--icon" title="تسجيل الخروج" aria-label="تسجيل الخروج"><i class="fa-solid fa-right-from-bracket"></i></button>
    `;
    $('storeMyOrdersBtn').onclick = openMyReservationsSheet;
    $('storeLogoutBtn').onclick = async () => {
      await supabase.auth.signOut().catch(() => {});
      storeUser = null;
      renderStoreAuthBar();
      showStoreToast('تم تسجيل الخروج');
    };
  }

  async function openMyReservationsSheet() {
    if (!supabase || !storeUser) return;
    openOverlay(`
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h2><i class="fa-solid fa-clock-rotate-left" style="color:var(--brand)"></i> حجوزاتي في المتجر</h2>
        <button type="button" class="close-x" data-close="1"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <p style="text-align:center;color:var(--muted);padding:26px 0">جارٍ جلب سجل حجوزاتك...</p>
    `);

    const { data, error } = await supabase.rpc('store_my_reservations', { p_gym: GYM });
    if (error) {
      $('sheet').innerHTML = `
        <div class="sheet-handle"></div>
        <div class="sheet-head"><h2>حجوزاتي</h2><button type="button" class="close-x" data-close="1"><i class="fa-solid fa-xmark"></i></button></div>
        <p style="color:#fb7185;font-size:13px;margin-bottom:14px">تعذر جلب الحجوزات: ${esc(error.message)}</p>
        <button class="btn ghost" style="width:100%" data-close="1">إغلاق</button>`;
      return;
    }

    const list = Array.isArray(data) ? data : [];
    const totalDelivered = list.filter(r => r.status === 'delivered').reduce((s, r) => s + (Number(r.total_price) || 0), 0);
    $('sheet').innerHTML = `
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <div>
          <h2>حجوزاتي (${list.length})</h2>
          <p style="font-size:11px;color:var(--muted)" dir="ltr">${esc(storeUser.email || '')}</p>
        </div>
        <button type="button" class="close-x" data-close="1"><i class="fa-solid fa-xmark"></i></button>
      </div>
      ${totalDelivered > 0 ? `<div style="padding:9px 12px;border-radius:12px;background:rgba(16,185,129,.1);border:1px solid rgba(16,185,129,.25);font-size:12px;font-weight:800;color:#10b981;margin-bottom:10px">إجمالي الطلبات المستلمة: ${money(totalDelivered)}</div>` : ''}
      <div>
        ${list.length ? list.map(r => {
          const st = STATUS_META[r.status] || STATUS_META.new;
          return `
            <div class="res-item">
              <div>
                <div style="font-weight:900;font-size:13.5px">${esc(r.product_name)} × ${Number(r.qty) || 1}</div>
                <div style="font-size:11px;color:var(--muted);margin-top:2px">
                  ${Number(r.total_price) > 0 ? `<b style="color:var(--ink)">${money(r.total_price)}</b> · ` : ''}
                  ${esc(new Date(r.created_at).toLocaleDateString('ar-IQ', { dateStyle: 'medium' }))}
                </div>
              </div>
              <span class="res-status ${st.cls}">${esc(st.label)}</span>
            </div>
          `;
        }).join('') : '<div class="empty-box" style="padding:32px 12px"><i class="fa-solid fa-bag-shopping"></i><h3>لا توجد حجوزات بعد</h3><p>أي طلب تحجزه أثناء تسجيل دخولك سيظهر هنا لمتابعة حالته.</p></div>'}
      </div>
      <button class="btn ghost" style="width:100%;margin-top:10px" data-close="1">إغلاق</button>
    `;
  }

  /* ---------------- Cart Engine ---------------- */
  function sanitizeCart() {
    const validIds = new Set(products.filter(p => p.available).map(p => p.id));
    let changed = false;
    Object.keys(cart).forEach(pid => {
      if (!validIds.has(pid) || !(cart[pid] > 0)) {
        delete cart[pid];
        changed = true;
      } else {
        const prod = products.find(x => x.id === pid);
        const cap = prod ? maxAllowedQty(prod) : 50;
        if (cart[pid] > cap) { cart[pid] = cap; changed = true; }
      }
    });
    if (changed) saveJson(CART_KEY, cart);
  }

  function getCartMetrics() {
    let count = 0;
    let total = 0;
    let originalTotal = 0;
    const items = [];
    Object.entries(cart).forEach(([pid, q]) => {
      const p = products.find(x => x.id === pid);
      if (!p || !p.available || q <= 0) return;
      const unit = finalPrice(p);
      const orig = Math.round(Number(p.price) || 0);
      count += q;
      total += unit * q;
      originalTotal += orig * q;
      items.push({ product: p, qty: q, unitPrice: unit, lineTotal: unit * q });
    });
    return { count, total, saving: Math.max(0, originalTotal - total), items };
  }

  function setCartQty(productId, nextQty) {
    const p = products.find(x => x.id === productId);
    if (!p || !p.available) return;
    if (Number(prefs.open) === 0) {
      showStoreToast('المتجر متوقف مؤقتاً عن استقبال الحجوزات');
      return;
    }
    const cap = maxAllowedQty(p);
    if (nextQty <= 0) {
      delete cart[productId];
    } else {
      if (nextQty > cap) showStoreToast(`الحد الأقصى المتوفر حالياً: ${cap}`);
      cart[productId] = Math.min(cap, nextQty);
    }
    saveJson(CART_KEY, cart);
    updateCartUI();
    render();
  }

  function updateCartUI() {
    const m = getCartMetrics();
    const topBadge = $('topCartCount');
    if (topBadge) topBadge.textContent = m.count;

    const dock = $('cartDock');
    if (!dock) return;
    const closed = Number(prefs.open) === 0;
    if (m.count > 0 && !closed) {
      dock.classList.add('show');
      $('dockQtyBadge').textContent = m.count;
      $('dockTotalText').textContent = money(m.total);
      $('dockSavingText').textContent = m.saving > 0
        ? `وفّرت ${money(m.saving)} في هذا الطلب 🔥`
        : `${m.items.length} منتج في السلة · الدفع عند الاستلام`;
    } else {
      dock.classList.remove('show');
    }
  }

  /* ---------------- Promos & Categories ---------------- */
  function renderPromos() {
    const wrap = $('promoBanner');
    if (!wrap) return;
    if (promoTimer) { clearInterval(promoTimer); promoTimer = null; }
    const list = Array.isArray(prefs.promos) ? prefs.promos.filter(x => x && x.title) : [];
    if (Number(prefs.promoOn) === 0 || !list.length) {
      wrap.classList.remove('show');
      wrap.innerHTML = '';
      return;
    }
    if (promoIdx >= list.length) promoIdx = 0;
    wrap.classList.add('show');
    wrap.innerHTML = `
      <div id="promoTrack" class="promo-track" style="transform: translateX(${promoIdx * 100}%)">
        ${list.map(item => {
          const bgCol = /^#[0-9a-fA-F]{6}$/.test(item.color || '') ? item.color : '#f59e0b';
          return `
            <div class="promo-slide" style="background: linear-gradient(135deg, ${bgCol}2e 0%, #09090b 85%);">
              <div>
                ${item.badge ? `<span class="promo-badge" style="background:${bgCol}">${esc(item.badge)}</span>` : ''}
                <div class="promo-title">${esc(item.title)}</div>
                ${item.sub ? `<div class="promo-sub">${esc(item.sub)}</div>` : ''}
              </div>
              <div style="font-size:28px;opacity:.92"><i class="fa-solid fa-fire-flame-curved" style="color:${bgCol}"></i></div>
            </div>`;
        }).join('')}
      </div>
      ${list.length > 1 ? `
        <div class="promo-controls">
          <div class="promo-dots">
            ${list.map((_, idx) => `<button type="button" class="promo-dot ${idx === promoIdx ? 'active' : ''}" data-pidx="${idx}" aria-label="عرض ${idx + 1}"></button>`).join('')}
          </div>
          <div class="promo-nav">
            <button type="button" id="promoPrevBtn" aria-label="السابق">‹</button>
            <button type="button" id="promoNextBtn" aria-label="التالي">›</button>
          </div>
        </div>` : ''}`;

    const goTo = idx => {
      promoIdx = (idx + list.length) % list.length;
      const track = $('promoTrack');
      if (track) track.style.transform = `translateX(${promoIdx * 100}%)`;
      wrap.querySelectorAll('.promo-dot').forEach((d, i) => d.classList.toggle('active', i === promoIdx));
    };

    wrap.querySelectorAll('.promo-dot').forEach(btn => btn.addEventListener('click', () => goTo(Number(btn.dataset.pidx) || 0)));
    $('promoPrevBtn')?.addEventListener('click', () => goTo(promoIdx - 1));
    $('promoNextBtn')?.addEventListener('click', () => goTo(promoIdx + 1));

    if (list.length > 1) {
      const ms = Math.max(2, Math.min(12, Number(prefs.promoSpd) || 4)) * 1000;
      promoTimer = setInterval(() => goTo(promoIdx + 1), ms);
    }
  }

  function renderCategories() {
    const bar = $('catsBar');
    if (!bar) return;
    const visibleBase = products.filter(p => prefs.so || p.available);
    const fromPrefs = String(prefs.cat || '').split(/[,،]/).map(x => x.trim()).filter(Boolean);
    const fromInfo = Array.isArray(info.categories) ? info.categories : [];
    const fromProds = visibleBase.flatMap(p => parseProductCategory(p.description, p.categories).cats).filter(Boolean);
    const cats = Array.from(new Set([...fromPrefs, ...fromInfo, ...fromProds]));

    const discountCount = visibleBase.filter(p => (Number(p.discount_percent) || 0) > 0).length;
    const favCount = visibleBase.filter(p => favs.has(p.id)).length;

    const pills = [
      { key: 'الكل', label: 'الكل', count: visibleBase.length, icon: 'fa-border-all' }
    ];
    if (discountCount > 0) pills.push({ key: '__deals__', label: 'عروض وخصومات', count: discountCount, icon: 'fa-bolt' });
    if (favCount > 0 || activeCategory === '__favs__') pills.push({ key: '__favs__', label: 'المفضلة', count: favCount, icon: 'fa-heart' });

    cats.forEach(c => {
      const cnt = visibleBase.filter(p => parseProductCategory(p.description, p.categories).cats.includes(c)).length;
      pills.push({ key: c, label: c, count: cnt, icon: '' });
    });

    bar.innerHTML = pills.map(item => `
      <button type="button" class="cat-pill ${activeCategory === item.key ? 'active' : ''}" data-cat="${esc(item.key)}">
        ${item.icon ? `<i class="fa-solid ${item.icon}"></i>` : ''}
        <span>${esc(item.label)}</span>
        <small>(${item.count})</small>
      </button>
    `).join('');
  }

  /* ---------------- Main Product Grid ---------------- */
  function render() {
    const q = ($('search')?.value || '').trim().toLowerCase();
    $('searchClear')?.classList.toggle('show', q.length > 0);
    const sortBy = $('sortSelect')?.value || 'featured';

    let list = products.filter(p => {
      if (!prefs.so && !p.available) return false;
      const parsed = parseProductCategory(p.description, p.categories);
      if (activeCategory === '__deals__' && !((Number(p.discount_percent) || 0) > 0)) return false;
      else if (activeCategory === '__favs__' && !favs.has(p.id)) return false;
      else if (!['الكل', '__deals__', '__favs__'].includes(activeCategory) && !parsed.cats.includes(activeCategory)) return false;

      return !q ||
        (p.name || '').toLowerCase().includes(q) ||
        parsed.text.toLowerCase().includes(q) ||
        parsed.cat.toLowerCase().includes(q);
    });

    list = list.slice().sort((a, b) => {
      // Available products first unless sorting by newest
      if (a.available !== b.available) return a.available ? -1 : 1;
      if (sortBy === 'price_asc') return finalPrice(a) - finalPrice(b);
      if (sortBy === 'price_desc') return finalPrice(b) - finalPrice(a);
      if (sortBy === 'discount_desc') return (Number(b.discount_percent) || 0) - (Number(a.discount_percent) || 0);
      if (sortBy === 'newest') return String(b.created_at || '').localeCompare(String(a.created_at || ''));
      return (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
    });

    const countEl = $('resultsCountText');
    if (countEl) {
      countEl.textContent = list.length
        ? `عرض ${list.length} من أصل ${products.length} منتج`
        : 'لا توجد منتجات مطابقة للفلتر الحالي';
    }

    const grid = $('grid');
    const empty = $('empty');
    grid.classList.toggle('view-list', viewMode === 'list');

    if (!list.length) {
      grid.innerHTML = '';
      empty.style.display = 'block';
      empty.innerHTML = products.length
        ? `<i class="fa-solid fa-filter-circle-xmark"></i>
           <h3>لم نعثر على نتائج مطابقة</h3>
           <p>جرّب البحث بكلمة أخرى أو العودة إلى جميع الأقسام.</p>
           <button type="button" class="btn" id="resetStoreFiltersBtn"><i class="fa-solid fa-rotate-right"></i> عرض كل المنتجات</button>`
        : `<i class="fa-solid fa-dumbbell"></i>
           <h3>المتجر قيد تجهيز المنتجات</h3>
           <p>تابعنا قريباً — ستتوفر أقوى المكملات والمستلزمات الرياضية هنا.</p>`;
      $('resetStoreFiltersBtn')?.addEventListener('click', () => {
        $('search').value = '';
        activeCategory = 'الكل';
        renderCategories();
        render();
      });
      return;
    }

    empty.style.display = 'none';
    const closed = Number(prefs.open) === 0;

    grid.innerHTML = list.map(p => {
      const d = Number(p.discount_percent) || 0;
      const sold = !p.available;
      const parsed = parseProductCategory(p.description, p.categories);
      const inCartQty = cart[p.id] || 0;
      const isFav = favs.has(p.id);
      const stock = Number(p.stock_qty);
      const lowStock = !sold && Number.isFinite(stock) && stock > 0 && stock <= 5;

      return `
        <article class="card">
          <div class="thumb" data-quick="${esc(p.id)}">
            ${p.image
              ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">`
              : '<i class="fa-solid fa-jar" style="opacity:.45"></i>'}
            ${d > 0 && !sold ? `<span class="badge-sale">خصم ${Math.round(d)}%</span>` : ''}
            <button type="button" class="fav-btn ${isFav ? 'is-fav' : ''}" data-fav="${esc(p.id)}" aria-label="إضافة للمفضلة">
              <i class="fa-${isFav ? 'solid' : 'regular'} fa-heart"></i>
            </button>
            ${parsed.cat ? `<span class="cat-tag">${esc(parsed.cat)}</span>` : ''}
            ${lowStock ? `<span class="stock-low">باقي ${stock} فقط</span>` : ''}
            ${sold ? '<div class="soldout">نفدت الكمية</div>' : ''}
          </div>
          <div class="info">
            <h3 class="name" data-quick="${esc(p.id)}">${esc(p.name)}</h3>
            ${parsed.text ? `<p class="desc">${esc(parsed.text)}</p>` : ''}
            <div class="price-row">
              <span class="now">${money(finalPrice(p))}</span>
              ${d > 0 ? `<span class="old">${money(p.price)}</span>` : ''}
            </div>
            <div class="card-actions">
              ${sold || closed ? `
                <button type="button" class="btn" style="width:100%" disabled>${closed ? 'الحجز متوقف' : 'غير متوفر'}</button>
              ` : inCartQty > 0 ? `
                <div class="qty-stepper">
                  <button type="button" data-step="-1" data-pid="${esc(p.id)}" aria-label="إنقاص الكمية">−</button>
                  <span>${inCartQty} في السلة</span>
                  <button type="button" data-step="1" data-pid="${esc(p.id)}" aria-label="زيادة الكمية">+</button>
                </div>
              ` : `
                <button type="button" class="btn" style="flex:1" data-add="${esc(p.id)}">
                  <i class="fa-solid fa-cart-plus"></i><span>أضف للسلة</span>
                </button>
                <button type="button" class="btn ghost" style="padding:9px 10px" data-express="${esc(p.id)}" title="حجز فوري سريع" aria-label="حجز فوري">
                  <i class="fa-solid fa-bolt"></i>
                </button>
              `}
            </div>
          </div>
        </article>`;
    }).join('');
  }

  /* ---------------- Modals: Overlay Helper, Quick View, Cart & Checkout, QR ---------------- */
  function openOverlay(html) {
    $('sheet').innerHTML = html;
    $('overlay').classList.add('show');
    document.body.style.overflow = 'hidden';
  }

  function closeSheet() {
    $('overlay').classList.remove('show');
    document.body.style.overflow = '';
  }

  function openQuickView(p) {
    const d = Number(p.discount_percent) || 0;
    const sold = !p.available;
    const closed = Number(prefs.open) === 0;
    const parsed = parseProductCategory(p.description, p.categories);
    const inCartQty = cart[p.id] || 0;
    const saving = Math.max(0, Math.round(Number(p.price) || 0) - finalPrice(p));
    const stock = Number(p.stock_qty);

    openOverlay(`
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h2>تفاصيل المنتج</h2>
        <div style="display:flex;gap:6px">
          <button type="button" class="close-x" id="qvShareBtn" title="مشاركة المنتج"><i class="fa-solid fa-share-nodes"></i></button>
          <button type="button" class="close-x" data-close="1"><i class="fa-solid fa-xmark"></i></button>
        </div>
      </div>

      <div style="position:relative;border-radius:18px;overflow:hidden;aspect-ratio:16/11;background:var(--input-bg);margin-bottom:14px;display:flex;align-items:center;justify-content:center">
        ${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" style="width:100%;height:100%;object-fit:contain">` : '<i class="fa-solid fa-jar" style="font-size:54px;color:var(--muted)"></i>'}
        ${d > 0 && !sold ? `<span class="badge-sale">خصم ${Math.round(d)}%</span>` : ''}
      </div>

      ${parsed.cats.length ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">${parsed.cats.map(c => `<span style="font-size:11px;font-weight:800;padding:3px 10px;border-radius:999px;background:rgba(var(--brand-rgb),.15);color:var(--brand)">${esc(c)}</span>`).join('')}</div>` : ''}

      <h3 style="font-size:19px;font-weight:900;line-height:1.4">${esc(p.name)}</h3>

      <div style="display:flex;align-items:baseline;gap:10px;margin:8px 0 12px;flex-wrap:wrap">
        <span style="font-size:22px;font-weight:900;color:var(--brand)">${money(finalPrice(p))}</span>
        ${d > 0 ? `<span class="old" style="font-size:14px">${money(p.price)}</span><span style="font-size:11px;font-weight:900;color:#10b981">توفير ${money(saving)}</span>` : ''}
        ${!sold && Number.isFinite(stock) && stock > 0 ? `<span style="margin-right:auto;font-size:11px;font-weight:800;color:var(--muted)">المتوفر: ${stock}</span>` : ''}
      </div>

      ${parsed.text ? `<div style="padding:12px;border-radius:14px;background:var(--input-bg);border:1px solid var(--line);font-size:13px;line-height:1.8;white-space:pre-line;margin-bottom:14px">${esc(parsed.text)}</div>` : ''}

      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn" style="flex:1;padding:12px" id="qvAddCart" ${(sold || closed) ? 'disabled' : ''}>
          <i class="fa-solid fa-cart-plus"></i>
          <span>${inCartQty > 0 ? `إضافة قطعة أخرى (${inCartQty} بالسلة)` : 'إضافة إلى السلة'}</span>
        </button>
        <button type="button" class="btn ghost" style="flex:1;padding:12px" id="qvExpress" ${(sold || closed) ? 'disabled' : ''}>
          <i class="fa-solid fa-bolt"></i>
          <span>حجز فوري</span>
        </button>
      </div>
    `);

    $('qvShareBtn')?.addEventListener('click', async () => {
      const url = `${location.origin}${location.pathname}?g=${encodeURIComponent(GYM)}&p=${encodeURIComponent(p.id)}`;
      if (navigator.share) {
        try { await navigator.share({ title: p.name, text: `${p.name} — ${money(finalPrice(p))}`, url }); return; } catch { /* fallback */ }
      }
      try { await navigator.clipboard.writeText(url); showStoreToast('تم نسخ رابط المنتج ✓'); } catch { prompt('انسخ رابط المنتج:', url); }
    });

    $('qvAddCart')?.addEventListener('click', () => {
      setCartQty(p.id, (cart[p.id] || 0) + 1);
      showStoreToast(`تمت إضافة "${p.name}" إلى السلة ✓`);
      closeSheet();
    });

    $('qvExpress')?.addEventListener('click', () => {
      openCheckoutSheet([{ product: p, qty: 1, unitPrice: finalPrice(p), lineTotal: finalPrice(p) }], true);
    });
  }

  function openCartSheet() {
    sanitizeCart();
    const m = getCartMetrics();
    if (!m.items.length) {
      openOverlay(`
        <div class="sheet-handle"></div>
        <div class="sheet-head">
          <h2><i class="fa-solid fa-bag-shopping" style="color:var(--brand)"></i> سلة الحجز</h2>
          <button type="button" class="close-x" data-close="1"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="empty-box" style="padding:36px 14px">
          <i class="fa-solid fa-basket-shopping"></i>
          <h3>سلتك فارغة حالياً</h3>
          <p>أضف المنتجات التي ترغب بحجزها من المتجر ثم أكد الطلب بخطوة واحدة.</p>
          <button type="button" class="btn" data-close="1">تصفح المنتجات</button>
        </div>
      `);
      return;
    }

    openCheckoutSheet(m.items, false);
  }

  function openCheckoutSheet(orderItems, isExpressSingle) {
    const savedCust = loadJson(CUST_KEY, { name: '', phone: '' });
    const defaultName = savedCust.name || (storeUser ? (storeUser.user_metadata?.full_name || storeUser.user_metadata?.name || '') : '');
    const defaultPhone = savedCust.phone || '';

    let expressQty = orderItems[0]?.qty || 1;
    const calcTotal = () => isExpressSingle
      ? orderItems[0].unitPrice * expressQty
      : orderItems.reduce((s, x) => s + x.lineTotal, 0);

    const draw = () => {
      const currentItems = isExpressSingle
        ? [{ ...orderItems[0], qty: expressQty, lineTotal: orderItems[0].unitPrice * expressQty }]
        : getCartMetrics().items;

      if (!currentItems.length) {
        openCartSheet();
        return;
      }

      const grandTotal = currentItems.reduce((s, x) => s + x.lineTotal, 0);

      openOverlay(`
        <div class="sheet-handle"></div>
        <div class="sheet-head">
          <div>
            <h2>${isExpressSingle ? 'حجز فوري سريع' : `سلة الحجز (${currentItems.reduce((s, x) => s + x.qty, 0)} قطع)`}</h2>
            <p style="font-size:11.5px;color:var(--muted)">الدفع نقداً عند الاستلام من داخل القاعة</p>
          </div>
          <div style="display:flex;gap:6px">
            ${!isExpressSingle ? `<button type="button" class="close-x" id="clearCartBtn" title="إفراغ السلة"><i class="fa-solid fa-trash-can" style="color:#fb7185"></i></button>` : ''}
            <button type="button" class="close-x" data-close="1"><i class="fa-solid fa-xmark"></i></button>
          </div>
        </div>

        <div style="max-height:220px;overflow-y:auto;margin-bottom:12px">
          ${currentItems.map(it => `
            <div class="cart-item">
              ${it.product.image
                ? `<img src="${esc(it.product.image)}" alt="" class="cart-item-img">`
                : `<div class="cart-item-img"><i class="fa-solid fa-jar" style="color:var(--muted)"></i></div>`}
              <div style="flex:1;min-width:0">
                <div style="font-size:13px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(it.product.name)}</div>
                <div style="font-size:11.5px;color:var(--brand);font-weight:800">${money(it.lineTotal)} <span style="color:var(--muted);font-weight:600">(${money(it.unitPrice)} للقطعة)</span></div>
              </div>
              <div style="display:flex;align-items:center;gap:6px">
                <button type="button" class="close-x" style="width:28px;height:28px" data-cstep="-1" data-cpid="${esc(it.product.id)}">−</button>
                <span style="min-width:20px;text-align:center;font-weight:900;font-size:13px">${it.qty}</span>
                <button type="button" class="close-x" style="width:28px;height:28px" data-cstep="1" data-cpid="${esc(it.product.id)}">+</button>
              </div>
            </div>
          `).join('')}
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-radius:14px;background:rgba(var(--brand-rgb),.12);border:1px solid rgba(var(--brand-rgb),.35);margin-bottom:14px">
          <span style="font-size:12.5px;font-weight:800">الإجمالي المطلوب عند الاستلام</span>
          <strong style="font-size:17px;font-weight:900;color:var(--brand)">${money(grandTotal)}</strong>
        </div>

        <div id="formError" class="error-box"></div>

        <div class="field">
          <label for="cName">الاسم الكامل *</label>
          <input id="cName" maxlength="80" autocomplete="name" value="${esc(defaultName)}" placeholder="مثال: علي حسين">
        </div>
        <div class="field">
          <label for="cPhone">رقم الموبايل (واتساب) *</label>
          <input id="cPhone" type="tel" dir="ltr" maxlength="15" autocomplete="tel" value="${esc(defaultPhone)}" placeholder="07801234567" style="text-align:right">
        </div>
        ${Number(prefs.nt) !== 0 ? `
          <div class="field">
            <label for="cNote">ملاحظة للكابتن (اختياري — مثل النكهة أو المقاس)</label>
            <textarea id="cNote" rows="2" maxlength="280" placeholder="اكتب النكهة أو وقت الاستلام المفضل..."></textarea>
          </div>` : ''}

        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn ghost" id="cCancel" type="button" style="padding:12px 16px">متابعة التسوق</button>
          <button class="btn" id="cSend" type="button" style="flex:1;padding:12px;font-size:14px">
            <i class="fa-solid fa-circle-check"></i>
            <span>تأكيد الحجز (${money(grandTotal)})</span>
          </button>
        </div>
      `);

      $('clearCartBtn')?.addEventListener('click', () => {
        cart = {};
        saveJson(CART_KEY, cart);
        updateCartUI();
        render();
        closeSheet();
        showStoreToast('تم إفراغ السلة');
      });

      $('sheet').querySelectorAll('[data-cstep]').forEach(btn => {
        btn.addEventListener('click', () => {
          const step = Number(btn.dataset.cstep);
          const pid = btn.dataset.cpid;
          if (isExpressSingle) {
            expressQty = Math.min(maxAllowedQty(orderItems[0].product), Math.max(1, expressQty + step));
          } else {
            setCartQty(pid, (cart[pid] || 0) + step);
          }
          draw();
        });
      });

      $('cCancel')?.addEventListener('click', closeSheet);
      $('cSend')?.addEventListener('click', () => submitOrder(currentItems, isExpressSingle));
    };

    draw();
  }

  function showFormError(msg) {
    const el = $('formError');
    if (!el) return;
    el.textContent = msg;
    el.style.display = 'block';
  }

  async function submitOrder(items, isExpressSingle) {
    const name = ($('cName')?.value || '').trim();
    const phone = ($('cPhone')?.value || '').trim();
    const note = ($('cNote')?.value || '').trim();

    if (name.length < 2) return showFormError(ERRORS.invalid_name);
    if (phone.replace(/\D/g, '').length < 7) return showFormError(ERRORS.invalid_phone);

    saveJson(CUST_KEY, { name, phone });

    const btn = $('cSend');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>جارٍ تسجيل الحجز في قاعدة البيانات...</span>';
    }

    try {
      const reservationIds = [];
      for (const it of items) {
        const { data, error } = await supabase.rpc('store_reserve', {
          p_gym: GYM,
          p_product_id: it.product.id,
          p_qty: it.qty,
          p_name: name,
          p_phone: phone,
          p_note: note
        });
        if (error) throw new Error(error.message);
        if (data?.reservation_id) reservationIds.push(data.reservation_id);
      }

      if (!isExpressSingle) {
        cart = {};
        saveJson(CART_KEY, cart);
        updateCartUI();
        render();
      }

      renderOrderSuccess(name, items, reservationIds, note);
    } catch (e) {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-circle-check"></i> <span>تأكيد الحجز</span>';
      }
      showFormError(ERRORS[e.message] || 'تعذر إرسال الحجز، تحقق من الاتصال وأعد المحاولة');
    }
  }

  function renderOrderSuccess(name, items, reservationIds, note) {
    const intl = toIntlIraqiPhone(info.whatsapp);
    const grandTotal = items.reduce((s, x) => s + x.lineTotal, 0);
    const lines = items.map(x => `• ${x.product.name} × ${x.qty} (${money(x.lineTotal)})`).join('\n');
    const msg = [
      `السلام عليكم، أنا *${name}*، قمت بحجز الطلب التالي من *${info.store_name || 'متجر القاعة'}*:`,
      lines,
      `💰 الإجمالي: *${money(grandTotal)}*`,
      note ? `📝 ملاحظة: ${note}` : ''
    ].filter(Boolean).join('\n');

    openOverlay(`
      <div class="sheet-handle"></div>
      <div style="text-align:center;padding:12px 4px 6px">
        <div style="width:64px;height:64px;border-radius:20px;background:rgba(16,185,129,.15);color:#10b981;font-size:30px;display:flex;align-items:center;justify-content:center;margin:0 auto 12px">
          <i class="fa-solid fa-check-double"></i>
        </div>
        <h3 style="font-size:19px;font-weight:900;margin-bottom:6px">تم تسجيل حجزك بنجاح!</h3>
        <p style="font-size:13px;color:var(--muted);line-height:1.7;margin-bottom:14px">
          شكراً لك <b>${esc(name)}</b> — تم حفظ طلبك في قاعدة بيانات القاعة وسيتم تجهيزه للاستلام.
        </p>

        <div style="text-align:right;padding:12px;border-radius:14px;background:var(--input-bg);border:1px solid var(--line);margin-bottom:14px;font-size:12.5px">
          ${items.map(x => `<div style="display:flex;justify-content:space-between;padding:4px 0"><span>${esc(x.product.name)} × ${x.qty}</span><b>${money(x.lineTotal)}</b></div>`).join('')}
          <div style="display:flex;justify-content:space-between;padding-top:8px;margin-top:6px;border-top:1px dashed var(--line);font-size:14px;font-weight:900;color:var(--brand)">
            <span>الإجمالي عند الاستلام</span>
            <span>${money(grandTotal)}</span>
          </div>
          ${reservationIds.length ? `<div style="font-size:10.5px;color:var(--muted);margin-top:6px" dir="ltr">Ref: ${esc(reservationIds[0])}</div>` : ''}
        </div>

        ${intl ? `
          <a class="btn" style="width:100%;padding:12px;text-decoration:none;margin-bottom:8px;background:#10b981;color:#fff" href="https://wa.me/${intl}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">
            <i class="fa-brands fa-whatsapp" style="font-size:17px"></i>
            <span>إرسال تأكيد الطلب عبر واتساب</span>
          </a>` : ''}
        <button class="btn ghost" style="width:100%;padding:11px" data-close="1">العودة للمتجر</button>
      </div>
    `);
  }

  function openShareStoreModal() {
    const cleanUrl = `${location.origin}${location.pathname}?g=${encodeURIComponent(GYM)}`;
    const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(cleanUrl)}`;
    openOverlay(`
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h2><i class="fa-solid fa-qrcode" style="color:var(--brand)"></i> مشاركة رابط المتجر</h2>
        <button type="button" class="close-x" data-close="1"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div style="text-align:center;space-y:12px">
        <div style="width:200px;height:200px;margin:0 auto 12px;padding:12px;background:#fff;border-radius:20px;box-shadow:var(--shadow-sm)">
          <img src="${esc(qrSrc)}" alt="QR" style="width:100%;height:100%;object-fit:contain">
        </div>
        <p style="font-size:12.5px;color:var(--muted);margin-bottom:12px">امسح رمز QR بكاميرا الهاتف لفتح المتجر مباشرةً</p>
        <div style="display:flex;gap:8px">
          <button type="button" class="btn" style="flex:1;padding:11px" id="copyStoreUrlBtn"><i class="fa-solid fa-copy"></i> نسخ الرابط</button>
          <button type="button" class="btn ghost" style="flex:1;padding:11px" id="nativeShareStoreBtn"><i class="fa-solid fa-share-nodes"></i> مشاركة</button>
        </div>
      </div>
    `);

    $('copyStoreUrlBtn')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(cleanUrl); showStoreToast('تم نسخ رابط المتجر ✓'); } catch { prompt('انسخ الرابط:', cleanUrl); }
    });
    $('nativeShareStoreBtn')?.addEventListener('click', async () => {
      if (navigator.share) {
        try { await navigator.share({ title: info.store_name || 'متجر Power Gym', url: cleanUrl }); return; } catch { /* ignore */ }
      }
      try { await navigator.clipboard.writeText(cleanUrl); showStoreToast('تم نسخ رابط المتجر ✓'); } catch { /* ignore */ }
    });
  }

  /* ---------------- Data Load & Event Wiring ---------------- */
  async function fetchStoreData(showToastOnDone = false) {
    if (!supabase) return;
    try {
      const { data } = await supabase.rpc('store_get_info', { p_gym: GYM });
      info = data || {};
    } catch { info = {}; }

    parsePrefs(info.note);
    applyTheme();

    if (info.store_name) {
      $('storeTitle').textContent = info.store_name;
      $('heroStoreHeading').textContent = `${info.store_name} — مكملات ومعدات أصلية 💪`;
      document.title = info.store_name;
    }

    if (prefs.t) $('storeNote').textContent = prefs.t;
    if (prefs.hr) $('storeHoursText').textContent = `· 🕒 ${prefs.hr}`;

    const closed = Number(prefs.open) === 0;
    const statusPill = $('storeStatusPill');
    if (statusPill) {
      statusPill.textContent = closed ? '● مغلق مؤقتاً' : '● متاح للحجز';
      statusPill.classList.toggle('closed', closed);
    }
    if ($('closedBanner')) $('closedBanner').style.display = closed ? 'block' : 'none';

    const waIntl = toIntlIraqiPhone(info.whatsapp);
    const waFloat = $('waFloatBtn');
    if (waFloat) {
      if (waIntl) {
        waFloat.href = `https://wa.me/${waIntl}?text=${encodeURIComponent(`السلام عليكم، استفسار من ${info.store_name || 'متجر القاعة'}`)}`;
        waFloat.classList.add('show');
      } else {
        waFloat.classList.remove('show');
      }
    }

    try {
      const { data, error } = await supabase
        .from('store_products')
        .select('*')
        .eq('gym_id', GYM)
        .order('sort_order', { ascending: true })
        .order('updated_at', { ascending: false });
      if (error) throw error;
      products = data || [];
    } catch {
      products = [];
      $('grid').innerHTML = '';
      const empty = $('empty');
      empty.style.display = 'block';
      empty.innerHTML = `<i class="fa-solid fa-wifi"></i><h3>تعذر الاتصال بقاعدة البيانات</h3><p>تحقق من اتصال الإنترنت ثم أعد المحاولة.</p>`;
      return;
    }

    sanitizeCart();
    renderPromos();
    renderCategories();
    render();
    updateCartUI();

    if (showToastOnDone) showStoreToast('تم تحديث قائمة المنتجات ✓');
  }

  async function boot() {
    if (supabase) {
      const { data: sessionRes } = await supabase.auth.getSession();
      storeUser = sessionRes?.session?.user || null;
      renderStoreAuthBar();
      supabase.auth.onAuthStateChange((_ev, session) => {
        storeUser = session?.user || null;
        renderStoreAuthBar();
      });
    }

    await fetchStoreData(false);

    if (DEEP_PRODUCT_ID) {
      const target = products.find(p => p.id === DEEP_PRODUCT_ID);
      if (target) openQuickView(target);
    }
  }

  // Event Listeners
  $('search')?.addEventListener('input', render);
  $('searchClear')?.addEventListener('click', () => {
    $('search').value = '';
    render();
    $('search').focus();
  });
  $('sortSelect')?.addEventListener('change', render);

  $('viewGridBtn')?.addEventListener('click', () => {
    viewMode = 'grid';
    $('viewGridBtn').classList.add('active');
    $('viewListBtn').classList.remove('active');
    render();
  });
  $('viewListBtn')?.addEventListener('click', () => {
    viewMode = 'list';
    $('viewListBtn').classList.add('active');
    $('viewGridBtn').classList.remove('active');
    render();
  });

  $('themeCycleBtn')?.addEventListener('click', () => {
    const order = ['dark', 'soft', 'light'];
    const cur = sessionStorage.getItem(VISITOR_THEME_KEY) || prefs.bg || 'dark';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    sessionStorage.setItem(VISITOR_THEME_KEY, next);
    applyTheme(next);
    const names = { dark: 'المظهر الداكن', soft: 'المظهر الهادئ', light: 'المظهر الفاتح' };
    showStoreToast(`تم التبديل إلى ${names[next]}`);
  });

  $('shareStoreBtn')?.addEventListener('click', openShareStoreModal);
  $('openCartTopBtn')?.addEventListener('click', openCartSheet);
  $('dockCheckoutBtn')?.addEventListener('click', openCartSheet);
  $('refreshStoreBtn')?.addEventListener('click', () => fetchStoreData(true));

  $('catsBar')?.addEventListener('click', e => {
    const b = e.target.closest('button[data-cat]');
    if (!b) return;
    activeCategory = b.dataset.cat;
    renderCategories();
    render();
  });

  $('grid')?.addEventListener('click', e => {
    const favBtn = e.target.closest('[data-fav]');
    if (favBtn) {
      e.stopPropagation();
      const pid = favBtn.dataset.fav;
      if (favs.has(pid)) {
        favs.delete(pid);
        showStoreToast('أُزيل من المفضلة');
      } else {
        favs.add(pid);
        showStoreToast('أُضيف إلى المفضلة ❤️');
      }
      saveJson(FAV_KEY, Array.from(favs));
      renderCategories();
      render();
      return;
    }

    const addBtn = e.target.closest('[data-add]');
    if (addBtn) {
      const p = products.find(x => x.id === addBtn.dataset.add);
      if (p && p.available) {
        setCartQty(p.id, (cart[p.id] || 0) + 1);
        showStoreToast(`تمت إضافة "${p.name}" إلى السلة 🛍️`);
      }
      return;
    }

    const stepBtn = e.target.closest('[data-step]');
    if (stepBtn) {
      const pid = stepBtn.dataset.pid;
      const step = Number(stepBtn.dataset.step);
      setCartQty(pid, (cart[pid] || 0) + step);
      return;
    }

    const expBtn = e.target.closest('[data-express]');
    if (expBtn) {
      const p = products.find(x => x.id === expBtn.dataset.express);
      if (p && p.available) {
        openCheckoutSheet([{ product: p, qty: 1, unitPrice: finalPrice(p), lineTotal: finalPrice(p) }], true);
      }
      return;
    }

    const quickEl = e.target.closest('[data-quick]');
    if (quickEl) {
      const p = products.find(x => x.id === quickEl.dataset.quick);
      if (p) openQuickView(p);
    }
  });

  $('overlay')?.addEventListener('click', e => {
    if (e.target === $('overlay') || e.target.closest('[data-close]')) closeSheet();
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('overlay')?.classList.contains('show')) closeSheet();
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) fetchStoreData(false);
  });

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && navigator.onLine) reg.update().catch(() => {});
      });
    }).catch(() => {});
  }

  boot();
})();
