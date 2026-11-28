/* =========================================================
   store-admin.js — استوديو إدارة متجر القاعة الفرعي v5.0 (PostgreSQL + Auth RLS)
   * واجهة متجاوبة بالكامل للهاتف والتابلت والحاسوب
   * بحث وفلاتر منتجات وحجوزات + تعديل سريع للمخزون +/-
   * بطاقة QR جاهزة للطباعة والمشاركة + استيراد جماعي من المخزن
   ========================================================= */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t) => { if (typeof showToast === 'function') showToast(m, t || 'info'); };

  const ERR = {
    unauthorized_gym_access: 'ليس لديك صلاحية لإدارة هذا المتجر؛ سجّل الدخول بحساب القاعة أولاً',
    invalid_product: 'بيانات المنتج غير صالحة'
  };
  const STATUS = {
    new: ['جديد', 'bg-amber-500/20 text-amber-300 border border-amber-500/30'],
    contacted: ['تم التواصل', 'bg-sky-500/20 text-sky-300 border border-sky-500/30'],
    delivered: ['تم التسليم ✓', 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'],
    cancelled: ['ملغي', 'bg-zinc-700/40 text-zinc-300 border border-zinc-600/30']
  };
  const COLORS = [
    ['#f59e0b', 'ذهبي'],
    ['#0891b2', 'سماوي'],
    ['#059669', 'أخضر'],
    ['#dc2626', 'أحمر'],
    ['#0f172a', 'أسود'],
    ['#7c3aed', 'بنفسجي']
  ];
  const PRESET_CATS = ['بروتينات', 'كرياتين وطاقة', 'مشروبات', 'ملابس وإكسسوارات', 'فيتامينات', 'عروض خاصة'];

  let state = {
    view: 'products',
    prodSearch: '',
    prodStockFilter: 'all', // all | avail | low | out
    resFilter: 'all',
    resSearch: '',
    products: [],
    reservations: [],
    info: {},
    editing: null,
    image: '',
    selectedCats: []
  };

  function getClient() {
    return window.pgSupabase || (window.pgAuth && window.pgAuth.getClient()) || null;
  }

  function getGymId() {
    return (window.pgAuth && window.pgAuth.getGymId()) || 'powergym-main';
  }

  function getPrefs() {
    const def = {
      t: '', c: '#f59e0b', bg: 'dark', open: 1, so: 1, nt: 1, hr: '', cur: 'د.ع', cat: '',
      promoOn: 1, promoSpd: 4,
      promos: [
        { badge: 'عرض خاص', title: 'أقوى المكملات والملابس الرياضية متوفرة الآن', sub: 'احجز طلبك أونلاين واستلم من القاعة مباشرة', color: '#f59e0b' },
        { badge: 'تنبيه القاعة', title: 'خصومات حصرية لمشتركي Power Gym', sub: 'تابع العروض اليومية المتجددة داخل المتجر', color: '#0891b2' }
      ]
    };
    const s = String((state.info && state.info.note) || '').trim();
    if (s.startsWith('{')) {
      try { return Object.assign(def, JSON.parse(s)); } catch { /* ignore */ }
    }
    def.t = s;
    return def;
  }

  const money = n => Math.round(Number(n) || 0).toLocaleString('en-US') + ' ' + (getPrefs().cur || 'د.ع');

  function parseCategories(desc, rowCats) {
    if (Array.isArray(rowCats) && rowCats.length) {
      const m = String(desc || '').match(/^\[([^\]]{1,80})\]\s*\n?([\s\S]*)$/);
      return { cats: rowCats.map(x => String(x).trim()).filter(Boolean), cat: rowCats.join('، '), text: m ? m[2].trim() : String(desc || '').trim() };
    }
    const m = String(desc || '').match(/^\[([^\]]{1,80})\]\s*\n?([\s\S]*)$/);
    if (!m) return { cats: [], cat: '', text: String(desc || '').trim() };
    const cats = m[1].split(/[,،]/).map(x => x.trim()).filter(Boolean);
    return { cats, cat: cats.join('، '), text: m[2].trim() };
  }

  function getAllSectionList() {
    const fromPrefs = String(getPrefs().cat || '').split(/[,،]/).map(x => x.trim()).filter(Boolean);
    const fromInfo = Array.isArray(state.info?.categories) ? state.info.categories : [];
    const fromProds = state.products.flatMap(p => parseCategories(p.description, p.categories).cats);
    return Array.from(new Set([...fromPrefs, ...fromInfo, ...fromProds]));
  }

  async function rpc(name, args) {
    const client = getClient();
    if (!client) throw new Error('no_config');
    const { data, error } = await client.rpc(name, args);
    if (error) throw new Error(error.message || 'rpc_error');
    return data;
  }

  async function loadProducts() {
    const client = getClient();
    if (!client) throw new Error('no_config');
    const { data, error } = await client
      .from('store_products')
      .select('*')
      .eq('gym_id', getGymId())
      .order('sort_order', { ascending: true })
      .order('updated_at', { ascending: false });
    if (error) throw new Error(error.message);
    return data || [];
  }

  const errText = e => ERR[e.message] || (e.message === 'no_config' ? 'يرجى تسجيل الدخول أولاً' : 'حدث خطأ: ' + e.message);

  function storeUrl() {
    const base = location.origin + location.pathname.replace(/[^/]*$/, '');
    return `${base}store.html?g=${encodeURIComponent(getGymId())}`;
  }

  const finalPrice = p => Math.round((Number(p.price) || 0) * (1 - Math.min(100, Math.max(0, Number(p.discount_percent) || 0)) / 100));

  function shell(inner) {
    let m = $('pgStoreModal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'pgStoreModal';
      m.className = 'fixed inset-0 z-[90] modal-backdrop flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto';
      m.addEventListener('click', e => { if (e.target === m) m.remove(); });
      document.body.appendChild(m);
    }
    m.innerHTML = `
      <section class="card-bg w-full max-w-4xl max-h-[93dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 sm:p-6 space-y-4 border border-amber-500/25">
        <header class="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
          <div>
            <h2 class="text-base sm:text-lg font-black text-white flex items-center gap-2">
              <i class="fa-solid fa-store text-amber-400"></i>
              <span>استوديو متجر القاعة الفرعي</span>
            </h2>
            <p class="text-[11px] text-zinc-400">مربوط لحظياً بجداول PostgreSQL والمخزن والمبيعات والسجل المالي</p>
          </div>
          <div class="flex items-center gap-2">
            <a href="${esc(storeUrl())}" target="_blank" rel="noopener" class="rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 px-3 py-1.5 text-xs font-black text-emerald-300 flex items-center gap-1.5">
              <i class="fa-solid fa-up-right-from-square"></i><span>فتح المتجر</span>
            </a>
            <button onclick="document.getElementById('pgStoreModal').remove()" class="rounded-xl bg-zinc-800 hover:bg-zinc-700 px-3 py-1.5 text-xs font-bold text-zinc-200">إغلاق ✕</button>
          </div>
        </header>
        ${inner}
      </section>`;
  }

  window.openStoreAdmin = async function () {
    shell('<p class="py-12 text-center text-sm text-zinc-400"><i class="fa-solid fa-spinner fa-spin text-amber-400 ml-2"></i>جارٍ جلب بيانات المتجر من قاعدة البيانات...</p>');
    if (!window.pgAuth?.isAuthenticated()) {
      return shell('<p class="py-8 text-center text-sm text-amber-300">يرجى تسجيل الدخول بحساب القاعة أولاً.</p>');
    }
    try {
      state.info = (await rpc('store_get_info', { p_gym: getGymId() })) || {};
    } catch (e) {
      return shell(`<p class="py-8 text-center text-sm text-rose-300">تعذر الاتصال بقاعدة بيانات المتجر: ${esc(e.message)}</p>`);
    }
    state.view = 'products';
    await refreshAll();
  };

  async function refreshAll() {
    try {
      state.products = (await loadProducts()) || [];
    } catch (e) {
      state.products = [];
      toast(errText(e), 'error');
    }
    try {
      state.reservations = (await rpc('store_list_reservations', { p_gym: getGymId() })) || [];
    } catch {
      state.reservations = [];
    }
    render();
  }

  function render() {
    const newCount = state.reservations.filter(r => r.status === 'new').length;
    const availCount = state.products.filter(p => p.available).length;
    const lowStockCount = state.products.filter(p => !p.available || (Number(p.stock_qty) <= 3)).length;
    const deliveredRevenue = state.reservations
      .filter(r => r.status === 'delivered')
      .reduce((s, r) => s + (Number(r.total_price) || 0), 0);

    const tab = (id, icon, label, badge = '') => `
      <button onclick="pgStoreView('${id}')" class="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs transition ${state.view === id ? 'font-black gold-gradient text-zinc-950 shadow-lg' : 'font-bold bg-zinc-900 border border-zinc-800 text-zinc-300 hover:border-amber-500/40'}">
        <i class="fa-solid ${icon}"></i><span>${label}</span>${badge}
      </button>`;

    const body = state.view === 'products'
      ? productsView()
      : state.view === 'reservations'
      ? reservationsView()
      : settingsView();

    shell(`
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
        <div class="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-2.5">
          <p class="text-[10px] text-zinc-400 font-bold">إجمالي المنتجات</p>
          <p class="text-base font-black text-white mt-0.5">${state.products.length}</p>
        </div>
        <div class="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-2.5">
          <p class="text-[10px] text-zinc-400 font-bold">المتوفر حالياً</p>
          <p class="text-base font-black text-emerald-400 mt-0.5">${availCount}</p>
        </div>
        <div class="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-2.5">
          <p class="text-[10px] text-zinc-400 font-bold">تنبيه مخزون</p>
          <p class="text-base font-black ${lowStockCount ? 'text-rose-400' : 'text-zinc-300'} mt-0.5">${lowStockCount}</p>
        </div>
        <div class="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-2.5">
          <p class="text-[10px] text-zinc-400 font-bold">حجوزات جديدة</p>
          <p class="text-base font-black text-amber-300 mt-0.5">${newCount}</p>
        </div>
        <div class="col-span-2 sm:col-span-1 rounded-2xl border border-emerald-500/25 bg-emerald-950/20 p-2.5">
          <p class="text-[10px] text-emerald-300 font-bold">مبيعات المتجر</p>
          <p class="text-sm font-black text-emerald-400 mt-0.5">${money(deliveredRevenue)}</p>
        </div>
      </div>

      <div class="flex flex-wrap gap-2">
        ${tab('products', 'fa-box-open', `المنتجات (${state.products.length})`)}
        ${tab('reservations', 'fa-clipboard-list', 'الحجوزات', newCount ? `<span class="rounded-full bg-rose-500 text-white px-1.5 py-0.5 text-[10px] font-black">${newCount}</span>` : '')}
        ${tab('settings', 'fa-sliders', 'الهوية و QR والعروض')}
      </div>
      ${body}`);
  }

  window.pgStoreView = v => { state.view = v; state.editing = null; render(); };

  function productsView() {
    if (state.editing) return editorView();
    const invItems = window.PGInventoryBridge ? window.PGInventoryBridge.getAll() : [];
    const unlinkedInv = invItems.filter(it => !state.products.some(p => p.id === it.storeProductId || p.name.trim() === it.name.trim()));

    const q = state.prodSearch.trim().toLowerCase();
    const filteredProds = state.products.filter(p => {
      const stock = Number(p.stock_qty ?? 0);
      if (state.prodStockFilter === 'avail' && !p.available) return false;
      if (state.prodStockFilter === 'low' && !(p.available && stock > 0 && stock <= 3)) return false;
      if (state.prodStockFilter === 'out' && p.available && stock > 0) return false;
      return !q || (p.name || '').toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q);
    });

    const sfBtn = (k, lbl) => `<button type="button" onclick="pgStoreSetStockFilter('${k}')" class="rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${state.prodStockFilter === k ? 'bg-amber-400 text-zinc-950 font-black' : 'bg-zinc-900 border border-zinc-800 text-zinc-300'}">${lbl}</button>`;

    const list = filteredProds.map(p => {
      const d = Number(p.discount_percent) || 0;
      const parsed = parseCategories(p.description, p.categories);
      const matchedInv = invItems.find(it => it.storeProductId === p.id || it.name.trim() === p.name.trim());
      const stockNum = matchedInv ? Number(matchedInv.qty) : Number(p.stock_qty ?? 0);
      return `
        <div class="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/85 p-3 hover:border-amber-500/30 transition">
          <div class="flex items-center gap-3 min-w-0 flex-1">
            <div class="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-zinc-800 border border-zinc-700/60 flex items-center justify-center text-zinc-500">
              ${p.image ? `<img src="${esc(p.image)}" class="h-full w-full object-cover">` : '<i class="fa-solid fa-jar text-xl"></i>'}
            </div>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-black text-white">${esc(p.name)}</p>
              <div class="flex flex-wrap items-center gap-1 mt-1">
                ${parsed.cats.map(c => `<span class="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 font-bold">${esc(c)}</span>`).join('')}
                <span class="text-[10px] px-2 py-0.5 rounded-full ${stockNum <= 0 ? 'bg-rose-500/20 text-rose-300' : stockNum <= 3 ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'} font-black">مخزون: ${stockNum}</span>
              </div>
              <p class="text-xs font-black text-emerald-400 mt-1">
                ${money(finalPrice(p))}
                ${d > 0 ? `<span class="text-zinc-500 line-through font-normal mr-1">${money(p.price)}</span> <span class="text-rose-400 text-[11px]">-${Math.round(d)}%</span>` : ''}
              </p>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 pt-2 sm:pt-0 border-t sm:border-t-0 border-zinc-800/80">
            <div class="inline-flex items-center gap-1 rounded-xl bg-zinc-950 border border-zinc-800 p-1" title="تعديل سريع للمخزون">
              <button type="button" onclick="pgStoreQuickStock('${esc(p.id)}', -1)" class="w-6 h-6 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-black text-white">−</button>
              <span class="px-1.5 text-[11px] font-black text-amber-300">${stockNum}</span>
              <button type="button" onclick="pgStoreQuickStock('${esc(p.id)}', 1)" class="w-6 h-6 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-black text-white">+</button>
            </div>
            <button onclick="pgStoreToggleAvail('${esc(p.id)}')" class="rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${p.available ? 'bg-emerald-900/60 text-emerald-300' : 'bg-zinc-800 text-zinc-400'}">${p.available ? 'متوفر ✓' : 'موقوف'}</button>
            <button onclick="pgStoreDuplicate('${esc(p.id)}')" class="rounded-lg bg-zinc-800 hover:bg-zinc-700 px-2.5 py-1.5 text-[11px] font-bold text-zinc-200" title="نسخ المنتج"><i class="fa-solid fa-copy"></i></button>
            <button onclick="pgStoreEdit('${esc(p.id)}')" class="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 px-2.5 py-1.5 text-[11px] font-bold text-amber-300">تعديل</button>
            <button onclick="pgStoreDelete('${esc(p.id)}')" class="rounded-lg bg-rose-900/50 hover:bg-rose-900 px-2.5 py-1.5 text-[11px] font-bold text-rose-200"><i class="fa-solid fa-trash-can"></i></button>
          </div>
        </div>`;
    }).join('');

    return `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <button onclick="pgStoreEdit('')" class="gold-gradient font-black py-2.5 px-4 rounded-xl text-xs sm:text-sm flex items-center gap-1.5">
          <i class="fa-solid fa-plus"></i><span>إضافة منتج جديد</span>
        </button>
        ${unlinkedInv.length ? `
          <div class="flex flex-wrap items-center gap-1.5 bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5">
            <select id="pgInvPickSelect" class="bg-transparent text-xs text-white focus:outline-none max-w-[180px]">
              ${unlinkedInv.map(it => `<option value="${esc(it.id)}">${esc(it.name)} (${it.qty}) — ${money(it.price)}</option>`).join('')}
            </select>
            <button onclick="pgStoreImportFromInv()" class="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-black text-white">سحب للمتجر</button>
            ${unlinkedInv.length > 1 ? `<button onclick="pgStoreImportAllInv()" class="rounded-lg bg-sky-600 hover:bg-sky-500 px-2.5 py-1 text-[11px] font-black text-white">سحب الكل (${unlinkedInv.length})</button>` : ''}
          </div>
        ` : ''}
      </div>

      <div class="flex flex-col sm:flex-row gap-2">
        <input id="pgAdminProdSearch" value="${esc(state.prodSearch)}" oninput="pgStoreSetProdSearch(this.value)" placeholder="ابحث في منتجات المتجر..." class="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none">
        <div class="flex flex-wrap gap-1">
          ${sfBtn('all', 'الكل')}
          ${sfBtn('avail', 'متوفر')}
          ${sfBtn('low', 'منخفض (≤3)')}
          ${sfBtn('out', 'نفد')}
        </div>
      </div>

      <div class="space-y-2">${list || '<p class="py-10 text-center text-sm text-zinc-500">لا توجد منتجات مطابقة حالياً.</p>'}</div>`;
  }

  window.pgStoreSetProdSearch = val => {
    state.prodSearch = val || '';
    render();
    const inp = $('pgAdminProdSearch');
    if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  };

  window.pgStoreSetStockFilter = f => { state.prodStockFilter = f; render(); };

  window.pgStoreQuickStock = async function (id, delta) {
    const p = state.products.find(x => x.id === id);
    if (!p) return;
    const nextStock = Math.max(0, (Number(p.stock_qty) || 0) + delta);
    const payload = {
      id: p.id,
      name: p.name,
      price: p.price,
      discount_percent: p.discount_percent,
      categories: parseCategories(p.description, p.categories).cats,
      description: p.description,
      image: p.image,
      available: nextStock > 0,
      stock_qty: nextStock,
      sort_order: p.sort_order
    };
    try {
      await rpc('store_upsert_product', { p_gym: getGymId(), p: payload });
      if (window.PGInventoryBridge) window.PGInventoryBridge.upsertFromStoreProduct(payload, nextStock);
      await window.pgCloudSync?.syncNow(false);
      await refreshAll();
    } catch (e) { toast(errText(e), 'error'); }
  };

  window.pgStoreImportFromInv = async function () {
    const invId = $('pgInvPickSelect')?.value;
    if (!invId || !window.PGInventoryBridge) return;
    const item = window.PGInventoryBridge.getAll().find(x => x.id === invId);
    if (!item) return;
    await window.PGStoreBridge.syncInventoryItem(item, false);
    await refreshAll();
  };

  window.pgStoreImportAllInv = async function () {
    if (!window.PGInventoryBridge) return;
    const invItems = window.PGInventoryBridge.getAll();
    const unlinked = invItems.filter(it => !state.products.some(p => p.id === it.storeProductId || p.name.trim() === it.name.trim()));
    for (const it of unlinked) {
      await window.PGStoreBridge.syncInventoryItem(it, true);
    }
    toast(`تم نشر ${unlinked.length} منتجات في المتجر ✓`, 'success');
    await refreshAll();
  };

  window.pgStoreToggleAvail = async function (id) {
    const p = state.products.find(x => x.id === id);
    if (!p) return;
    try {
      await rpc('store_upsert_product', {
        p_gym: getGymId(),
        p: {
          id: p.id, name: p.name, price: p.price, discount_percent: p.discount_percent,
          description: p.description, categories: parseCategories(p.description, p.categories).cats,
          image: p.image, available: !p.available, stock_qty: !p.available ? Math.max(1, Number(p.stock_qty) || 10) : 0, sort_order: p.sort_order
        }
      });
      await window.pgCloudSync?.syncNow(false);
      await refreshAll();
    } catch (e) { toast(errText(e), 'error'); }
  };

  window.pgStoreDuplicate = function (id) {
    const p = state.products.find(x => x.id === id);
    if (!p) return;
    state.editing = Object.assign({}, p, { id: 'prd_' + Date.now(), name: p.name + ' (نسخة)' });
    state.image = state.editing.image || '';
    state.selectedCats = parseCategories(state.editing.description, state.editing.categories).cats;
    render();
  };

  window.pgStoreEdit = function (id) {
    const p = id ? state.products.find(x => x.id === id) : null;
    state.editing = p ? Object.assign({}, p) : { id: 'prd_' + Date.now(), name: '', description: '', price: '', discount_percent: 0, stock_qty: 10, image: '', available: true, sort_order: 0 };
    state.image = state.editing.image || '';
    state.selectedCats = parseCategories(state.editing.description, state.editing.categories).cats;
    render();
  };

  window.pgStoreToggleProdCat = function (cat) {
    if (state.selectedCats.includes(cat)) state.selectedCats = state.selectedCats.filter(c => c !== cat);
    else state.selectedCats.push(cat);
    const box = $('pgProdCatChips');
    if (box) box.innerHTML = renderProdCatChips();
  };

  window.pgStoreAddCustomProdCat = function () {
    const inp = $('pgPNewCat');
    const val = (inp?.value || '').trim().replace(/[\[\],،]/g, '');
    if (!val) return;
    if (!state.selectedCats.includes(val)) state.selectedCats.push(val);
    if (inp) inp.value = '';
    const box = $('pgProdCatChips');
    if (box) box.innerHTML = renderProdCatChips();
  };

  function renderProdCatChips() {
    const all = Array.from(new Set([...getAllSectionList(), ...state.selectedCats]));
    return all.map(c => {
      const active = state.selectedCats.includes(c);
      return `<button type="button" onclick="pgStoreToggleProdCat('${esc(c)}')" class="rounded-lg px-2.5 py-1 text-[11px] font-bold border transition ${active ? 'bg-amber-500 text-zinc-950 border-amber-400 font-black' : 'bg-zinc-950 text-zinc-300 border-zinc-700 hover:border-amber-400/50'}">${active ? '✓ ' : '+ '}${esc(c)}</button>`;
    }).join('');
  }

  function editorView() {
    const p = state.editing;
    const parsed = parseCategories(p.description, p.categories);
    const inp = 'w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white';
    return `
      <div class="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3">
        <p class="text-sm font-black text-amber-300">${state.products.some(x => x.id === p.id) ? 'تعديل المنتج' : 'إضافة منتج جديد للمتجر'}</p>
        <div>
          <label class="block text-xs font-bold text-zinc-300 mb-1">اسم المنتج *</label>
          <input id="pgPName" class="${inp}" maxlength="120" value="${esc(p.name)}" placeholder="مثال: واي بروتين قولد ستاندرد">
        </div>
        <div class="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 space-y-2">
          <label class="block text-xs font-bold text-amber-300">الأقسام (يمكن اختيار أكثر من قسم)</label>
          <div id="pgProdCatChips" class="flex flex-wrap gap-1.5">${renderProdCatChips()}</div>
          <div class="flex gap-1.5 pt-1">
            <input id="pgPNewCat" class="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-white" maxlength="28" placeholder="أو اكتب اسم قسم جديد...">
            <button type="button" onclick="pgStoreAddCustomProdCat()" class="rounded-lg bg-zinc-800 hover:bg-zinc-700 px-3 py-1.5 text-xs font-bold text-amber-300">+ إضافة قسم</button>
          </div>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div><label class="block text-xs font-bold text-zinc-300 mb-1">السعر *</label><input id="pgPPrice" type="number" min="0" class="${inp}" value="${esc(p.price)}" oninput="pgStoreCalc()"></div>
          <div><label class="block text-xs font-bold text-zinc-300 mb-1">الخصم %</label><input id="pgPDisc" type="number" min="0" max="100" class="${inp}" value="${esc(p.discount_percent)}" oninput="pgStoreCalc()"></div>
          <div><label class="block text-xs font-bold text-zinc-300 mb-1">الكمية بالمخزن</label><input id="pgPStock" type="number" min="0" class="${inp}" value="${esc(p.stock_qty ?? 10)}"></div>
          <div><label class="block text-xs font-bold text-zinc-300 mb-1">ترتيب العرض</label><input id="pgPSort" type="number" class="${inp}" value="${esc(p.sort_order || 0)}"></div>
        </div>
        <p id="pgPFinal" class="text-xs font-bold text-emerald-300"></p>
        <div><label class="block text-xs font-bold text-zinc-300 mb-1">وصف / فوائد المنتج للاعب</label><textarea id="pgPDesc" rows="3" maxlength="900" class="${inp}" placeholder="النكهات المتوفرة، عدد السكوبات، طريقة الاستخدام...">${esc(parsed.text)}</textarea></div>
        <div>
          <label class="block text-xs font-bold text-zinc-300 mb-1">صورة المنتج (تُضغط تلقائياً)</label>
          <input type="file" accept="image/*" onchange="pgStoreImage(event)" class="block w-full text-xs text-zinc-300 file:ml-3 file:rounded-lg file:border-0 file:bg-amber-500 file:px-3 file:py-2 file:font-black file:text-zinc-950">
          <div id="pgPImgBox" class="mt-2">${state.image ? `<img src="${esc(state.image)}" class="h-24 w-24 rounded-xl object-cover border border-zinc-700">` : ''}</div>
        </div>
        <label class="flex items-center gap-2 text-xs font-bold text-zinc-200"><input id="pgPAvail" type="checkbox" ${p.available ? 'checked' : ''} class="accent-amber-400 h-4 w-4"> متوفر للحجز في المتجر</label>
        <div class="flex gap-2 pt-1">
          <button onclick="pgStoreSave()" class="flex-1 gold-gradient font-black py-3 rounded-xl text-sm">حفظ ومزامنة مع المخزن</button>
          <button onclick="pgStoreView('products')" class="rounded-xl bg-zinc-800 px-5 text-xs font-bold text-zinc-300">إلغاء</button>
        </div>
      </div>`;
  }

  window.pgStoreCalc = function () {
    const el = $('pgPFinal');
    if (!el) return;
    const price = Number($('pgPPrice').value) || 0;
    const d = Math.min(100, Math.max(0, Number($('pgPDisc').value) || 0));
    el.textContent = d > 0 ? `السعر النهائي بعد الخصم: ${money(price * (1 - d / 100))}` : '';
  };

  window.pgStoreImage = function (ev) {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 680;
        const r = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * r);
        cv.height = Math.round(img.height * r);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        const webp = cv.toDataURL('image/webp', 0.76);
        state.image = webp.startsWith('data:image/webp') ? webp : cv.toDataURL('image/jpeg', 0.76);
        $('pgPImgBox').innerHTML = `<img src="${state.image}" class="h-24 w-24 rounded-xl object-cover border border-zinc-700">`;
      };
      img.onerror = () => toast('تعذر قراءة الصورة', 'error');
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  window.pgStoreSave = async function () {
    const p = state.editing;
    const name = $('pgPName').value.trim();
    const price = Number($('pgPPrice').value);
    if (!name || !(price >= 0) || $('pgPPrice').value === '') return toast('أدخل اسم المنتج وسعره', 'warning');
    const catsStr = state.selectedCats.join(', ').slice(0, 75);
    const rawDesc = $('pgPDesc').value.trim();
    const description = catsStr ? `[${catsStr}]\n${rawDesc}` : rawDesc;
    const stockQty = Math.max(0, Number($('pgPStock')?.value ?? 10));
    const payload = {
      id: p.id,
      name,
      price,
      discount_percent: Math.min(100, Math.max(0, Number($('pgPDisc').value) || 0)),
      categories: state.selectedCats,
      description,
      image: state.image || '',
      available: $('pgPAvail').checked && stockQty > 0,
      stock_qty: stockQty,
      sort_order: Number($('pgPSort').value) || 0
    };
    try {
      await rpc('store_upsert_product', { p_gym: getGymId(), p: payload });
      if (window.PGInventoryBridge) window.PGInventoryBridge.upsertFromStoreProduct(payload, stockQty);
      await window.pgCloudSync?.syncNow(false);
      toast('تم حفظ المنتج ومزامنته مع المخزن ✓', 'success');
      state.editing = null;
      await refreshAll();
    } catch (e) { toast(errText(e), 'error'); }
  };

  window.pgStoreDelete = async function (id) {
    const p = state.products.find(x => x.id === id);
    if (!p || !confirm(`حذف المنتج "${p.name}" من المتجر؟`)) return;
    try {
      await rpc('store_delete_product', { p_gym: getGymId(), p_id: id });
      await window.pgCloudSync?.syncNow(false);
      toast('تم حذف المنتج من قاعدة البيانات', 'success');
      await refreshAll();
    } catch (e) { toast(errText(e), 'error'); }
  };

  function reservationsView() {
    const rq = state.resSearch.trim().toLowerCase();
    const filtered = state.reservations.filter(r => {
      if (state.resFilter !== 'all' && r.status !== state.resFilter) return false;
      return !rq ||
        (r.customer_name || '').toLowerCase().includes(rq) ||
        (r.customer_phone || '').includes(rq) ||
        (r.product_name || '').toLowerCase().includes(rq);
    });

    const countOf = st => st === 'all' ? state.reservations.length : state.reservations.filter(x => x.status === st).length;
    const fBtn = (k, label) => `<button onclick="pgStoreResFilter('${k}')" class="rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${state.resFilter === k ? 'bg-amber-400 text-zinc-950 font-black' : 'bg-zinc-900 border border-zinc-800 text-zinc-300'}">${label} (${countOf(k)})</button>`;

    const listHtml = filtered.map(r => {
      const st = STATUS[r.status] || STATUS.new;
      let intl = String(r.customer_phone || '').replace(/\D/g, '');
      if (intl.startsWith('07') && intl.length === 11) intl = '964' + intl.slice(1);
      const when = new Date(r.created_at).toLocaleString('ar-IQ', { dateStyle: 'short', timeStyle: 'short' });
      return `
        <div class="rounded-2xl border border-zinc-800 bg-zinc-900/85 p-3.5 space-y-2.5">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="text-sm font-black text-white">${esc(r.customer_name)} <a href="tel:${esc(r.customer_phone)}" class="text-xs font-bold text-cyan-300 hover:underline mr-1" dir="ltr">${esc(r.customer_phone)}</a></p>
              ${r.customer_email ? `<p class="text-[10px] text-sky-300 mt-0.5" dir="ltr"><i class="fa-brands fa-google mr-1"></i>${esc(r.customer_email)}</p>` : ''}
              <p class="text-xs font-bold text-amber-300 mt-1">${esc(r.product_name)} × ${Number(r.qty) || 1} ${Number(r.total_price) > 0 ? `— <b class="text-emerald-400">${money(r.total_price)}</b>` : ''}</p>
              ${r.note ? `<p class="text-[11px] text-zinc-300 bg-zinc-950/80 border border-zinc-800 rounded-lg px-2.5 py-1 mt-1">📝 ${esc(r.note)}</p>` : ''}
              <p class="text-[10px] text-zinc-500 mt-1">${esc(when)}</p>
            </div>
            <span class="rounded-full px-2.5 py-1 text-[10px] font-black shrink-0 ${st[1]}">${st[0]}</span>
          </div>
          <div class="flex flex-wrap gap-1.5 pt-1 border-t border-zinc-800/70">
            <a href="https://wa.me/${intl}?text=${encodeURIComponent(`السلام عليكم ${r.customer_name}، طلبك (${r.product_name} × ${r.qty}) جاهز للاستلام في القاعة 💪`)}" target="_blank" rel="noopener" class="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white flex items-center gap-1"><i class="fa-brands fa-whatsapp"></i> واتساب</a>
            <a href="tel:${esc(r.customer_phone)}" class="rounded-lg bg-zinc-800 hover:bg-zinc-700 px-3 py-1.5 text-xs font-bold text-cyan-300"><i class="fa-solid fa-phone"></i> اتصال</a>
            ${['contacted', 'delivered', 'cancelled'].filter(s => s !== r.status).map(s => `<button onclick="pgStoreStatus('${esc(r.id)}','${s}')" class="rounded-lg ${s === 'delivered' ? 'bg-amber-500/20 border border-amber-500/40 text-amber-200 hover:bg-amber-500/30' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'} px-3 py-1.5 text-xs font-bold">${STATUS[s][0]}</button>`).join('')}
          </div>
        </div>`;
    }).join('');

    return `
      <div class="flex flex-col sm:flex-row gap-2">
        <input id="pgAdminResSearch" value="${esc(state.resSearch)}" oninput="pgStoreSetResSearch(this.value)" placeholder="ابحث باسم الزبون، الرقم، أو المنتج..." class="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-xs text-white focus:border-amber-400 focus:outline-none">
        <div class="flex flex-wrap gap-1">
          ${fBtn('all', 'الكل')}${fBtn('new', 'جديد')}${fBtn('contacted', 'تم التواصل')}${fBtn('delivered', 'تم التسليم')}${fBtn('cancelled', 'ملغي')}
        </div>
      </div>
      <div class="space-y-2">${listHtml || '<p class="py-10 text-center text-sm text-zinc-500">لا توجد حجوزات مطابقة</p>'}</div>`;
  }

  window.pgStoreResFilter = f => { state.resFilter = f; render(); };
  window.pgStoreSetResSearch = v => {
    state.resSearch = v || '';
    render();
    const inp = $('pgAdminResSearch');
    if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  };

  window.pgStoreStatus = async function (id, status) {
    try {
      const res = await rpc('store_set_reservation_status', { p_gym: getGymId(), p_id: id, p_status: status });
      if (status === 'delivered') {
        await window.pgCloudSync?.syncNow(false);
        toast(`تم التسليم، خصم المخزون، وتسجيل ${money(res?.total || 0)} في السجل المالي ✓`, 'success');
      }
      await refreshAll();
    } catch (e) { toast(errText(e), 'error'); }
  };

  function settingsView() {
    const i = state.info || {};
    const pr = getPrefs();
    const cats = String(pr.cat || '').split(/[,،]/).map(x => x.trim()).filter(Boolean);
    const inp = 'w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-white';
    const url = storeUrl();
    const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(url)}`;

    return `
      <div class="rounded-2xl border border-emerald-500/25 bg-emerald-950/20 p-4 flex flex-col sm:flex-row items-center gap-4">
        <div class="w-28 h-28 rounded-2xl bg-white p-2 shrink-0 shadow-lg">
          <img src="${esc(qrSrc)}" alt="Store QR" class="w-full h-full object-contain">
        </div>
        <div class="flex-1 w-full space-y-2 text-center sm:text-right">
          <p class="text-xs font-black text-emerald-300">1. رابط وباركود متجر القاعة للاعبين (سلة ذكية + دخول Google)</p>
          <input readonly value="${esc(url)}" dir="ltr" onclick="this.select()" class="${inp}">
          <div class="flex flex-wrap justify-center sm:justify-start gap-2">
            <button onclick="pgStoreCopyLink()" class="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-black text-white"><i class="fa-solid fa-copy ml-1"></i> نسخ الرابط</button>
            <a href="${esc(url)}" target="_blank" rel="noopener" class="rounded-xl bg-zinc-800 hover:bg-zinc-700 px-4 py-2 text-xs font-bold text-zinc-200"><i class="fa-solid fa-eye ml-1"></i> معاينة المتجر</a>
          </div>
        </div>
      </div>

      <div class="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3">
        <p class="text-xs font-black text-amber-300">2. إدارة أقسام المتجر</p>
        <div class="flex flex-wrap gap-1.5">
          ${cats.map(c => `<span class="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/35 px-3 py-1 text-xs font-bold text-amber-200">${esc(c)} <button type="button" onclick="pgStoreRemoveCat('${esc(c)}')" class="text-rose-300 hover:text-rose-200 font-black">×</button></span>`).join('') || '<span class="text-[11px] text-zinc-500">لا توجد أقسام مخصصة بعد</span>'}
        </div>
        <div class="flex gap-2">
          <input id="pgNewSectionInput" class="${inp}" maxlength="25" placeholder="اكتب اسم قسم جديد (مثلاً: أحذية، طاقة)...">
          <button type="button" onclick="pgStoreAddCat()" class="rounded-xl gold-gradient px-4 text-xs font-black whitespace-nowrap">+ إضافة قسم</button>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <span class="text-[10px] text-zinc-400 self-center">إضافة سريعة:</span>
          ${PRESET_CATS.filter(c => !cats.includes(c)).map(c => `<button type="button" onclick="pgStoreQuickAddCat('${esc(c)}')" class="rounded-lg bg-zinc-800 hover:bg-zinc-700 px-2.5 py-1 text-[10px] font-bold text-zinc-300">+ ${esc(c)}</button>`).join('')}
        </div>
      </div>

      <div class="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3">
        <p class="text-xs font-black text-amber-300">3. الهوية والمظهر والتحكم</p>
        <div class="grid sm:grid-cols-2 gap-3">
          <div><label class="block text-[11px] font-bold text-zinc-300 mb-1">اسم المتجر</label><input id="pgSName" class="${inp}" maxlength="80" value="${esc(i.store_name)}" placeholder="متجر Power Gym"></div>
          <div><label class="block text-[11px] font-bold text-zinc-300 mb-1">رقم واتساب القاعة</label><input id="pgSWa" class="${inp}" dir="ltr" value="${esc(i.whatsapp)}" placeholder="07801234567"></div>
          <div><label class="block text-[11px] font-bold text-zinc-300 mb-1">أوقات الدوام</label><input id="pgSHours" class="${inp}" maxlength="40" value="${esc(pr.hr)}" placeholder="يومياً 10ص - 12م"></div>
          <div><label class="block text-[11px] font-bold text-zinc-300 mb-1">العملة</label><select id="pgSCur" class="${inp}"><option value="د.ع" ${pr.cur === 'د.ع' ? 'selected' : ''}>دينار عراقي (د.ع)</option><option value="$" ${pr.cur === '$' ? 'selected' : ''}>دولار ($)</option></select></div>
        </div>
        <div><label class="block text-[11px] font-bold text-zinc-300 mb-1">رسالة الترحيب أعلى المتجر</label><input id="pgSNote" class="${inp}" maxlength="120" value="${esc(pr.t)}" placeholder="استلام مباشر من داخل القاعة بدون توصيل خارجي"></div>
        <div class="grid sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-[11px] font-bold text-zinc-300 mb-1">خلفية المتجر الافتراضية</label>
            <select id="pgSBg" class="${inp}">
              <option value="dark" ${pr.bg === 'dark' ? 'selected' : ''}>داكن فخم (Obsidian)</option>
              <option value="light" ${pr.bg === 'light' ? 'selected' : ''}>أبيض ناصع</option>
              <option value="soft" ${pr.bg === 'soft' ? 'selected' : ''}>رمادي ناعم</option>
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold text-zinc-300 mb-1">لون الهوية والأزرار</label>
            <div class="flex flex-wrap gap-1.5 pt-1">
              ${COLORS.map(([hex, label]) => `<button type="button" onclick="pgStorePickColor('${hex}')" class="rounded-lg px-2.5 py-1 text-[10px] font-bold text-white border ${pr.c === hex ? 'border-white ring-2 ring-amber-400' : 'border-zinc-700'}" style="background:${hex}">${label}</button>`).join('')}
            </div>
            <input type="hidden" id="pgSColor" value="${esc(pr.c)}">
          </div>
        </div>
        <div class="flex flex-wrap gap-4 pt-1 text-xs text-zinc-200">
          <label class="flex items-center gap-2"><input id="pgSOpen" type="checkbox" ${Number(pr.open) !== 0 ? 'checked' : ''} class="accent-amber-400"> استقبال الحجوزات مفتوح</label>
          <label class="flex items-center gap-2"><input id="pgSSold" type="checkbox" ${Number(pr.so) !== 0 ? 'checked' : ''} class="accent-amber-400"> إظهار المنتجات النافدة</label>
          <label class="flex items-center gap-2"><input id="pgSNt" type="checkbox" ${Number(pr.nt) !== 0 ? 'checked' : ''} class="accent-amber-400"> حقل ملاحظة الزبون</label>
        </div>
      </div>

      <div class="rounded-2xl border border-amber-500/25 bg-zinc-900/70 p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-xs font-black text-amber-300"><i class="fa-solid fa-bullhorn ml-1"></i> 4. لوحة الإعلانات والعروض المتحركة</p>
          <div class="flex items-center gap-3 text-xs text-zinc-200">
            <label class="flex items-center gap-1.5"><input id="pgSPromoOn" type="checkbox" ${Number(pr.promoOn) !== 0 ? 'checked' : ''} class="accent-amber-400"> تفعيل اللوحة</label>
            <select id="pgSPromoSpd" class="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-white">
              <option value="3" ${Number(pr.promoSpd) === 3 ? 'selected' : ''}>سريع (3 ثوانٍ)</option>
              <option value="4" ${Number(pr.promoSpd) === 4 || !pr.promoSpd ? 'selected' : ''}>متوسط (4 ثوانٍ)</option>
              <option value="6" ${Number(pr.promoSpd) === 6 ? 'selected' : ''}>هادئ (6 ثوانٍ)</option>
            </select>
          </div>
        </div>
        <div class="space-y-2">
          ${(Array.isArray(pr.promos) ? pr.promos : []).map((pm, idx) => `
            <div class="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/80 p-2.5">
              <div class="min-w-0 flex-1">
                <span class="inline-block rounded-full px-2 py-0.5 text-[10px] font-black text-white mb-0.5" style="background:${esc(pm.color || '#f59e0b')}">${esc(pm.badge || 'عرض')}</span>
                <p class="truncate text-xs font-bold text-white">${esc(pm.title)}</p>
                ${pm.sub ? `<p class="truncate text-[10px] text-zinc-400">${esc(pm.sub)}</p>` : ''}
              </div>
              <button type="button" onclick="pgStoreRemovePromo(${idx})" class="rounded-lg bg-rose-900/50 hover:bg-rose-900 px-2.5 py-1 text-[11px] font-bold text-rose-200">حذف</button>
            </div>`).join('') || '<p class="text-[11px] text-zinc-500">لا توجد عروض مضافة حالياً.</p>'}
        </div>
        <div class="grid sm:grid-cols-3 gap-2 pt-1">
          <input id="pgPromoBadge" class="${inp}" maxlength="20" placeholder="الشارة (مثل: عرض خاص)">
          <input id="pgPromoTitle" class="${inp} sm:col-span-2" maxlength="80" placeholder="عنوان العرض أو الإعلان الرئيسي...">
        </div>
        <div class="flex flex-wrap gap-2">
          <input id="pgPromoSub" class="${inp} flex-1 min-w-[180px]" maxlength="90" placeholder="تفاصيل إضافية (اختياري)...">
          <select id="pgPromoColor" class="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-white">
            <option value="#f59e0b">ذهبي</option>
            <option value="#dc2626">أحمر</option>
            <option value="#059669">أخضر</option>
            <option value="#0891b2">سماوي</option>
            <option value="#7c3aed">بنفسجي</option>
          </select>
          <button type="button" onclick="pgStoreAddPromo()" class="rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 px-4 py-2 text-xs font-black text-amber-300">+ إضافة عرض</button>
        </div>
      </div>

      <button onclick="pgStoreSaveSettings()" class="w-full gold-gradient font-black py-3 px-5 rounded-xl text-sm">حفظ التخصيصات في قاعدة البيانات</button>`;
  }

  function updatePrefsCats(nextCats) {
    const pr = getPrefs();
    pr.cat = nextCats.join(',').slice(0, 120);
    state.info.note = JSON.stringify(pr);
    render();
  }

  window.pgStoreAddCat = function () {
    const val = ($('pgNewSectionInput')?.value || '').trim().replace(/[,،]/g, '');
    if (!val) return;
    const cats = String(getPrefs().cat || '').split(/[,،]/).map(x => x.trim()).filter(Boolean);
    if (!cats.includes(val)) cats.push(val);
    updatePrefsCats(cats);
  };
  window.pgStoreQuickAddCat = function (val) {
    const cats = String(getPrefs().cat || '').split(/[,،]/).map(x => x.trim()).filter(Boolean);
    if (!cats.includes(val)) cats.push(val);
    updatePrefsCats(cats);
  };
  window.pgStoreRemoveCat = function (val) {
    const cats = String(getPrefs().cat || '').split(/[,،]/).map(x => x.trim()).filter(Boolean).filter(c => c !== val);
    updatePrefsCats(cats);
  };

  window.pgStorePickColor = function (hex) {
    const inp = $('pgSColor');
    if (inp) inp.value = hex;
    const pr = getPrefs();
    pr.c = hex;
    state.info.note = JSON.stringify(pr);
    render();
  };

  window.pgStoreCopyLink = async function () {
    try { await navigator.clipboard.writeText(storeUrl()); toast('تم نسخ رابط المتجر ✓', 'success'); }
    catch { prompt('انسخ الرابط:', storeUrl()); }
  };

  window.pgStoreAddPromo = function () {
    const title = ($('pgPromoTitle')?.value || '').trim();
    if (!title) { toast('اكتب عنوان العرض أو الإعلان أولاً', 'warning'); return; }
    const pr = getPrefs();
    const list = Array.isArray(pr.promos) ? pr.promos.slice() : [];
    list.push({
      badge: ($('pgPromoBadge')?.value || '').trim() || 'عرض خاص',
      title: title.slice(0, 80),
      sub: ($('pgPromoSub')?.value || '').trim().slice(0, 90),
      color: $('pgPromoColor')?.value || '#f59e0b'
    });
    pr.promos = list.slice(0, 6);
    state.info.note = JSON.stringify(pr);
    render();
  };

  window.pgStoreRemovePromo = function (idx) {
    const pr = getPrefs();
    const list = Array.isArray(pr.promos) ? pr.promos.slice() : [];
    list.splice(idx, 1);
    pr.promos = list;
    state.info.note = JSON.stringify(pr);
    render();
  };

  window.pgStoreSaveSettings = async function () {
    const pr = getPrefs();
    const packed = JSON.stringify({
      t: ($('pgSNote')?.value || '').trim().slice(0, 120),
      c: ($('pgSColor')?.value || '#f59e0b').trim(),
      bg: $('pgSBg')?.value || 'dark',
      open: $('pgSOpen')?.checked ? 1 : 0,
      so: $('pgSSold')?.checked ? 1 : 0,
      nt: $('pgSNt')?.checked ? 1 : 0,
      hr: ($('pgSHours')?.value || '').trim().slice(0, 40),
      cur: $('pgSCur')?.value || 'د.ع',
      cat: pr.cat || '',
      promoOn: $('pgSPromoOn')?.checked ? 1 : 0,
      promoSpd: Number($('pgSPromoSpd')?.value || 4),
      promos: Array.isArray(pr.promos) ? pr.promos : []
    });
    try {
      await rpc('store_save_settings', {
        p_gym: getGymId(),
        p_name: $('pgSName').value,
        p_whatsapp: $('pgSWa').value,
        p_note: packed
      });
      state.info = Object.assign({}, state.info, { store_name: $('pgSName').value, whatsapp: $('pgSWa').value, note: packed });
      toast('تم حفظ إعدادات المتجر في قاعدة البيانات ✓', 'success');
    } catch (e) { toast(errText(e), 'error'); }
  };

  window.PGStoreBridge = {
    syncInventoryItem: async function (item, silent = true) {
      if (!window.pgAuth?.isAuthenticated()) {
        if (!silent) toast('سجّل الدخول أولاً لنشر المنتج في المتجر', 'warning');
        return false;
      }
      const prodId = item.storeProductId || ('prd_' + item.id.replace(/^itm_/, ''));
      const cats = item.category ? [item.category] : [];
      const desc = item.category ? `[${item.category}]\n` : '';
      const payload = {
        id: prodId,
        inventory_item_id: item.id,
        name: item.name,
        categories: cats,
        price: Number(item.price) || 0,
        discount_percent: 0,
        description: desc,
        image: '',
        available: Number(item.qty) > 0,
        stock_qty: Math.max(0, Number(item.qty) || 0),
        sort_order: 0
      };
      try {
        await rpc('store_upsert_product', { p_gym: getGymId(), p: payload });
        item.storeProductId = prodId;
        if (!silent) toast(`تم نشر "${item.name}" في قاعدة بيانات المتجر ✓`, 'success');
        return true;
      } catch (e) {
        if (!silent) toast(errText(e), 'error');
        return false;
      }
    }
  };
})();
