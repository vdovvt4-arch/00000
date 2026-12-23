'use strict';
// =========================================================
// Power Gym — Players, Analytics, Cards & Backups (js/players.js)
// =========================================================

// ---------- Image Compression (WebP/JPEG) ----------
function encodeCanvasCompressed(canvas, quality) {
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp && webp.startsWith('data:image/webp')) return webp;
  return canvas.toDataURL('image/jpeg', quality);
}

function handleImageUpload(event) {
  const input = event.currentTarget || event.target;
  const file = input.files && input.files[0];
  if (!file) return;
  input.value = '';

  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowedTypes.includes(file.type)) {
    showToast('يرجى اختيار صورة بصيغة JPG أو PNG أو WebP فقط.', 'error');
    return;
  }
  if (file.size > 15 * 1024 * 1024) {
    showToast('حجم الصورة كبير جداً؛ الحد الأقصى 15MB.', 'error');
    return;
  }

  const reader = new FileReader();
  reader.onerror = () => showToast('تعذرت قراءة الصورة من الجهاز. حاول اختيار ملف آخر.', 'error');
  reader.onload = () => {
    const img = new Image();
    img.onerror = () => showToast('ملف الصورة تالف أو غير مدعوم.', 'error');
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        showToast('تعذر فتح الصورة المختارة.', 'error');
        return;
      }
      const canvas = document.createElement('canvas');
      const MAX_SIZE = 320;
      let width = img.width;
      let height = img.height;
      if (width > height && width > MAX_SIZE) {
        height = Math.round((height * MAX_SIZE) / width);
        width = MAX_SIZE;
      } else if (height >= width && height > MAX_SIZE) {
        width = Math.round((width * MAX_SIZE) / height);
        height = MAX_SIZE;
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        showToast('تعذر تجهيز الصورة للمعاينة.', 'error');
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      try {
        compressedPhotoDataUrl = encodeCanvasCompressed(canvas, 0.72);
        document.getElementById('photoPreview').src = compressedPhotoDataUrl;
        showToast('تم ضغط وتجهيز صورة اللاعب بنجاح ✓', 'success');
      } catch (error) {
        console.error('Could not process player photo:', error);
        showToast('تعذر ضغط الصورة المختارة. جرّب صورة أخرى.', 'error');
      }
    };
    img.src = String(reader.result || '');
  };
  reader.readAsDataURL(file);
}

function compressCourseImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذرت قراءة الصورة.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('ملف الصورة غير صالح.'));
      image.onload = () => {
        const compress = (maxSize, quality) => {
          const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));
          const context = canvas.getContext('2d');
          if (!context) throw new Error('تعذر تجهيز الصورة للضغط.');
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          return encodeCanvasCompressed(canvas, quality);
        };

        try {
          let dataUrl = compress(850, 0.62);
          if (Math.ceil(dataUrl.length * 0.75) > 220 * 1024) dataUrl = compress(560, 0.5);
          if (Math.ceil(dataUrl.length * 0.75) > 220 * 1024) {
            reject(new Error('حجم الصورة بعد الضغط ما زال كبيراً؛ اختر صورة أصغر.'));
            return;
          }
          resolve(dataUrl);
        } catch (error) {
          reject(error);
        }
      };
      image.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function renderCourseImagesPreview() {
  const preview = document.getElementById('courseImagesPreview');
  if (!preview) return;
  preview.innerHTML = courseImagesDraft.map((image, index) => `
    <div class="relative rounded-xl overflow-hidden border border-cyan-500/30 bg-slate-950">
      <img src="${image}" alt="صورة كورس ${index + 1}" class="w-full h-28 object-cover">
      <button type="button" onclick="removeCourseImage(${index})" class="absolute top-1 left-1 w-7 h-7 rounded-lg bg-slate-950/90 text-rose-300 hover:bg-rose-600 hover:text-white" aria-label="حذف الصورة ${index + 1}">
        <i class="fa-solid fa-trash-can text-xs"></i>
      </button>
    </div>
  `).join('');
}

async function handleCourseImagesUpload(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = '';
  if (!files.length) return;
  if (courseImagesDraft.length + files.length > 5) {
    showToast(`يمكن حفظ 5 صور كحد أقصى؛ المتبقي ${5 - courseImagesDraft.length}.`, 'warning');
    return;
  }

  for (const file of files) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      showToast(`تم تجاهل "${file.name}": اختر JPG أو PNG أو WebP فقط.`, 'error');
      continue;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast(`تم تجاهل "${file.name}": الحد الأقصى لحجم الصورة 10MB.`, 'error');
      continue;
    }
    try {
      courseImagesDraft.push(await compressCourseImage(file));
      renderCourseImagesPreview();
    } catch (error) {
      console.error('Could not process course image:', error);
      showToast(error.message || 'تعذرت معالجة صورة الكورس.', 'error');
    }
  }
}

function removeCourseImage(index) {
  if (!Number.isInteger(index) || index < 0 || index >= courseImagesDraft.length) return;
  courseImagesDraft.splice(index, 1);
  renderCourseImagesPreview();
}

// ---------- Coach Mode (?pgCoach=1) ----------
function getCoachGymIdFromLink() {
  const gymId = new URLSearchParams(window.location.search).get('pgGym') || '';
  return /^[a-zA-Z0-9_-]{12,80}$/.test(gymId) ? gymId : '';
}

function rememberCoachGymIdFromLink() {
  const gymId = getCoachGymIdFromLink();
  if (!gymId) return;
  try {
    localStorage.setItem(COACH_GYM_STORAGE_KEY, gymId);
  } catch (error) {
    console.error('تعذر حفظ رمز النادي لوضع المدرب:', error);
    showToast('تعذر تهيئة وضع المدرب على هذا الجهاز.', 'error');
  }
}

function getOrCreateCoachGymId() {
  try {
    const existingId = localStorage.getItem(COACH_GYM_STORAGE_KEY);
    if (existingId && /^[a-zA-Z0-9_-]{12,80}$/.test(existingId)) return existingId;

    const randomPart = window.crypto?.randomUUID
      ? window.crypto.randomUUID().replace(/-/g, '')
      : `${Date.now()}${Math.random().toString(36).slice(2)}`;
    const gymId = `gym_${randomPart}`;
    localStorage.setItem(COACH_GYM_STORAGE_KEY, gymId);
    return gymId;
  } catch (error) {
    console.error('تعذر إنشاء رمز نادي لوضع المدرب:', error);
    showToast('تعذر إنشاء رمز المشاركة. تحقق من مساحة التخزين.', 'error');
    return '';
  }
}

function getCoachRegistrationUrl() {
  if (!['http:', 'https:'].includes(window.location.protocol)) return '';
  const gymId = getOrCreateCoachGymId();
  if (!gymId) return '';
  const url = new URL(window.location.pathname, window.location.origin);
  url.searchParams.set('pgCoach', '1');
  url.searchParams.set('pgGym', gymId);
  return url.toString();
}

function readCoachPendingRegistrations() {
  try {
    const stored = localStorage.getItem(COACH_PENDING_STORAGE_KEY);
    if (!stored) return [];
    const entries = JSON.parse(stored);
    if (!Array.isArray(entries) || entries.some(entry =>
      !entry || typeof entry !== 'object' ||
      typeof entry.gymId !== 'string' ||
      !entry.player || typeof entry.player !== 'object'
    )) {
      throw new TypeError('قائمة تسجيلات المدرب غير صالحة.');
    }
    return entries;
  } catch (error) {
    console.error('تعذر قراءة تسجيلات المدرب:', error);
    showToast('تعذر قراءة التسجيلات المحفوظة على هذا الهاتف.', 'error');
    return null;
  }
}

function saveCoachPendingRegistrations(entries) {
  try {
    localStorage.setItem(COACH_PENDING_STORAGE_KEY, JSON.stringify(entries));
    return true;
  } catch (error) {
    console.error('تعذر حفظ تسجيلات المدرب:', error);
    showToast('تعذر حفظ التسجيل. تحقق من مساحة التخزين على الهاتف.', 'error');
    return false;
  }
}

function renderCoachMode() {
  const gymId = getCoachGymIdFromLink();
  const errorEl = document.getElementById('coachModeError');
  const addButton = document.querySelector('#coachModePanel button[onclick="openAddModal()"]');
  const exportButton = document.querySelector('#coachModePanel button[onclick="exportCoachRegistrations()"]');
  const nameInput = document.getElementById('coachTrainerName');
  if (!errorEl || !nameInput) return;

  try {
    nameInput.value = localStorage.getItem('power_gym_coach_trainer_name_v1') || '';
  } catch { /* ignore */ }

  const validInvite = Boolean(gymId);
  errorEl.classList.toggle('hidden', validInvite);
  errorEl.textContent = validInvite
    ? ''
    : 'رابط التسجيل غير مكتمل. اطلب من المدرب الرئيسي إعادة مشاركة QR الخاص بالنادي.';
  [addButton, exportButton].forEach(button => {
    if (button) button.disabled = !validInvite;
  });

  const countEl = document.getElementById('coachPendingCount');
  const listEl = document.getElementById('coachPendingList');
  if (!countEl || !listEl) return;

  const allEntries = readCoachPendingRegistrations();
  if (!allEntries) {
    listEl.textContent = 'تعذر تحميل التسجيلات.';
    return;
  }
  const entries = validInvite ? allEntries.filter(entry => entry.gymId === gymId) : [];
  countEl.textContent = entries.length.toLocaleString('ar-IQ');
  listEl.innerHTML = entries.length
    ? entries.slice(0, 30).map(entry => `
        <div class="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <span class="truncate text-xs font-bold text-slate-200">${escapeHtml(entry.player?.name || 'لاعب بدون اسم')}</span>
          <span class="shrink-0 text-[10px] text-slate-400" dir="ltr">${escapeHtml(entry.player?.startDate || '')}</span>
        </div>
      `).join('')
    : '<p class="rounded-xl border border-dashed border-slate-700 p-4 text-center text-xs text-slate-400">لا توجد تسجيلات محفوظة بعد.</p>';
}

function saveCoachRegistration(data) {
  const gymId = getCoachGymIdFromLink();
  if (!gymId) {
    showToast('رابط التسجيل غير مكتمل؛ اطلب QR جديداً من المدرب الرئيسي.', 'error');
    return false;
  }
  const entries = readCoachPendingRegistrations();
  if (!entries) return false;

  const now = new Date().toISOString();
  const submissionId = `coach_${window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}_${Math.random().toString(36).slice(2)}`}`;
  const player = sanitizePlayerRecord({
    ...data,
    id: submissionId,
    code: '',
    courseNotes: '',
    courseImages: [],
    attendanceCount: 0,
    lastCheckIn: '',
    photo: '',
    telegramFileId: '',
    playerChatId: '',
    activationSent: false,
    threeDayRemindersSent: [],
    lastReminderDate: '',
    coachSubmissionId: submissionId,
    createdAt: now,
    updatedAt: now
  });

  if (!player) {
    showToast('تعذر تجهيز بيانات التسجيل للتصدير.', 'error');
    return false;
  }

  const entry = {
    submissionId,
    gymId,
    trainerName: document.getElementById('coachTrainerName').value.trim().slice(0, 60),
    submittedAt: now,
    player
  };
  if (!saveCoachPendingRegistrations([entry, ...entries])) return false;

  try {
    localStorage.setItem('power_gym_coach_trainer_name_v1', entry.trainerName);
  } catch { /* ignore */ }
  return true;
}

function exportCoachRegistrations() {
  const gymId = getCoachGymIdFromLink();
  const entries = readCoachPendingRegistrations();
  if (!gymId || !entries) {
    if (!gymId) showToast('تعذر تحديد النادي لهذا الملف. افتح وضع المدرب من QR الصحيح.', 'error');
    return;
  }
  const gymEntries = entries.filter(entry => entry.gymId === gymId);
  if (!gymEntries.length) {
    showToast('لا توجد تسجيلات لهذا النادي حتى الآن.', 'warning');
    return;
  }

  const exportData = {
    format: 'power-gym-coach-registrations',
    version: 1,
    gymId,
    trainerName: document.getElementById('coachTrainerName').value.trim().slice(0, 60),
    exportedAt: new Date().toISOString(),
    entries: gymEntries.map(entry => ({
      submissionId: entry.submissionId,
      submittedAt: entry.submittedAt,
      trainerName: entry.trainerName,
      player: entry.player
    }))
  };
  const fileName = `power_gym_registrations_${getTodayDateString()}.json`;
  const url = URL.createObjectURL(new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`تم تجهيز ملف ${gymEntries.length.toLocaleString('ar-IQ')} تسجيلات. أرسله للمدرب الرئيسي للاستيراد.`, 'success');
}

function importCoachRegistrations(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) {
    showToast('ملف تسجيلات المدربين أكبر من الحد المسموح (2 ميغابايت).', 'error');
    event.target.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onerror = () => {
    showToast('تعذر قراءة ملف التسجيلات. جرّب نسخة أخرى.', 'error');
    event.target.value = '';
  };
  reader.onload = () => {
    const previousPlayers = players.slice();
    try {
      const imported = JSON.parse(String(reader.result || ''));
      if (imported?.format !== 'power-gym-coach-registrations' || imported.version !== 1 ||
          !Array.isArray(imported.entries) || imported.entries.length > 500) {
        throw new TypeError('صيغة ملف تسجيلات المدربين غير مدعومة.');
      }
      const gymId = localStorage.getItem(COACH_GYM_STORAGE_KEY);
      if (!gymId || imported.gymId !== gymId) {
        throw new TypeError('الملف ليس خاصاً برمز هذا النادي. افتح QR المشاركة أولاً على جهاز المدرب الرئيسي.');
      }
      if (imported.entries.length === 0) {
        showToast('لا توجد تسجيلات داخل هذا الملف.', 'info');
        return;
      }

      const importedIds = new Set(players.map(player => player.coachSubmissionId).filter(Boolean));
      const seenIds = new Set();
      const newPlayers = [];
      for (const entry of imported.entries) {
        const submissionId = String(entry?.submissionId || '');
        const rawPlayer = entry?.player;
        if (!/^[a-zA-Z0-9_-]{12,100}$/.test(submissionId) || !rawPlayer || typeof rawPlayer !== 'object' ||
            !String(rawPlayer.name || '').trim() || !String(rawPlayer.phone || '').trim() ||
            !isValidDateString(rawPlayer.startDate) || !isValidDateString(rawPlayer.endDate)) {
          throw new TypeError('يحتوي الملف على تسجيل ناقص أو غير صالح. لم يتم استيراد أي سجل.');
        }
        if (seenIds.has(submissionId) || importedIds.has(submissionId)) continue;
        seenIds.add(submissionId);

        const occupiedIds = new Set(players.concat(newPlayers).map(player => player.id));
        let playerId;
        do {
          playerId = `plr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        } while (occupiedIds.has(playerId));

        const submittedAt = Date.parse(entry.submittedAt);
        const player = sanitizePlayerRecord({
          ...rawPlayer,
          id: playerId,
          code: '',
          coachSubmissionId: submissionId,
          playerChatId: '',
          activationSent: false,
          telegramFileId: '',
          createdAt: Number.isFinite(submittedAt) ? new Date(submittedAt).toISOString() : new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        if (!player || !player.name || !player.phone) {
          throw new TypeError('تعذر التحقق من اسم أو رقم أحد اللاعبين في الملف.');
        }
        player.code = generateNextPlayerCode(players.concat(newPlayers).map(item => item.code));
        player.intlPhone = formatIraqiPhone(player.phone);
        newPlayers.push(player);
      }

      if (!newPlayers.length) {
        showToast('كل تسجيلات هذا الملف مستوردة مسبقاً.', 'info');
        return;
      }

      players = [...newPlayers, ...players];
      if (!savePlayersToStorage()) {
        players = previousPlayers;
        renderPlayers();
        return;
      }
      logActivity(`استيراد ${newPlayers.length} تسجيلات من ملف مدرب مساعد`);
      showToast(`تم استيراد ${newPlayers.length.toLocaleString('ar-IQ')} لاعبين دون تكرار.`, 'success');
    } catch (error) {
      showToast(error instanceof SyntaxError ? 'ملف التسجيلات ليس بصيغة JSON صالحة.' : (error.message || 'تعذر استيراد الملف.'), 'error');
    } finally {
      event.target.value = '';
    }
  };
  reader.readAsText(file);
}

async function copyCoachRegistrationLink() {
  const input = document.getElementById('coachRegistrationUrl');
  const url = input?.value || '';
  if (!url) {
    showToast('لا يوجد رابط صالح للنسخ. افتح النسخة المستضافة عبر HTTPS.', 'error');
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast('تم نسخ رابط وضع المدرب.', 'success');
  } catch {
    input.focus();
    input.select();
    showToast('تعذر النسخ التلقائي؛ حدّد الرابط وانسخه يدوياً.', 'warning');
  }
}

// ---------- Player CRUD ----------
function openAddModal() {
  document.getElementById('editingPlayerId').value = '';
  document.getElementById('modalTitle').innerHTML = `<i class="fa-solid fa-user-plus text-cyan-400"></i><span>إضافة لاعب جديد</span>`;
  document.getElementById('saveBtn').textContent = COACH_MODE
    ? 'حفظ التسجيل على هذا الهاتف'
    : 'حفظ وإشعار واتساب';
  document.getElementById('playerForm').reset();

  compressedPhotoDataUrl = '';
  courseImagesDraft = [];
  document.getElementById('courseNotes').value = '';
  renderCourseImagesPreview();
  document.getElementById('photoPreview').src = DEFAULT_AVATAR;

  const today = getTodayDateString();
  document.getElementById('startDate').value = today;
  document.getElementById('durationMonths').value = '1';
  document.getElementById('paidAmount').value = gymProfile.defaultPrices?.['1'] || 25000;
  document.getElementById('debtAmount').value = '0';
  const pwEl = document.getElementById('playerPaymentWallet');
  if (pwEl) pwEl.value = 'cash';
  document.getElementById('playerChatIdInput').value = '';
  document.getElementById('sendActivationOnSave').checked = true;
  handlePhoneInputLookup('');
  calculateEndDate();

  document.getElementById('playerModal').classList.remove('hidden');
}

function openEditModal(playerId) {
  const player = players.find(p => p.id === playerId);
  if (!player) return;

  document.getElementById('editingPlayerId').value = player.id;
  document.getElementById('modalTitle').innerHTML = `<i class="fa-solid fa-user-pen text-cyan-400"></i><span>تعديل بيانات اللاعب</span>`;
  document.getElementById('saveBtn').textContent = 'حفظ التعديلات وإشعار واتساب';

  document.getElementById('playerName').value = player.name;
  document.getElementById('playerAge').value = player.age;
  document.getElementById('playerPhone').value = player.phone;
  document.getElementById('planType').value = player.planType || 'حديد عام (كمال أجسام)';
  document.getElementById('startDate').value = player.startDate;
  document.getElementById('durationMonths').value = String(player.durationMonths || 1);
  document.getElementById('endDate').value = player.endDate;
  document.getElementById('paidAmount').value = player.paidAmount ?? 25000;
  document.getElementById('debtAmount').value = player.debtAmount ?? 0;
  const editPwEl = document.getElementById('playerPaymentWallet');
  if (editPwEl && typeof window.pgGetPaymentChannel === 'function') {
    editPwEl.value = window.pgGetPaymentChannel(`init_${player.id}`, 'cash');
  }
  document.getElementById('playerNotes').value = player.notes || '';
  document.getElementById('courseNotes').value = player.courseNotes || '';
  courseImagesDraft = Array.isArray(player.courseImages) ? player.courseImages.slice(0, 5) : [];
  renderCourseImagesPreview();
  document.getElementById('playerChatIdInput').value = player.playerChatId || '';

  handlePhoneInputLookup(player.phone);
  compressedPhotoDataUrl = player.photo || '';
  document.getElementById('photoPreview').src = sanitizePhotoSource(player.photo);

  document.getElementById('playerModal').classList.remove('hidden');
}

function closePlayerModal() {
  document.getElementById('playerModal').classList.add('hidden');
}

async function savePlayer(event) {
  event.preventDefault();

  const saveBtn = document.getElementById('saveBtn');
  const editingId = document.getElementById('editingPlayerId').value;
  const name = document.getElementById('playerName').value.trim();
  const age = parseInt(document.getElementById('playerAge').value, 10);
  const phone = document.getElementById('playerPhone').value.trim();
  const planType = document.getElementById('planType').value;
  const startDate = document.getElementById('startDate').value;
  const durationMonths = parseFloat(document.getElementById('durationMonths').value) || 1;
  const endDate = document.getElementById('endDate').value;
  const paidAmount = Math.max(0, Number(document.getElementById('paidAmount').value) || 0);
  const debtAmount = Math.max(0, Number(document.getElementById('debtAmount').value) || 0);
  const notes = document.getElementById('playerNotes').value.trim();
  const courseNotes = document.getElementById('courseNotes').value.trim();
  const courseImages = courseImagesDraft.slice(0, 5);
  const customPlayerChatId = document.getElementById('playerChatIdInput').value.trim();

  if (!name || !phone || !startDate || !endDate) {
    showToast('يرجى ملء جميع الحقول المطلوبة!', 'warning');
    return;
  }

  if (COACH_MODE) {
    if (editingId) {
      showToast('وضع المدرب المساعد يسمح بإضافة تسجيلات جديدة فقط.', 'error');
      return;
    }
    saveBtn.disabled = true;
    try {
      const saved = saveCoachRegistration({ name, age, phone, planType, startDate, durationMonths, endDate, paidAmount, debtAmount, notes });
      if (!saved) return;
      closePlayerModal();
      renderCoachMode();
      showToast('تم حفظ التسجيل محلياً. صدّر الملف وسلّمه للمدرب الرئيسي.', 'success');
    } finally {
      saveBtn.disabled = false;
    }
    return;
  }

  saveBtn.disabled = true;
  const originalBtnText = saveBtn.textContent;
  saveBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin ml-2"></i> جاري الحفظ...`;

  try {
    const intlPhone = formatIraqiPhone(phone);
    const linkedChatId = customPlayerChatId || telegramDirectory?.phoneToChatId?.[intlPhone]?.chatId || '';
    const previousPlayers = players.slice();

    if (editingId) {
      const index = players.findIndex(p => p.id === editingId);
      if (index !== -1) {
        const existing = players[index];
        const endDateChanged = existing.endDate !== endDate;

        const updatedPlayer = sanitizePlayerRecord({
          ...existing,
          name, age, phone, planType, startDate, durationMonths, endDate,
          paidAmount, debtAmount, notes, courseNotes, courseImages,
          playerChatId: linkedChatId || existing.playerChatId || '',
          threeDayRemindersSent: endDateChanged ? [] : existing.threeDayRemindersSent,
          lastReminderDate: endDateChanged ? '' : existing.lastReminderDate,
          photo: compressedPhotoDataUrl || existing.photo || '',
          updatedAt: new Date().toISOString()
        });

        players[index] = updatedPlayer;
        const editWallet = document.getElementById('playerPaymentWallet')?.value || 'cash';
        if (typeof window.pgSetPaymentChannel === 'function') {
          window.pgSetPaymentChannel(`init_${updatedPlayer.id}`, editWallet);
        }
        if (!savePlayersToStorage()) {
          players = previousPlayers;
          renderPlayers();
          return;
        }
        const skipWaEdit = Boolean(window.__pgSkipSaveWhatsAppOnce);
        window.__pgSkipSaveWhatsAppOnce = false;
        const intlEditPhone = formatIraqiPhone(updatedPlayer.phone);
        if (!skipWaEdit && /^9647\d{9}$/.test(intlEditPhone)) {
          openWhatsAppLink(generateWhatsAppLink(updatedPlayer));
          showToast(`تم حفظ تعديلات "${updatedPlayer.name}" وفتح واتساب لإشعاره ✅`, 'success');
        } else {
          showToast(`تم حفظ تعديلات البطل "${updatedPlayer.name}" بنجاح ✅`, 'success');
        }
        logActivity(`تعديل بيانات اللاعب: ${updatedPlayer.name} (${updatedPlayer.code})`);
      }
    } else {
      const newPlayer = sanitizePlayerRecord({
        id: 'plr_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
        code: generateNextPlayerCode(),
        name, age, phone, planType, startDate, durationMonths, endDate,
        paidAmount, debtAmount, notes, courseNotes, courseImages,
        attendanceCount: 1,
        lastCheckIn: getTodayDateString(),
        photo: compressedPhotoDataUrl || '',
        telegramFileId: '',
        playerChatId: linkedChatId,
        activationSent: false,
        threeDayRemindersSent: [],
        lastReminderDate: '',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });

      players.unshift(newPlayer);
      const newWallet = document.getElementById('playerPaymentWallet')?.value || 'cash';
      if (typeof window.pgSetPaymentChannel === 'function') {
        window.pgSetPaymentChannel(`init_${newPlayer.id}`, newWallet);
      }
      if (!savePlayersToStorage()) {
        players = previousPlayers;
        renderPlayers();
        return;
      }
      const skipWaNew = Boolean(window.__pgSkipSaveWhatsAppOnce);
      window.__pgSkipSaveWhatsAppOnce = false;
      if (!skipWaNew && /^9647\d{9}$/.test(intlPhone)) {
        openWhatsAppLink(generateWhatsAppLink(newPlayer));
        showToast(`تم تسجيل "${newPlayer.name}" وفتح واتساب لإرسال تفاصيل الاشتراك ✅`, 'success');
      } else {
        showToast(`تم تسجيل وحفظ البطل "${newPlayer.name}" بنجاح 💪`, 'success');
      }
      logActivity(`إضافة لاعب جديد: ${newPlayer.name} (${newPlayer.code})`);
    }

    closePlayerModal();
  } catch (err) {
    console.error(err);
    showToast('حدث خطأ غير متوقع أثناء الحفظ', 'error');
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = originalBtnText;
  }
}

function deletePlayer(playerId) {
  const player = players.find(p => p.id === playerId);
  if (!player) return;
  if (confirm(`هل أنت متأكد من حذف اشتراك اللاعب "${player.name}" نهائياً؟`)) {
    players = players.filter(p => p.id !== playerId);
    if (typeof window.pgRecordDeletedPlayer === 'function') {
      window.pgRecordDeletedPlayer(playerId);
    }
    savePlayersToStorage();
    logActivity(`حذف اللاعب: ${player.name} (${player.code})`);
    showToast(`تم حذف اللاعب "${player.name}"`, 'info');
  }
}

function checkInPlayerToday(playerId) {
  const player = players.find(p => p.id === playerId);
  if (!player) return;

  const today = getTodayDateString();
  if (player.lastCheckIn === today) {
    showToast(`تم تسجيل حضور الكابتن "${player.name}" اليوم مسبقاً ✅`, 'info');
    return;
  }

  player.lastCheckIn = today;
  player.attendanceCount = (player.attendanceCount || 0) + 1;
  player.updatedAt = new Date().toISOString();

  // مزامنة مع سجل الحضور في advanced.js إن وجد
  try {
    const att = JSON.parse(localStorage.getItem('pg_attendance_v1') || '[]');
    if (Array.isArray(att) && !att.some(a => a.playerId === player.id && a.date === today)) {
      att.unshift({
        id: 'att_' + Date.now(),
        playerId: player.id,
        code: player.code,
        name: player.name,
        date: today,
        time: new Date().toLocaleTimeString('ar-IQ'),
        type: 'in'
      });
      localStorage.setItem('pg_attendance_v1', JSON.stringify(att));
    }
  } catch { /* ignore */ }

  savePlayersToStorage();
  logActivity(`تسجيل حضور يومي للاعب: ${player.name}`);
  showToast(`عاشت ايدك! تم تسجيل حضور البطل "${player.name}" (${player.attendanceCount} تمرين) 💪`, 'success');
}

// ---------- Renew, ID Card & Course Modal ----------
function openRenewModal(playerId) {
  const player = players.find(p => p.id === playerId);
  if (!player) return;

  document.getElementById('renewPlayerId').value = player.id;
  document.getElementById('renewPlayerName').textContent = `اللاعب: ${player.name} (${player.phone})`;
  document.getElementById('renewStartDate').value = getTodayDateString();
  const dur = String(player.durationMonths || 1);
  document.getElementById('renewDurationMonths').value = dur;
  document.getElementById('renewPaidAmount').value = gymProfile.defaultPrices?.[dur] || player.paidAmount || 25000;
  document.getElementById('renewDebtAmount').value = 0;
  const rwEl = document.getElementById('renewPaymentWallet');
  if (rwEl) rwEl.value = 'cash';
  calculateRenewEndDate();

  document.getElementById('renewModal').classList.remove('hidden');
}

function closeRenewModal() {
  document.getElementById('renewModal').classList.add('hidden');
}

function calculateRenewEndDate() {
  const start = document.getElementById('renewStartDate').value;
  const months = parseFloat(document.getElementById('renewDurationMonths').value) || 1;
  if (!start) return;
  document.getElementById('renewEndDate').value = addMonthsToDate(start, months);
  const defaultPrice = gymProfile.defaultPrices?.[String(months)];
  if (defaultPrice) {
    document.getElementById('renewPaidAmount').value = defaultPrice;
  }
}

async function confirmRenewSubscription() {
  const playerId = document.getElementById('renewPlayerId').value;
  const startDate = document.getElementById('renewStartDate').value;
  const durationMonths = parseFloat(document.getElementById('renewDurationMonths').value) || 1;
  const endDate = document.getElementById('renewEndDate').value;
  const paidAmount = Math.max(0, Number(document.getElementById('renewPaidAmount').value) || 0);
  const debtAmount = Math.max(0, Number(document.getElementById('renewDebtAmount').value) || 0);
  const renewWallet = document.getElementById('renewPaymentWallet')?.value || 'cash';

  const idx = players.findIndex(p => p.id === playerId);
  if (idx === -1) return;

  players[idx].startDate = startDate;
  players[idx].durationMonths = durationMonths;
  players[idx].endDate = endDate;
  players[idx].paidAmount = (Number(players[idx].paidAmount) || 0) + paidAmount;
  players[idx].debtAmount = (Number(players[idx].debtAmount) || 0) + debtAmount;
  players[idx].threeDayRemindersSent = [];
  players[idx].lastReminderDate = '';
  players[idx].updatedAt = new Date().toISOString();

  const renId = `ren_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  financeLedger.renewals = Array.isArray(financeLedger.renewals) ? financeLedger.renewals : [];
  financeLedger.renewals.unshift({
    id: renId,
    playerId,
    playerName: players[idx].name,
    startDate,
    endDate,
    durationMonths,
    paidAmount,
    method: renewWallet,
    date: getTodayDateString()
  });
  if (typeof window.pgSetPaymentChannel === 'function') {
    window.pgSetPaymentChannel(renId, renewWallet);
  }
  saveFinanceLedgerToStorage();

  savePlayersToStorage();
  closeRenewModal();
  logActivity(`تجديد اشتراك اللاعب: ${players[idx].name} لغاية ${endDate}`);
  const skipRenewWa = Boolean(window.__skipRenewTelegramOnce);
  window.__skipRenewTelegramOnce = false;
  const intlRenewPhone = formatIraqiPhone(players[idx].phone);
  if (!skipRenewWa && /^9647\d{9}$/.test(intlRenewPhone)) {
    openWhatsAppLink(generateWhatsAppLink(players[idx]));
    showToast(`تم تجديد اشتراك "${players[idx].name}" لغاية ${endDate} وفتح واتساب ✅`, 'success');
  } else {
    showToast(`تم تجديد وحفظ اشتراك البطل "${players[idx].name}" لغاية ${endDate} ✅`, 'success');
  }
}

let currentIdCardPlayerId = '';

function computeMemberPortalKey(player) {
  const raw = `${player.id || ''}:${(player.code || '').toUpperCase()}:pg_card_v1`;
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

window.getMemberDigitalPortalUrl = function (playerOrId) {
  const player = typeof playerOrId === 'object' && playerOrId
    ? playerOrId
    : players.find(p => String(p.id) === String(playerOrId));
  if (!player) return '';
  const url = new URL('card.html', window.location.href);
  const gymId = (window.pgAuth && typeof window.pgAuth.getGymId === 'function' && window.pgAuth.getGymId()) || 'powergym-main';
  if (gymId && gymId !== 'powergym-main') url.searchParams.set('g', gymId);
  url.searchParams.set('c', player.code || '');
  url.searchParams.set('k', computeMemberPortalKey(player));
  return url.toString();
};

window.openMemberDigitalPortal = function (playerId) {
  const link = window.getMemberDigitalPortalUrl(playerId);
  if (!link) return;
  window.open(link, '_blank', 'noopener');
};

window.copyMemberDigitalPortalLink = async function (playerId) {
  const link = window.getMemberDigitalPortalUrl(playerId);
  if (!link) return;
  try {
    await navigator.clipboard.writeText(link);
    showToast('تم نسخ رابط بطاقة اللاعب الرقمية بنجاح 🪪', 'success');
  } catch {
    prompt('انسخ رابط بطاقة اللاعب الرقمية:', link);
  }
};

window.sendMemberDigitalPortalWhatsApp = function (playerId) {
  const player = players.find(p => String(p.id) === String(playerId));
  if (!player) return;
  const link = window.getMemberDigitalPortalUrl(player);
  const intlPhone = formatIraqiPhone(player.phone);
  if (!/^9647\d{9}$/.test(intlPhone)) {
    showToast('رقم هاتف اللاعب غير صالح لإرسال واتساب؛ تم نسخ الرابط بدلاً من ذلك.', 'warning');
    window.copyMemberDigitalPortalLink(player.id);
    return;
  }
  const msg = [
    `السلام عليكم كابتن ${player.name} 💪`,
    `هذه بطاقة عضويتك الرقمية وبوابتك الخاصة في *${gymProfile.gymName}*:`,
    link,
    `🪪 الكود: ${player.code || '-'}`,
    `يمكنك من الرابط عرض باركود الدخول السريع، متابعة أيام اشتراكك وحضورك، ومعرفة حالة الازدحام المباشرة في القاعة.`
  ].join('\n');
  openWhatsAppLink(`https://wa.me/${intlPhone}?text=${encodeURIComponent(msg)}`);
  showToast(`فُتح واتساب لإرسال البطاقة الرقمية إلى "${player.name}" ✅`, 'success');
};

window.openCurrentCardMemberPortal = () => window.openMemberDigitalPortal(currentIdCardPlayerId);
window.copyCurrentCardMemberPortal = () => window.copyMemberDigitalPortalLink(currentIdCardPlayerId);
window.sendCurrentCardMemberPortalWhatsApp = () => window.sendMemberDigitalPortalWhatsApp(currentIdCardPlayerId);

function openIdCardModal(playerId) {
  const player = players.find(p => p.id === playerId);
  if (!player) return;
  currentIdCardPlayerId = player.id;

  document.getElementById('cardAvatar').src = sanitizePhotoSource(player.photo);
  document.getElementById('cardName').textContent = player.name;
  document.getElementById('cardPlan').textContent = player.planType || 'حديد عام (كمال أجسام)';
  document.getElementById('cardSupervisorName').textContent = gymProfile.supervisorName || 'إدارة القاعة';
  document.getElementById('cardReceiptStamp').textContent = gymProfile.receiptStamp || '';
  document.getElementById('cardStart').textContent = player.startDate;
  document.getElementById('cardEnd').textContent = player.endDate;
  document.getElementById('cardCode').textContent = player.code || 'PG-1000';
  document.getElementById('cardPhone').textContent = player.phone;

  const qrData = encodeURIComponent(`PowerGym|${player.code}|${player.name}|${player.endDate}`);
  document.getElementById('cardQr').src = `https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${qrData}`;
  document.getElementById('idCardModal').classList.remove('hidden');
}

function closeIdCardModal() {
  document.getElementById('idCardModal').classList.add('hidden');
}

let currentCoursePlayerId = '';

function openPlayerCourseModal(playerId) {
  const player = players.find(item => item.id === playerId);
  if (!player) return;
  currentCoursePlayerId = player.id;
  const images = Array.isArray(player.courseImages)
    ? player.courseImages.map(sanitizeCourseImage).filter(Boolean).slice(0, 5)
    : [];
  document.getElementById('courseRecordTitle').textContent = `ملف كورس اللاعب: ${player.name}`;
  document.getElementById('courseRecordPlayerName').textContent = `${player.name} | ${player.code || ''} | ${player.phone || 'بدون رقم'}`;
  document.getElementById('courseRecordNotes').textContent = player.courseNotes || 'لا توجد ملاحظات محفوظة لهذا الكورس.';
  document.getElementById('courseRecordImages').innerHTML = images.length
    ? images.map((image, index) => `<img src="${image}" alt="صورة كورس ${index + 1} للاعب ${escapeHtml(player.name)}" class="w-full max-h-96 object-contain rounded-xl border border-slate-700 bg-white p-1">`).join('')
    : '<p class="text-xs text-slate-400 sm:col-span-2">لا توجد صور مضافة لهذا الكورس.</p>';
  const shareBtn = document.getElementById('btnShareCourseFiles');
  if (shareBtn) {
    shareBtn.classList.toggle('hidden', !images.length || !(navigator.share && navigator.canShare));
  }
  const copyImgBtn = document.getElementById('btnCopyCourseImage');
  if (copyImgBtn) copyImgBtn.classList.toggle('hidden', !images.length);
  const dlImgBtn = document.getElementById('btnDownloadCourseImages');
  if (dlImgBtn) dlImgBtn.classList.toggle('hidden', !images.length);
  document.getElementById('courseRecordModal').classList.remove('hidden');
}

function closePlayerCourseModal() {
  document.getElementById('courseRecordModal').classList.add('hidden');
}

function printMembershipCard() {
  document.body.dataset.printMode = 'card';
  window.print();
}

function printPlayerCourse() {
  document.body.dataset.printMode = 'course';
  window.print();
}

function getCourseImagesForPlayer(player) {
  return Array.isArray(player?.courseImages)
    ? player.courseImages.map(sanitizeCourseImage).filter(Boolean).slice(0, 5)
    : [];
}

function loadCourseImageElement(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('تعذر تحميل صورة الكورس'));
    img.src = dataUrl;
  });
}

async function buildCourseCompositePngBlob(player, images) {
  if (!images || !images.length) return null;
  const loaded = [];
  for (const src of images) {
    try {
      loaded.push(await loadCourseImageElement(src));
    } catch { /* skip broken image */ }
  }
  if (!loaded.length) return null;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (loaded.length === 1) {
    const img = loaded[0];
    canvas.width = Math.max(1, img.naturalWidth || img.width);
    canvas.height = Math.max(1, img.naturalHeight || img.height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  } else {
    const cardW = 960;
    const pad = 24;
    const innerW = cardW - pad * 2;
    const headerH = 86;
    const labelH = 32;
    const gap = 22;

    const scaledHeights = loaded.map(img => {
      const w = Math.max(1, img.naturalWidth || img.width);
      const h = Math.max(1, img.naturalHeight || img.height);
      return Math.round((h * innerW) / w);
    });
    const totalH = headerH + pad + scaledHeights.reduce((a, b) => a + b + labelH + gap, 0);

    canvas.width = cardW;
    canvas.height = totalH;

    ctx.fillStyle = '#09090f';
    ctx.fillRect(0, 0, cardW, totalH);

    // Header bar
    ctx.fillStyle = '#13131d';
    ctx.fillRect(0, 0, cardW, headerH);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, headerH - 3, cardW, 3);

    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 26px Cairo, sans-serif';
    ctx.fillText(`${gymProfile?.gymName || 'Power Gym'} — كورس اللاعب`, cardW - pad, 36);
    ctx.fillStyle = '#e4e4e7';
    ctx.font = 'bold 20px Cairo, sans-serif';
    ctx.fillText(`${player.name || ''} (${player.code || ''})`, cardW - pad, 68);

    let y = headerH + pad;
    loaded.forEach((img, idx) => {
      ctx.fillStyle = '#a1a1aa';
      ctx.font = 'bold 18px Cairo, sans-serif';
      ctx.fillText(`صورة الكورس ${idx + 1} من ${loaded.length}`, cardW - pad, y + 20);
      y += labelH;

      const drawH = scaledHeights[idx];
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(pad - 4, y - 4, innerW + 8, drawH + 8);
      ctx.drawImage(img, pad, y, innerW, drawH);
      y += drawH + gap;
    });
  }

  return new Promise(resolve => canvas.toBlob(blob => resolve(blob || null), 'image/png'));
}

function isTouchMobileDevice() {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  return /iphone|ipad|ipod|android/i.test(ua) || (/macintosh/i.test(ua) && Number(navigator.maxTouchPoints || 0) > 1);
}

async function copyCourseImageToClipboard(player, images) {
  if (!images || !images.length) return false;
  if (!navigator.clipboard || typeof navigator.clipboard.write !== 'function' || typeof window.ClipboardItem !== 'function') {
    return false;
  }
  try {
    const pngBlob = await buildCourseCompositePngBlob(player, images);
    if (!pngBlob) return false;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    return true;
  } catch {
    return false;
  }
}

function startCourseImageClipboardWriteOnGesture(player, images) {
  if (!images || !images.length) return Promise.resolve(false);
  if (!navigator.clipboard || typeof navigator.clipboard.write !== 'function' || typeof window.ClipboardItem !== 'function') {
    return Promise.resolve(false);
  }
  try {
    // Pass Promise inside ClipboardItem so iOS Safari / Chrome preserve user activation synchronously
    const blobPromise = buildCourseCompositePngBlob(player, images).then(blob => {
      if (!blob) throw new Error('empty_course_blob');
      return blob;
    });
    const writePromise = navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })]);
    return Promise.all([writePromise, blobPromise]).then(([, blob]) => Boolean(blob)).catch(() => copyCourseImageToClipboard(player, images));
  } catch {
    return copyCourseImageToClipboard(player, images);
  }
}

function triggerCourseImageDownloads(player, images) {
  images.forEach((dataUrl, i) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `course_${player.code || 'pg'}_${i + 1}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
}

window.copyPlayerCourseImage = async function (playerId) {
  const pid = (typeof playerId === 'string' && playerId) ? playerId : currentCoursePlayerId;
  const player = players.find(item => item.id === pid);
  if (!player) return;
  const images = getCourseImagesForPlayer(player);
  if (!images.length) {
    showToast('لا توجد صور مضافة لهذا الكورس.', 'warning');
    return;
  }
  const ok = await copyCourseImageToClipboard(player, images);
  if (ok) {
    showToast('تم نسخ صورة الكورس للحافظة — يمكنك لصقها مباشرة في واتساب (Ctrl+V / لصق) 📸✅', 'success');
  } else {
    triggerCourseImageDownloads(player, images);
    showToast('المتصفح لا يدعم نسخ الصور مباشرة — تم تنزيل الصور على جهازك لإرفاقها ✓', 'info');
  }
};

window.downloadPlayerCourseImages = function (playerId) {
  const pid = (typeof playerId === 'string' && playerId) ? playerId : currentCoursePlayerId;
  const player = players.find(item => item.id === pid);
  if (!player) return;
  const images = getCourseImagesForPlayer(player);
  if (!images.length) {
    showToast('لا توجد صور محفوظة لهذا الكورس.', 'warning');
    return;
  }
  triggerCourseImageDownloads(player, images);
  showToast(`تم تنزيل ${images.length} ${images.length === 1 ? 'صورة' : 'صور'} للكورس بنجاح ⬇️`, 'success');
};

window.sharePlayerCourseFiles = async function (playerId) {
  const pid = (typeof playerId === 'string' && playerId) ? playerId : currentCoursePlayerId;
  const player = players.find(item => item.id === pid);
  if (!player) return;
  const images = getCourseImagesForPlayer(player);
  if (!images.length) {
    return sendPlayerCourseWhatsApp(pid);
  }
  const text = [
    `🏋️ *كورسك التدريبي — ${gymProfile.gymName}*`,
    `👤 اللاعب: *${player.name}* (${player.code || '-'})`,
    player.courseNotes ? `📋 *تفاصيل الكورس:*\n${player.courseNotes}` : ''
  ].filter(Boolean).join('\n');

  if (navigator.share && navigator.canShare) {
    try {
      const files = images.map((dataUrl, i) => {
        const blob = dataURLtoBlob(dataUrl);
        return new File([blob], `course_${player.code || 'pg'}_${i + 1}.jpg`, { type: blob.type || 'image/jpeg' });
      });
      if (navigator.canShare({ files })) {
        await navigator.share({ title: `كورس ${player.name}`, text, files });
        logActivity(`مشاركة ملفات صور كورس اللاعب ${player.name}`);
        showToast('تمت مشاركة ملفات صور الكورس بنجاح ✅', 'success');
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  return sendPlayerCourseWhatsApp(pid);
};

async function sendPlayerCourseWhatsApp(playerId) {
  const pid = (typeof playerId === 'string' && playerId) ? playerId : currentCoursePlayerId;
  const player = players.find(item => item.id === pid);
  if (!player) return;

  const images = getCourseImagesForPlayer(player);
  const notes = String(player.courseNotes || '').trim();
  if (!images.length && !notes) {
    showToast('لا توجد ملاحظات أو صور كورس محفوظة لهذا اللاعب.', 'warning');
    return;
  }

  const intlPhone = formatIraqiPhone(player.phone);
  if (!/^9647\d{9}$/.test(intlPhone) && !/^\d{10,15}$/.test(intlPhone)) {
    showToast(`رقم هاتف "${player.name}" غير صالح للواتساب — حدّث رقم الهاتف أولاً.`, 'warning');
    return;
  }

  let coursePortalUrl = '';
  if (/^https?:$/.test(window.location.protocol) && typeof window.getMemberDigitalPortalUrl === 'function') {
    const rawPortal = window.getMemberDigitalPortalUrl(player);
    if (rawPortal) {
      const u = new URL(rawPortal);
      u.searchParams.set('tab', 'course');
      coursePortalUrl = u.toString();
    }
  }

  const text = [
    `🏋️ *كورسك التدريبي — ${gymProfile.gymName}*`,
    `👤 اللاعب: *${player.name}* (${player.code || '-'})`,
    notes ? `📋 *تفاصيل الكورس:*\n${notes}` : '',
    images.length ? `📸 *صور الكورس (${images.length}):*` : '',
    coursePortalUrl ? `🔗 رابط عرض وحفظ صور الكورس:\n${coursePortalUrl}` : '',
    gymProfile.supervisorName ? `— بإشراف: ${gymProfile.supervisorName}` : ''
  ].filter(Boolean).join('\n');

  const waUrl = `https://wa.me/${intlPhone}?text=${encodeURIComponent(text)}`;
  let copiedImg = false;

  if (images.length && isTouchMobileDevice()) {
    // Preserve synchronous iOS Safari / Android PWA tap gesture before any await
    const copyJob = startCourseImageClipboardWriteOnGesture(player, images);
    openWhatsAppLink(waUrl);
    copiedImg = await copyJob;
    if (!copiedImg) {
      triggerCourseImageDownloads(player, images);
    }
  } else {
    if (images.length) {
      copiedImg = await copyCourseImageToClipboard(player, images);
      if (!copiedImg) {
        triggerCourseImageDownloads(player, images);
      }
    }
    openWhatsAppLink(waUrl);
  }

  logActivity(`إرسال كورس وصور اللاعب ${player.name} (${player.phone}) عبر واتساب`);

  if (images.length && copiedImg) {
    showToast(`تم نسخ صورة الكورس وفتح واتساب "${player.name}" — اضغط لصق (Ctrl+V / لصق) داخل المحادثة وأرسلها 📸✅`, 'success');
  } else if (images.length) {
    showToast(`تم تنزيل صور الكورس وفتح واتساب "${player.name}" — أرفق الصور في المحادثة وأرسلها 📸✅`, 'success');
  } else {
    showToast(`تم فتح واتساب "${player.name}" بتفاصيل الكورس ✅`, 'success');
  }
}
window.sendPlayerCourseWhatsApp = sendPlayerCourseWhatsApp;

window.addEventListener('afterprint', () => {
  delete document.body.dataset.printMode;
});

function openAuditLogModal() {
  const list = document.getElementById('auditLogList');
  if (auditLogs.length === 0) {
    list.innerHTML = `<p class="text-center text-slate-400 py-8">لا توجد حركات مسجلة بعد.</p>`;
  } else {
    list.innerHTML = auditLogs.map(item => `
      <div class="bg-slate-900/90 border border-slate-800 rounded-xl p-3 flex justify-between items-center gap-3">
        <span class="text-slate-200 font-semibold">${escapeHtml(item.action)}</span>
        <span class="text-[10px] text-cyan-400 whitespace-nowrap" dir="ltr">${escapeHtml(item.time)}</span>
      </div>
    `).join('');
  }
  document.getElementById('auditLogModal').classList.remove('hidden');
}

function closeAuditLogModal() {
  document.getElementById('auditLogModal').classList.add('hidden');
}

// ---------- Filter, View, Stats & Analytics ----------
function getFrozenPlayerIdSet() {
  try {
    const arr = JSON.parse(localStorage.getItem('pg_freezes_v1') || '[]');
    return new Set(Array.isArray(arr) ? arr.filter(f => !f.endedAt).map(f => String(f.playerId)) : []);
  } catch {
    return new Set();
  }
}

function setFilter(filterType) {
  currentFilter = filterType;
  const filters = ['all', 'followup', 'active', 'soon', 'expired', 'frozen', 'debt'];
  filters.forEach(flt => {
    const btn = document.getElementById(`flt-${flt}`);
    if (!btn) return;
    btn.classList.toggle('is-active', flt === filterType);
  });
  document.querySelectorAll('[data-stat-filter]').forEach(tile => {
    tile.classList.toggle('is-selected', tile.getAttribute('data-stat-filter') === filterType);
  });
  renderPlayers({ resetLimit: true });
}

function setViewMode(mode) {
  currentViewMode = mode;
  const cardsBtn = document.getElementById('viewCardsBtn');
  const compactBtn = document.getElementById('viewCompactBtn');
  const tableBtn = document.getElementById('viewTableBtn');
  const grid = document.getElementById('playersGrid');
  const compactList = document.getElementById('playersCompactList');
  const tableContainer = document.getElementById('playersTableContainer');

  const activeCls = 'px-2.5 py-1.5 rounded-lg bg-amber-400 text-zinc-950 text-xs font-black transition';
  const idleCls = 'px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-white text-xs font-bold transition';

  if (cardsBtn) cardsBtn.className = mode === 'cards' ? activeCls : idleCls;
  if (compactBtn) compactBtn.className = mode === 'compact' ? activeCls : idleCls;
  if (tableBtn) tableBtn.className = `hidden sm:inline-flex ${mode === 'table' ? activeCls : idleCls}`;

  if (grid) grid.classList.toggle('hidden', mode !== 'cards');
  if (compactList) compactList.classList.toggle('hidden', mode !== 'compact');
  if (tableContainer) tableContainer.classList.toggle('hidden', mode !== 'table');
  renderPlayers({ skipGlobalStats: true, resetLimit: true });
}

function updateDashboardStats() {
  const total = players.length;
  let active = 0;
  let soon = 0;
  let expired = 0;
  let checkedInToday = 0;
  const today = getTodayDateString();
  const frozenSet = getFrozenPlayerIdSet();

  players.forEach(p => {
    if (p.lastCheckIn === today) checkedInToday++;
    if (frozenSet.has(String(p.id))) return;
    const { status } = getSubscriptionStatus(p.endDate);
    if (status === 'active') active++;
    else if (status === 'soon') soon++;
    else if (status === 'expired') expired++;
  });

  const fin = calculateFinancialMetrics();

  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setTxt('statTotal', total);
  setTxt('statActive', active);
  setTxt('statSoon', soon);
  setTxt('statExpired', expired);
  setTxt('sidebarPlayerCount', total);
  setTxt('heroTodayAttendance', checkedInToday);
  setTxt('heroTodayDate', `${getArabicDayName(today)} · ${today}`);

  const fmtNum = v => (typeof window.pgFormatMoney === 'function' && window.pgIsMoneyMasked?.()) ? '••••••' : v.toLocaleString('en-US');
  const revEl = document.getElementById('statRevenue');
  if (revEl) revEl.innerHTML = `${fmtNum(fin.netProfit)} <span class="text-[10px]">د.ع</span>`;
  const debtEl = document.getElementById('statDebt');
  if (debtEl) debtEl.innerHTML = `${fmtNum(fin.totalDebt)} <span class="text-[10px]">د.ع</span>`;
  const maskIcon = document.querySelector('#pgMoneyPrivacyBtn i');
  if (maskIcon) {
    maskIcon.className = (typeof window.pgIsMoneyMasked === 'function' && window.pgIsMoneyMasked())
      ? 'fa-solid fa-eye-slash text-xs sm:text-sm text-amber-400'
      : 'fa-solid fa-eye text-xs sm:text-sm';
  }

  renderAnalyticsStrip(active, soon, expired, frozenSet.size);
}

function renderAnalyticsStrip(active, soon, expired, frozenCount) {
  const healthBox = document.getElementById('pgHealthChart');
  const pulseBox = document.getElementById('pgAttendancePulse');
  const crowdBox = document.getElementById('pgLiveCrowdBox');

  if (healthBox) {
    const total = Math.max(1, active + soon + expired + frozenCount);
    const pAct = Math.round((active / total) * 100);
    const pSoon = Math.round((soon / total) * 100);
    const pExp = Math.round((expired / total) * 100);
    const c1 = pAct;
    const c2 = c1 + pSoon;
    const c3 = c2 + pExp;
    healthBox.innerHTML = `
      <div class="flex items-center gap-4">
        <div class="relative w-20 h-20 shrink-0 rounded-full flex items-center justify-center"
             style="background: conic-gradient(#10b981 0% ${c1}%, #f59e0b ${c1}% ${c2}%, #f43f5e ${c2}% ${c3}%, #38bdf8 ${c3}% 100%);">
          <div class="w-14 h-14 rounded-full bg-slate-950 flex flex-col items-center justify-center">
            <span class="text-sm font-black text-white">${active + soon + expired + frozenCount}</span>
            <span class="text-[9px] text-slate-400">مشترك</span>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] flex-1">
          <div class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-emerald-400"></span><span class="text-slate-300">فعّال:</span><b class="text-white">${active}</b></div>
          <div class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-amber-400"></span><span class="text-slate-300">قريباً:</span><b class="text-white">${soon}</b></div>
          <div class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-rose-500"></span><span class="text-slate-300">منتهي:</span><b class="text-white">${expired}</b></div>
          <div class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-sky-400"></span><span class="text-slate-300">مجمّد:</span><b class="text-white">${frozenCount}</b></div>
        </div>
      </div>
    `;
  }

  if (pulseBox) {
    let attLog = [];
    try { attLog = JSON.parse(localStorage.getItem('pg_attendance_v1') || '[]'); } catch { attLog = []; }
    const days = [];
    const today = getTodayDateString();
    for (let i = 6; i >= 0; i--) {
      const d = addDaysToDate(today, -i);
      const fromLog = attLog.filter(a => a.date === d).length;
      const fromPlayers = players.filter(p => p.lastCheckIn === d).length;
      const count = Math.max(fromLog, fromPlayers);
      days.push({ d, label: (getArabicDayName(d) || '').slice(0, 3), count });
    }
    const maxVal = Math.max(1, ...days.map(x => x.count));
    pulseBox.innerHTML = `
      <div class="flex items-end justify-between gap-2 h-20 pt-2">
        ${days.map(x => {
          const pct = Math.max(10, Math.round((x.count / maxVal) * 100));
          const isToday = x.d === today;
          return `
            <div class="flex-1 flex flex-col items-center gap-1 h-full justify-end" title="${x.d}: ${x.count} حضور">
              <span class="text-[9px] font-bold ${isToday ? 'text-amber-300' : 'text-zinc-400'}">${x.count}</span>
              <div class="w-full max-w-[22px] rounded-t-md transition-all ${isToday ? 'bg-gradient-to-t from-amber-500 to-amber-300' : 'bg-zinc-700/80'}" style="height:${pct}%"></div>
              <span class="text-[9px] ${isToday ? 'text-white font-black' : 'text-zinc-500'}">${escapeHtml(x.label)}</span>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  if (crowdBox) {
    let crowd = { iron: 'medium', cardio: 'low' };
    try { crowd = Object.assign(crowd, JSON.parse(localStorage.getItem('pg_crowd_status_v1') || '{}')); } catch { /* ignore */ }
    const pill = (zone, val) => {
      const map = { low: ['هادئ', 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'], medium: ['متوسط', 'bg-amber-500/20 text-amber-300 border-amber-500/40'], high: ['مزدحم', 'bg-rose-500/20 text-rose-300 border-rose-500/40'] };
      const [lbl, cls] = map[val] || map.medium;
      return `<button type="button" onclick="pgCycleCrowd('${zone}')" class="px-2.5 py-1 rounded-lg border text-[11px] font-black transition ${cls}">${lbl}</button>`;
    };
    crowdBox.innerHTML = `
      <div class="space-y-2.5">
        <div class="pg-zone-card pg-zone-card--iron">
          <span class="text-xs font-black text-white"><i class="fa-solid fa-dumbbell text-amber-400 ml-1.5"></i>قسم الحديد</span>
          ${pill('iron', crowd.iron)}
        </div>
        <div class="pg-zone-card pg-zone-card--cardio">
          <span class="text-xs font-black text-white"><i class="fa-solid fa-heart-pulse text-rose-400 ml-1.5"></i>قسم الكارديو</span>
          ${pill('cardio', crowd.cardio)}
        </div>
      </div>
    `;
  }
}

window.pgCycleCrowd = function (zone) {
  let crowd = { iron: 'medium', cardio: 'low', updatedAt: '' };
  try { crowd = Object.assign(crowd, JSON.parse(localStorage.getItem('pg_crowd_status_v1') || '{}')); } catch { /* ignore */ }
  const order = ['low', 'medium', 'high'];
  const next = order[(order.indexOf(crowd[zone]) + 1) % order.length];
  crowd[zone] = next;
  crowd.updatedAt = new Date().toISOString();
  localStorage.setItem('pg_crowd_status_v1', JSON.stringify(crowd));
  updateDashboardStats();
  showToast('تم تحديث حالة الازدحام ✓', 'success');
};

function renderDailyFollowUp() {
  const list = document.getElementById('dailyFollowUpList');
  const count = document.getElementById('followUpCount');
  if (!list || !count) return;

  const frozenSet = getFrozenPlayerIdSet();
  const followUps = players
    .filter(player => !frozenSet.has(String(player.id)))
    .map(player => ({ player, subscription: getSubscriptionStatus(player.endDate) }))
    .filter(item => item.subscription.status === 'expired' || item.subscription.status === 'soon')
    .sort((a, b) => {
      const aPriority = a.subscription.status === 'expired' ? 0 : 1;
      const bPriority = b.subscription.status === 'expired' ? 0 : 1;
      if (aPriority !== bPriority) return aPriority - bPriority;
      return aPriority === 0
        ? b.subscription.diffDays - a.subscription.diffDays
        : a.subscription.diffDays - b.subscription.diffDays;
    });

  count.textContent = `${followUps.length.toLocaleString('ar-IQ')} يحتاج متابعة`;

  if (followUps.length === 0) {
    list.innerHTML = `
      <div class="daily-follow-up-empty">
        <span class="daily-follow-up-empty__icon"><i class="fa-solid fa-circle-check" aria-hidden="true"></i></span>
        <div>
          <p class="text-xs font-black text-emerald-300">كل الاشتراكات بحالة مستقرة</p>
          <p class="mt-1 text-[11px] text-slate-400">ستظهر هنا الاشتراكات المنتهية أو التي توشك على الانتهاء.</p>
        </div>
      </div>
    `;
    return;
  }

  const visibleFollowUps = followUps.slice(0, 5);
  list.innerHTML = visibleFollowUps.map(({ player, subscription }) => {
    const safeId = sanitizeId(player.id);
    const isExpired = subscription.status === 'expired';
    const safeName = escapeHtml(player.name || 'لاعب بدون اسم');
    const safeCode = escapeHtml(player.code || 'بدون كود');
    const safeEndDate = escapeHtml(player.endDate || '');

    return `
      <article class="daily-follow-up-item ${isExpired ? 'is-expired' : 'is-soon'}">
        <span class="daily-follow-up-item__icon" aria-hidden="true">
          <i class="fa-solid ${isExpired ? 'fa-triangle-exclamation' : 'fa-clock'}"></i>
        </span>
        <div class="min-w-0 flex-1">
          <p class="truncate text-xs font-black text-white">${safeName}</p>
          <p class="mt-1 text-[10px] font-semibold text-slate-400">
            <span dir="ltr">${safeCode}</span>
            <span class="mx-1.5 text-slate-600">•</span>
            <span>${escapeHtml(subscription.label)}</span>
            <span class="mx-1.5 text-slate-600">•</span>
            <span dir="ltr">${safeEndDate}</span>
          </p>
        </div>
        <button type="button" onclick="openRenewModal('${safeId}')" class="daily-follow-up-renew" aria-label="تجديد اشتراك ${safeName}">
          <i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i>
          <span>تجديد</span>
        </button>
      </article>
    `;
  }).join('');

  if (followUps.length > visibleFollowUps.length) {
    list.insertAdjacentHTML('beforeend', `
      <button type="button" onclick="setFilter('followup')" class="daily-follow-up-more">
        عرض ${(followUps.length - visibleFollowUps.length).toLocaleString('ar-IQ')} اشتراكات إضافية
        <i class="fa-solid fa-arrow-left mr-1" aria-hidden="true"></i>
      </button>
    `);
  }
}

function initialsAvatarHtml(name, sizeClass) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const initials = escapeHtml(words.map(w => w.charAt(0)).join('') || '؟');
  const hue = [...String(name || '')].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 0);
  return `<div class="pg-avatar ${sizeClass}" style="--hue:${hue}" aria-hidden="true">${initials}</div>`;
}

function planIconClass(planType) {
  const t = String(planType || '');
  if (t.includes('VIP')) return 'fa-crown';
  if (t.includes('كارديو') || t.includes('لياقة')) return 'fa-heart-pulse';
  if (t.includes('تدريب')) return 'fa-star';
  return 'fa-dumbbell';
}

function subscriptionProgressPct(player) {
  if (!isValidDateString(player.startDate) || !isValidDateString(player.endDate)) return 0;
  const toTime = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
  const total = toTime(player.endDate) - toTime(player.startDate);
  if (total <= 0) return 100;
  const used = toTime(getTodayDateString()) - toTime(player.startDate);
  return Math.round(Math.min(100, Math.max(0, (used / total) * 100)));
}

// ---------- Smart Progressive Rendering & Fast Search (200-1000+ Members) ----------
let lastFilteredPlayers = [];
let lastFrozenSetSnapshot = new Set();
let renderedPlayersCount = 0;
let playersRenderLimit = 0;
let playersSearchDebounceId = null;
let playersIntersectionObserver = null;

function getPlayersBatchSize() {
  return window.innerWidth < 768 ? 24 : 36;
}

window.pgGetFilteredPlayers = function () {
  return lastFilteredPlayers.slice();
};

window.debouncedRenderPlayers = function () {
  const q = (document.getElementById('searchInput')?.value || '').trim();
  const clearBtn = document.getElementById('clearSearchBtn');
  if (clearBtn) {
    clearBtn.classList.toggle('hidden', !q);
    clearBtn.classList.toggle('inline-flex', Boolean(q));
  }
  if (playersSearchDebounceId) clearTimeout(playersSearchDebounceId);
  playersSearchDebounceId = setTimeout(() => {
    playersSearchDebounceId = null;
    renderPlayers({ skipGlobalStats: true, resetLimit: true });
  }, 110);
};

window.clearPlayerSearch = function () {
  if (playersSearchDebounceId) {
    clearTimeout(playersSearchDebounceId);
    playersSearchDebounceId = null;
  }
  const inp = document.getElementById('searchInput');
  if (inp) inp.value = '';
  renderPlayers({ skipGlobalStats: true, resetLimit: true });
};

function buildPlayerCardHtml(player, frozenSet, today) {
  const safeId = sanitizeId(player.id);
  const sub = getSubscriptionStatus(player.endDate);
  const isFrozen = frozenSet.has(String(player.id));
  const avatarSrc = sanitizePhotoSource(player.photo);
  const hasDebt = Number(player.debtAmount) > 0;
  const checkedInToday = player.lastCheckIn === today;
  const endDayName = getArabicDayName(player.endDate);
  const cardStatus = isFrozen ? 'frozen' : sub.status;
  const pct = subscriptionProgressPct(player);
  const masked = typeof window.pgIsMoneyMasked === 'function' && window.pgIsMoneyMasked();
  const fmtVal = n => masked ? '••••• د.ع' : `${Number(n || 0).toLocaleString('en-US')} د.ع`;
  const shortPlan = String(player.planType || 'حديد عام').replace(/\s*\(.*?\)\s*/g, '').trim() || 'حديد عام';
  const dotCls = isFrozen ? 'pg-dot--sky' : sub.status === 'active' ? 'pg-dot--emerald' : sub.status === 'soon' ? 'pg-dot--amber' : 'pg-dot--rose';

  return `
    <article class="pg-player-card pg-status-${cardStatus}" data-player-id="${safeId}">
      <!-- الهوية والحالة في ترويسة واحدة أنيقة -->
      <div class="pg-player-card__top">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="pg-code-chip" dir="ltr">${escapeHtml(player.code || 'PG')}</span>
          <span class="pg-plan-chip truncate"><i class="fa-solid ${planIconClass(player.planType)} text-[10px]"></i>${escapeHtml(shortPlan)}</span>
        </div>
        <span class="${isFrozen ? 'pg-badge pg-badge--frozen' : sub.badgeClass}">
          <span class="pg-dot ${dotCls}"></span>
          <span>${isFrozen ? 'مجمّد' : escapeHtml(sub.label)}</span>
        </span>
      </div>

      <!-- بيانات اللاعب والصورة -->
      <div class="pg-player-card__identity cursor-pointer group" onclick="openPlayerProfileModal('${safeId}')" title="اضغط لفتح ملف اللاعب الكامل">
        <div class="relative shrink-0">
          ${avatarSrc === DEFAULT_AVATAR
            ? initialsAvatarHtml(player.name, 'pg-avatar--sm')
            : `<img src="${avatarSrc}" alt="${escapeHtml(player.name)}" loading="lazy" decoding="async" class="w-12 h-12 rounded-2xl object-cover ring-1 ring-white/15 group-hover:ring-amber-400/60 transition">`}
          ${checkedInToday ? `<span title="حاضر اليوم" class="w-4 h-4 rounded-full bg-emerald-500 text-zinc-950 text-[9px] flex items-center justify-center absolute -bottom-1 -left-1 ring-2 ring-[#111118] shadow"><i class="fa-solid fa-check"></i></span>` : ''}
        </div>
        <div class="min-w-0 flex-1">
          <h3 class="text-[15px] font-extrabold text-white group-hover:text-amber-300 transition truncate leading-snug">${escapeHtml(player.name)}</h3>
          <div class="flex items-center gap-2 mt-1 text-[11px] text-zinc-400" onclick="event.stopPropagation()">
            <a href="tel:${escapeHtml(player.phone)}" class="hover:text-white font-semibold tracking-wide" dir="ltr">${escapeHtml(player.phone)}</a>
            <span class="text-zinc-700">•</span>
            <span class="text-zinc-400 font-semibold" title="عدد التمارين"><i class="fa-solid fa-fire text-amber-400/80 text-[10px] ml-0.5"></i>${Number(player.attendanceCount || 0)}</span>
          </div>
        </div>
      </div>

      <!-- شريط الاشتراك والمالية المرتب -->
      <div class="pg-card-meta-box">
        <div class="flex items-center justify-between gap-2 text-xs">
          <div>
            <span class="block text-[10px] font-semibold text-zinc-500">الانتهاء · ${escapeHtml(endDayName)}</span>
            <span class="font-extrabold ${sub.status === 'expired' ? 'text-rose-400' : 'text-zinc-100'} mt-0.5 block" dir="ltr">${escapeHtml(player.endDate)}</span>
          </div>
          <div onclick="openFinanceModal('debts')" class="cursor-pointer text-left">
            <span class="block text-[10px] font-semibold ${hasDebt ? 'text-rose-400/85' : 'text-zinc-500'}">${hasDebt ? 'متبقي بذمته' : 'المدفوع'}</span>
            ${hasDebt
              ? `<span class="font-extrabold text-rose-400 mt-0.5 block">${fmtVal(player.debtAmount)}</span>`
              : `<span class="font-extrabold text-emerald-400 mt-0.5 block">${fmtVal(player.paidAmount)}</span>`}
          </div>
        </div>
        <div class="pg-progress pg-progress--${sub.status} mt-2"><span style="--p:${pct}%"></span></div>
      </div>

      <!-- أزرار الإجراءات المتجانسة والهادئة -->
      <div class="pg-card-actions-row">
        <button type="button" onclick="checkInPlayerToday('${safeId}')" class="pg-act-btn ${checkedInToday ? 'pg-act-btn--checked' : 'pg-act-btn--checkin'}" title="تسجيل حضور اليوم">
          <i class="fa-solid fa-check"></i>
          <span>${checkedInToday ? 'حاضر' : 'حضور'}</span>
        </button>
        <button type="button" onclick="openRenewModal('${safeId}')" class="pg-act-btn pg-act-btn--renew" title="تجديد الاشتراك">
          <i class="fa-solid fa-arrows-rotate"></i>
          <span>تجديد</span>
        </button>
        <button type="button" onclick="sendSubscriptionAlertById('${safeId}')" class="pg-act-btn pg-act-btn--icon hover:!text-emerald-400 hover:!border-emerald-500/35" title="مراسلة واتساب">
          <i class="fa-brands fa-whatsapp text-sm"></i>
        </button>
        <button type="button" onclick="openPlayerProfileModal('${safeId}')" class="pg-act-btn pg-act-btn--icon hover:!text-amber-300 hover:!border-amber-400/35" title="تفاصيل البطاقة والكورس والتعديل">
          <i class="fa-solid fa-ellipsis text-sm"></i>
        </button>
      </div>
    </article>
  `;
}

function buildPlayerCompactHtml(player, frozenSet, today) {
  const safeId = sanitizeId(player.id);
  const sub = getSubscriptionStatus(player.endDate);
  const isFrozen = frozenSet.has(String(player.id));
  const avatarSrc = sanitizePhotoSource(player.photo);
  const checkedInToday = player.lastCheckIn === today;
  const cardStatus = isFrozen ? 'frozen' : sub.status;
  return `
    <div class="pg-player-compact pg-status-${cardStatus}" data-player-id="${safeId}">
      <div class="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer" onclick="openPlayerProfileModal('${safeId}')">
        ${avatarSrc === DEFAULT_AVATAR
          ? initialsAvatarHtml(player.name, 'pg-avatar--sm')
          : `<img src="${avatarSrc}" alt="" loading="lazy" decoding="async" class="w-11 h-11 rounded-xl object-cover border border-amber-400/35 shrink-0">`}
        <div class="min-w-0">
          <p class="text-xs sm:text-sm font-black text-white truncate">${escapeHtml(player.name)}</p>
          <p class="text-[10px] text-zinc-400 truncate">
            <span class="text-amber-300 font-bold" dir="ltr">${escapeHtml(player.code || '')}</span> · ${isFrozen ? '❄️ مجمّد' : escapeHtml(sub.label)}
          </p>
        </div>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <button type="button" onclick="checkInPlayerToday('${safeId}')" class="pg-card-icon ${checkedInToday ? 'is-checked' : ''}" title="حضور اليوم"><i class="fa-solid fa-calendar-check"></i></button>
        <button type="button" onclick="openRenewModal('${safeId}')" class="pg-card-icon" title="تجديد"><i class="fa-solid fa-arrows-rotate text-amber-300"></i></button>
        <button type="button" onclick="sendSubscriptionAlertById('${safeId}')" class="pg-card-icon" title="واتساب"><i class="fa-brands fa-whatsapp text-emerald-400"></i></button>
      </div>
    </div>
  `;
}

function buildPlayerTableRowHtml(player, frozenSet) {
  const safeId = sanitizeId(player.id);
  const sub = getSubscriptionStatus(player.endDate);
  const isFrozen = frozenSet.has(String(player.id));
  const avatarSrc = sanitizePhotoSource(player.photo);

  return `
    <tr class="hover:bg-slate-900/60 transition" data-player-id="${safeId}">
      <td class="p-3">
        <div class="flex items-center gap-2.5 cursor-pointer" onclick="openPlayerProfileModal('${safeId}')">
          <img src="${avatarSrc}" loading="lazy" decoding="async" class="w-10 h-10 rounded-xl object-cover border border-cyan-500/40">
          <div>
            <div class="font-black text-white hover:text-amber-300">${escapeHtml(player.name)}</div>
            <div class="text-[11px] text-slate-400">${Number(player.age)} سنة · حضور ${Number(player.attendanceCount || 0)}</div>
          </div>
        </div>
      </td>
      <td class="p-3">
        <span class="text-[11px] font-bold text-cyan-400 block" dir="ltr">${escapeHtml(player.code || 'PG')}</span>
        <span class="text-[11px] text-slate-400">${escapeHtml(player.planType || 'حديد عام')}</span>
      </td>
      <td class="p-3 font-bold text-slate-200" dir="ltr">${escapeHtml(player.phone)}</td>
      <td class="p-3">
        <div class="text-slate-300">من: ${escapeHtml(player.startDate)} (${Number(player.durationMonths) === 0.5 ? 'نصف شهر' : Number(player.durationMonths) + ' شهر'})</div>
        <div class="font-bold text-amber-400">ينتهي: ${escapeHtml(player.endDate)}</div>
      </td>
      <td class="p-3">
        <div class="text-emerald-400 font-bold">${Number(player.paidAmount || 0).toLocaleString('en-US')} د.ع</div>
        ${Number(player.debtAmount) > 0 ? `<div class="text-rose-400 text-[11px] font-black">دين: ${Number(player.debtAmount).toLocaleString('en-US')}</div>` : ''}
      </td>
      <td class="p-3">
        <span class="${isFrozen ? 'pg-badge pg-badge--frozen' : sub.badgeClass}">${isFrozen ? '❄️ مجمّد' : escapeHtml(sub.label)}</span>
      </td>
      <td class="p-3">
        <div class="flex items-center justify-center gap-1.5">
          <button type="button" onclick="openPlayerProfileModal('${safeId}')" class="bg-amber-500/20 text-amber-300 p-2 rounded-lg" title="الملف الشامل"><i class="fa-solid fa-address-card"></i></button>
          <button onclick="sendSubscriptionAlertById('${safeId}')" class="bg-emerald-600 text-white p-2 rounded-lg" title="إشعار واتساب"><i class="fa-brands fa-whatsapp"></i></button>
          <button type="button" onclick="openRenewModal('${safeId}')" class="bg-cyan-500/20 text-cyan-300 p-2 rounded-lg" title="تجديد"><i class="fa-solid fa-arrows-rotate"></i></button>
          <button type="button" onclick="openIdCardModal('${safeId}')" class="bg-purple-500/20 text-purple-300 p-2 rounded-lg" title="بطاقة العضوية"><i class="fa-solid fa-id-card"></i></button>
          <button type="button" onclick="openPlayerCourseModal('${safeId}')" class="bg-blue-500/20 text-blue-300 p-2 rounded-lg" title="ملف الكورس"><i class="fa-solid fa-notes-medical"></i></button>
          <button type="button" onclick="openEditModal('${safeId}')" class="bg-slate-800 text-slate-300 p-2 rounded-lg" title="تعديل"><i class="fa-solid fa-pen-to-square"></i></button>
          <button type="button" onclick="deletePlayer('${safeId}')" class="bg-rose-500/20 text-rose-400 p-2 rounded-lg" title="حذف"><i class="fa-solid fa-trash-can"></i></button>
        </div>
      </td>
    </tr>
  `;
}

function getActivePlayersContainer() {
  if (currentViewMode === 'compact') return document.getElementById('playersCompactList');
  if (currentViewMode === 'table') return document.getElementById('playersTableBody');
  return document.getElementById('playersGrid');
}

function buildPlayersSliceHtml(slice, frozenSet, today) {
  if (currentViewMode === 'compact') {
    return slice.map(p => buildPlayerCompactHtml(p, frozenSet, today)).join('');
  }
  if (currentViewMode === 'table') {
    return slice.map(p => buildPlayerTableRowHtml(p, frozenSet)).join('');
  }
  return slice.map(p => buildPlayerCardHtml(p, frozenSet, today)).join('');
}

function ensurePlayersLoadObserver() {
  const wrap = document.getElementById('pgPlayersLoadMoreWrap');
  if (!wrap || !('IntersectionObserver' in window)) return;
  if (!playersIntersectionObserver) {
    playersIntersectionObserver = new IntersectionObserver(entries => {
      for (let i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting && renderedPlayersCount < lastFilteredPlayers.length) {
          window.pgLoadMorePlayers(false);
          break;
        }
      }
    }, { rootMargin: '420px 0px' });
  }
  playersIntersectionObserver.disconnect();
  if (renderedPlayersCount < lastFilteredPlayers.length) {
    playersIntersectionObserver.observe(wrap);
  }
}

function updatePlayersLoadMoreBar() {
  const wrap = document.getElementById('pgPlayersLoadMoreWrap');
  const countLabel = document.getElementById('playersCountLabel');
  const totalFiltered = lastFilteredPlayers.length;

  if (countLabel) {
    countLabel.textContent = totalFiltered > renderedPlayersCount
      ? `معروض ${renderedPlayersCount} من ${totalFiltered} مطابق (الإجمالي ${players.length})`
      : `عرض ${totalFiltered} من ${players.length} مشترك`;
  }

  if (!wrap) return;
  const remaining = totalFiltered - renderedPlayersCount;
  if (remaining <= 0) {
    wrap.classList.add('hidden');
    wrap.innerHTML = '';
    if (playersIntersectionObserver) playersIntersectionObserver.disconnect();
    return;
  }

  const batch = Math.min(remaining, getPlayersBatchSize());
  const pct = Math.max(6, Math.round((renderedPlayersCount / Math.max(1, totalFiltered)) * 100));
  wrap.classList.remove('hidden');
  wrap.innerHTML = `
    <div class="flex items-center gap-3 min-w-0 flex-1">
      <div class="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0 text-xs">
        <i class="fa-solid fa-bolt"></i>
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex items-center justify-between text-[11px] font-bold mb-1">
          <span class="text-zinc-300 truncate">تحميل تدريجي ذكي · معروض <b class="text-amber-300">${renderedPlayersCount}</b> من <b class="text-white">${totalFiltered}</b></span>
          <span class="text-zinc-400 tabular-nums mr-2">${pct}%</span>
        </div>
        <div class="pg-progress"><span style="--p:${pct}%"></span></div>
      </div>
    </div>
    <div class="flex items-center gap-1.5 shrink-0">
      <button type="button" onclick="pgLoadMorePlayers(false)" class="rounded-xl gold-gradient px-3.5 py-2 text-xs font-black">
        عرض المزيد (+${batch})
      </button>
      ${remaining > batch ? `
        <button type="button" onclick="pgLoadMorePlayers(true)" class="rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 px-3 py-2 text-xs font-bold">
          عرض الكل (${totalFiltered})
        </button>
      ` : ''}
    </div>
  `;
  ensurePlayersLoadObserver();
}

window.pgLoadMorePlayers = function (loadAll = false) {
  const total = lastFilteredPlayers.length;
  if (renderedPlayersCount >= total) {
    updatePlayersLoadMoreBar();
    return;
  }
  const container = getActivePlayersContainer();
  if (!container) return;

  const step = loadAll ? total : getPlayersBatchSize();
  const nextCount = Math.min(total, renderedPlayersCount + step);
  const nextSlice = lastFilteredPlayers.slice(renderedPlayersCount, nextCount);
  const today = getTodayDateString();

  container.insertAdjacentHTML('beforeend', buildPlayersSliceHtml(nextSlice, lastFrozenSetSnapshot, today));
  renderedPlayersCount = nextCount;
  playersRenderLimit = Math.max(playersRenderLimit, renderedPlayersCount);

  updatePlayersLoadMoreBar();
  if (typeof window.pgDecorateBulkCheckboxes === 'function') {
    window.pgDecorateBulkCheckboxes();
  }
};

function renderPlayers(options) {
  const opts = options && typeof options === 'object' ? options : {};
  if (!opts.skipGlobalStats) {
    updateDashboardStats();
    renderDailyFollowUp();
  }

  const searchQuery = (document.getElementById('searchInput')?.value || '').trim().toLowerCase();
  const clearBtn = document.getElementById('clearSearchBtn');
  if (clearBtn) {
    clearBtn.classList.toggle('hidden', !searchQuery);
    clearBtn.classList.toggle('inline-flex', Boolean(searchQuery));
  }

  const planFilter = (document.getElementById('planFilterSelect')?.value) || 'all';
  const sortMode = (document.getElementById('sortSelect')?.value) || 'newest';
  const grid = document.getElementById('playersGrid');
  const compactBox = document.getElementById('playersCompactList');
  const tableBody = document.getElementById('playersTableBody');
  if (!grid || !tableBody) return;

  const frozenSet = getFrozenPlayerIdSet();
  lastFrozenSetSnapshot = frozenSet;

  const filtered = [];
  for (let i = 0; i < players.length; i++) {
    const player = players[i];
    if (planFilter !== 'all' && !String(player.planType || '').includes(planFilter)) continue;

    if (searchQuery) {
      const nameHit = String(player.name || '').toLowerCase().includes(searchQuery);
      const phoneHit = !nameHit && String(player.phone || '').includes(searchQuery);
      const codeHit = !nameHit && !phoneHit && Boolean(player.code && player.code.toLowerCase().includes(searchQuery));
      if (!nameHit && !phoneHit && !codeHit) continue;
    }

    const isFrozen = frozenSet.has(String(player.id));
    if (currentFilter !== 'all') {
      if (currentFilter === 'frozen') {
        if (!isFrozen) continue;
      } else if (currentFilter === 'debt') {
        if (!(Number(player.debtAmount) > 0)) continue;
      } else {
        if (isFrozen) continue;
        const { status } = getSubscriptionStatus(player.endDate);
        if (currentFilter === 'followup') {
          if (status !== 'soon' && status !== 'expired') continue;
        } else if (status !== currentFilter) {
          continue;
        }
      }
    }

    filtered.push(player);
  }

  filtered.sort((a, b) => {
    if (sortMode === 'expiry_asc') return String(a.endDate || '').localeCompare(String(b.endDate || ''));
    if (sortMode === 'attendance_desc') return (Number(b.attendanceCount) || 0) - (Number(a.attendanceCount) || 0);
    if (sortMode === 'name_asc') return String(a.name || '').localeCompare(String(b.name || ''), 'ar');
    if (sortMode === 'debt_desc') return (Number(b.debtAmount) || 0) - (Number(a.debtAmount) || 0);
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });

  lastFilteredPlayers = filtered;

  // Clear inactive containers so hidden DOM doesn't bloat memory
  if (currentViewMode !== 'cards') grid.innerHTML = '';
  if (compactBox && currentViewMode !== 'compact') compactBox.innerHTML = '';
  if (currentViewMode !== 'table') tableBody.innerHTML = '';

  if (filtered.length === 0) {
    renderedPlayersCount = 0;
    updatePlayersLoadMoreBar();
    const hasPlayers = players.length > 0;
    const emptyTitle = hasPlayers ? 'ما لقينا لاعبين مطابقين' : 'ابدأ بإضافة أول لاعب';
    const emptyDescription = hasPlayers
      ? 'جرّب تغيير البحث أو الفلتر حتى تظهر النتائج.'
      : 'سجّل بيانات اللاعب واشتراكه حتى تبدأ بمتابعة النادي.';
    const emptyAction = hasPlayers
      ? `<button type="button" onclick="document.getElementById('searchInput').value=''; if(document.getElementById('planFilterSelect')) document.getElementById('planFilterSelect').value='all'; setFilter('all');" class="gold-gradient mt-4 inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-black"><i class="fa-solid fa-filter-circle-xmark" aria-hidden="true"></i>مسح البحث والفلاتر</button>`
      : `<button type="button" onclick="openAddModal()" class="gold-gradient mt-4 inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-black"><i class="fa-solid fa-user-plus" aria-hidden="true"></i>إضافة أول لاعب</button>`;
    const emptyCardHtml = `
      <div class="col-span-full card-bg rounded-3xl p-10 sm:p-12 text-center border border-dashed border-slate-700">
        <div class="w-16 h-16 rounded-2xl bg-slate-800/80 text-cyan-400 flex items-center justify-center text-3xl mx-auto mb-4">
          <i class="fa-solid ${hasPlayers ? 'fa-filter-circle-xmark' : 'fa-user-plus'}"></i>
        </div>
        <h3 class="text-lg font-black text-white mb-1">${emptyTitle}</h3>
        <p class="text-xs text-slate-400">${emptyDescription}</p>
        ${emptyAction}
      </div>
    `;
    if (currentViewMode === 'table') {
      tableBody.innerHTML = `<tr><td colspan="7" class="p-8 text-center text-slate-400"><p class="font-bold">${emptyTitle}</p><p class="mt-1 text-xs">${emptyDescription}</p>${emptyAction}</td></tr>`;
    } else if (currentViewMode === 'compact' && compactBox) {
      compactBox.innerHTML = emptyCardHtml;
    } else {
      grid.innerHTML = emptyCardHtml;
    }
    if (!opts.skipGlobalStats && typeof window.pgRefreshMainStudio === 'function') {
      window.pgRefreshMainStudio();
    }
    return;
  }

  const batchSize = getPlayersBatchSize();
  if (opts.resetLimit || !playersRenderLimit) {
    playersRenderLimit = batchSize;
  }
  const initialCount = Math.min(filtered.length, Math.max(batchSize, playersRenderLimit));
  const initialSlice = filtered.slice(0, initialCount);
  const today = getTodayDateString();
  const activeContainer = getActivePlayersContainer();
  if (activeContainer) {
    activeContainer.innerHTML = buildPlayersSliceHtml(initialSlice, frozenSet, today);
  }
  renderedPlayersCount = initialCount;
  updatePlayersLoadMoreBar();

  if (!opts.skipGlobalStats && typeof window.pgRefreshMainStudio === 'function') {
    window.pgRefreshMainStudio();
  } else if (typeof window.pgDecorateBulkCheckboxes === 'function') {
    window.pgDecorateBulkCheckboxes();
  }
}

// ---------- 360° Player Profile Modal ----------
window.openPlayerProfileModal = function (playerId) {
  const player = players.find(p => p.id === playerId);
  if (!player) return;

  let modal = document.getElementById('pgPlayerProfileModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'pgPlayerProfileModal';
    modal.className = 'fixed inset-0 modal-backdrop z-[85] hidden flex items-center justify-center p-4 overflow-y-auto';
    modal.addEventListener('click', e => { if (e.target === modal) closePlayerProfileModal(); });
    document.body.appendChild(modal);
  }

  const safeId = sanitizeId(player.id);
  const sub = getSubscriptionStatus(player.endDate);
  const isFrozen = getFrozenPlayerIdSet().has(String(player.id));
  const avatarSrc = sanitizePhotoSource(player.photo);
  const checkedInToday = player.lastCheckIn === getTodayDateString();
  const pct = subscriptionProgressPct(player);

  let attLogs = [];
  try {
    attLogs = JSON.parse(localStorage.getItem('pg_attendance_v1') || '[]')
      .filter(a => String(a.playerId) === String(player.id))
      .slice(0, 8);
  } catch { attLogs = []; }

  const renewals = Array.isArray(financeLedger?.renewals)
    ? financeLedger.renewals.filter(r => String(r.playerId) === String(player.id)).slice(0, 5)
    : [];

  const debts = Array.isArray(financeLedger?.debtEntries)
    ? financeLedger.debtEntries.filter(d => String(d.playerId) === String(player.id)).slice(0, 5)
    : [];

  modal.innerHTML = `
    <div class="card-bg w-full max-w-2xl rounded-3xl p-5 sm:p-6 border border-amber-500/30 shadow-2xl max-h-[92dvh] overflow-y-auto space-y-4">
      <div class="flex items-start justify-between gap-3 border-b border-zinc-800 pb-3">
        <div class="flex items-center gap-3.5 min-w-0">
          ${avatarSrc === DEFAULT_AVATAR
            ? initialsAvatarHtml(player.name, 'pg-avatar--lg')
            : `<img src="${avatarSrc}" alt="" class="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border-2 border-amber-400/50 shrink-0">`}
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-[10px] font-black px-2 py-0.5 rounded-lg bg-zinc-900 text-amber-300 border border-amber-400/30" dir="ltr">${escapeHtml(player.code || 'PG')}</span>
              <span class="${isFrozen ? 'pg-badge pg-badge--frozen' : sub.badgeClass}">${isFrozen ? '❄️ اشتراك مجمّد' : escapeHtml(sub.label)}</span>
            </div>
            <h3 class="text-lg sm:text-xl font-black text-white mt-1 truncate">${escapeHtml(player.name)}</h3>
            <p class="text-xs font-bold text-cyan-300 mt-0.5">${escapeHtml(player.planType || 'حديد عام')} · ${Number(player.age)} سنة</p>
            <a href="tel:${escapeHtml(player.phone)}" class="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-300 hover:text-amber-300 mt-1" dir="ltr">
              <i class="fa-solid fa-phone text-[10px] text-emerald-400"></i>${escapeHtml(player.phone)}
            </a>
          </div>
        </div>
        <button type="button" onclick="closePlayerProfileModal()" class="w-10 h-10 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center shrink-0">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
        <div class="rounded-2xl bg-zinc-900/90 border border-zinc-800 p-3">
          <span class="block text-[10px] font-bold text-zinc-400">إجمالي المدفوع</span>
          <strong class="text-sm font-black text-emerald-400 mt-1 block">${Number(player.paidAmount || 0).toLocaleString('en-US')} د.ع</strong>
        </div>
        <div class="rounded-2xl bg-zinc-900/90 border border-zinc-800 p-3">
          <span class="block text-[10px] font-bold text-zinc-400">الدين المتبقي</span>
          <strong class="text-sm font-black ${Number(player.debtAmount) > 0 ? 'text-rose-400' : 'text-zinc-300'} mt-1 block">${Number(player.debtAmount || 0).toLocaleString('en-US')} د.ع</strong>
        </div>
        <div class="rounded-2xl bg-zinc-900/90 border border-zinc-800 p-3">
          <span class="block text-[10px] font-bold text-zinc-400">إجمالي الحضور</span>
          <strong class="text-sm font-black text-amber-300 mt-1 block">${Number(player.attendanceCount || 0)} تمرين</strong>
        </div>
        <div class="rounded-2xl bg-zinc-900/90 border border-zinc-800 p-3">
          <span class="block text-[10px] font-bold text-zinc-400">آخر حضور</span>
          <strong class="text-xs font-black text-cyan-300 mt-1.5 block" dir="ltr">${escapeHtml(player.lastCheckIn || 'لم يحضر بعد')}</strong>
        </div>
      </div>

      <div class="rounded-2xl bg-zinc-950/80 border border-zinc-800 p-3.5 space-y-2">
        <div class="flex items-center justify-between text-xs font-bold">
          <span class="text-zinc-400">من <b class="text-white" dir="ltr">${escapeHtml(player.startDate)}</b> إلى <b class="text-amber-300" dir="ltr">${escapeHtml(player.endDate)}</b></span>
          <span class="text-amber-300 font-black">${pct}% منقضي</span>
        </div>
        <div class="pg-progress pg-progress--${sub.status}"><span style="--p:${pct}%"></span></div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div class="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
          <h4 class="text-xs font-black text-emerald-400 mb-2 flex items-center gap-1.5"><i class="fa-solid fa-calendar-check"></i> آخر تسجيلات الحضور</h4>
          <div class="space-y-1.5 max-h-36 overflow-y-auto text-xs">
            ${attLogs.length ? attLogs.map(a => `
              <div class="flex items-center justify-between rounded-lg bg-zinc-950 px-2.5 py-1.5 border border-zinc-800/80">
                <span class="font-bold text-zinc-200" dir="ltr">${escapeHtml(a.date)}</span>
                <span class="text-[11px] text-emerald-300">${escapeHtml(a.time || '')}</span>
              </div>`).join('') : '<p class="text-zinc-500 text-center py-3">لا توجد سجلات حضور مسجلة بعد</p>'}
          </div>
        </div>

        <div class="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
          <h4 class="text-xs font-black text-amber-300 mb-2 flex items-center gap-1.5"><i class="fa-solid fa-clock-rotate-left"></i> سجل التجديدات والذمم</h4>
          <div class="space-y-1.5 max-h-36 overflow-y-auto text-xs">
            ${renewals.map(r => `
              <div class="flex items-center justify-between rounded-lg bg-zinc-950 px-2.5 py-1.5 border border-zinc-800/80">
                <span class="text-emerald-300 font-bold">تجديد (${Number(r.durationMonths)} شهر)</span>
                <span class="text-zinc-300 font-black">${Number(r.paidAmount || 0).toLocaleString('en-US')} د.ع</span>
              </div>`).join('')}
            ${debts.map(d => `
              <div class="flex items-center justify-between rounded-lg bg-zinc-950 px-2.5 py-1.5 border border-rose-500/25">
                <span class="text-rose-300 truncate max-w-[140px]">${escapeHtml(d.description || 'دين')}</span>
                <span class="text-rose-400 font-black">${Number(d.amount || 0).toLocaleString('en-US')} د.ع</span>
              </div>`).join('')}
            ${(!renewals.length && !debts.length) ? '<p class="text-zinc-500 text-center py-3">لا توجد تجديدات أو ديون إضافية</p>' : ''}
          </div>
        </div>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-zinc-800">
        <button type="button" onclick="checkInPlayerToday('${safeId}'); openPlayerProfileModal('${safeId}');" class="rounded-xl ${checkedInToday ? 'bg-emerald-950/60 border border-emerald-500/40 text-emerald-300' : 'bg-emerald-600 hover:bg-emerald-500 text-white'} py-2.5 px-3 text-xs font-black flex items-center justify-center gap-1.5">
          <i class="fa-solid fa-calendar-check"></i><span>${checkedInToday ? 'حاضر اليوم ✓' : 'تسجيل حضور'}</span>
        </button>
        <button type="button" onclick="closePlayerProfileModal(); openRenewModal('${safeId}');" class="rounded-xl gold-gradient py-2.5 px-3 text-xs font-black flex items-center justify-center gap-1.5">
          <i class="fa-solid fa-arrows-rotate"></i><span>تجديد اشتراك</span>
        </button>
        <button type="button" onclick="sendSubscriptionAlertById('${safeId}')" class="rounded-xl bg-zinc-800 hover:bg-zinc-700 text-emerald-300 py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5">
          <i class="fa-brands fa-whatsapp"></i><span>تنبيه واتساب</span>
        </button>
        <button type="button" onclick="closePlayerProfileModal(); openIdCardModal('${safeId}');" class="rounded-xl bg-zinc-800 hover:bg-zinc-700 text-cyan-300 py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5">
          <i class="fa-solid fa-id-card"></i><span>بطاقة VIP</span>
        </button>
        <button type="button" onclick="openMemberDigitalPortal('${safeId}')" class="rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-300 py-2.5 px-3 text-xs font-black flex items-center justify-center gap-1.5">
          <i class="fa-solid fa-qrcode"></i><span>بوابة اللاعب 🪪</span>
        </button>
        <button type="button" onclick="sendMemberDigitalPortalWhatsApp('${safeId}')" class="rounded-xl bg-zinc-800 hover:bg-zinc-700 text-emerald-300 py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5">
          <i class="fa-solid fa-paper-plane"></i><span>إرسال رابط البطاقة</span>
        </button>
        <button type="button" onclick="closePlayerProfileModal(); openPlayerCourseModal('${safeId}');" class="rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sky-300 py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5">
          <i class="fa-solid fa-notes-medical"></i><span>ملف الكورس</span>
        </button>
        <button type="button" onclick="sendPlayerCourseWhatsApp('${safeId}')" class="rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-300 py-2.5 px-3 text-xs font-black flex items-center justify-center gap-1.5">
          <i class="fa-brands fa-whatsapp"></i><span>إرسال الكورس واتساب</span>
        </button>
        <button type="button" onclick="closePlayerProfileModal(); openEditModal('${safeId}');" class="rounded-xl bg-zinc-800 hover:bg-zinc-700 text-amber-300 py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5">
          <i class="fa-solid fa-pen-to-square"></i><span>تعديل البيانات</span>
        </button>
        <button type="button" onclick="closePlayerProfileModal(); deletePlayer('${safeId}');" class="col-span-2 sm:col-span-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5">
          <i class="fa-solid fa-trash-can"></i><span>حذف المشترك</span>
        </button>
      </div>
    </div>
  `;

  modal.classList.remove('hidden');
};

window.closePlayerProfileModal = function () {
  const modal = document.getElementById('pgPlayerProfileModal');
  if (modal) modal.classList.add('hidden');
};

// ---------- Global Command Palette (Ctrl+K / Quick Launcher) ----------
const PG_QUICK_COMMANDS = [
  { label: 'تسجيل مشترك جديد', sub: 'إضافة لاعب وتحديد الاشتراك والوصل', icon: 'fa-user-plus', color: 'text-amber-400', run: () => openAddModal() },
  { label: 'الحضور والانصراف (QR / كود)', sub: 'مسح باركود العضوية أو إدخال الكود', icon: 'fa-qrcode', color: 'text-emerald-400', run: () => window.pgOpenAttendance?.() },
  { label: 'إدارة متجر القاعة الفرعي', sub: 'المنتجات، الحجوزات، العروض وباركود المتجر', icon: 'fa-store', color: 'text-amber-300', run: () => window.openStoreAdmin?.() },
  { label: 'فتح واجهة المتجر للزبائن', sub: 'معاينة المتجر العام وسلة الحجز', icon: 'fa-bag-shopping', color: 'text-emerald-300', run: () => window.open('store.html', '_blank', 'noopener') },
  { label: 'المخزن والمبيعات اليومية', sub: 'إدارة الكميات، الأسعار، والبيع المباشر', icon: 'fa-boxes-stacked', color: 'text-sky-400', run: () => window.pgOpenInventory?.() },
  { label: 'مركز إشعارات الواتساب الذكي', sub: 'المنتهية، القريبة، الديون، والغائبون', icon: 'fa-brands fa-whatsapp', color: 'text-emerald-400', run: () => window.openSmartWhatsAppCenter?.('soon') },
  { label: 'الوصولات والفواتير', sub: 'طباعة ومراجعة الوصولات الرسمية', icon: 'fa-receipt', color: 'text-cyan-300', run: () => window.openReceiptsModal?.() },
  { label: 'ديون ومدفوعات اللاعبين', sub: 'تسديد الذمم ومتابعة المبالغ المتبقية', icon: 'fa-hand-holding-dollar', color: 'text-rose-400', run: () => openFinanceModal('debts') },
  { label: 'الأرباح والمصاريف', sub: 'التدفق النقدي وصافي الربح', icon: 'fa-chart-line', color: 'text-purple-400', captainOnly: true, run: () => openFinanceModal('profits') },
  { label: 'المحاسب الذكي وإغلاق الصندوق', sub: 'تقارير مالية وأرشفة شهرية', icon: 'fa-calculator', color: 'text-amber-400', captainOnly: true, run: () => window.openSmartAccountingModal?.() },
  { label: 'تجميد الاشتراكات', sub: 'إيقاف مؤقت وتمديد تلقائي للاعبين', icon: 'fa-snowflake', color: 'text-sky-300', run: () => window.openFreezeModal?.() },
  { label: 'التقويم الذكي وحاسبة التواريخ', sub: 'مواعيد الاستحقاق وحساب الاشتراكات', icon: 'fa-calendar-days', color: 'text-cyan-400', run: () => openSmartCalendarModal() },
  { label: 'حاسبات الحديد والدايت (1RM / BMR)', sub: 'حاسبة السعرات والأوزان للاعبين', icon: 'fa-dumbbell', color: 'text-amber-300', run: () => window.openSmartGymToolsModal?.() },
  { label: 'بوابة اللاعبين وبطاقة العضوية (card.html)', sub: 'فتح واجهة بطاقة اللاعب الرقمية ومؤشر الازدحام', icon: 'fa-id-card', color: 'text-emerald-400', run: () => window.open('card.html', '_blank', 'noopener') },
  { label: 'إدارة رموز الحماية وقفل النظام', sub: 'تحديث رمز الكابتن والمشرف أو قفل الجلسة', icon: 'fa-shield-halved', color: 'text-rose-400', run: () => window.pgOpenSecurityRoleModal?.() },
  { label: 'فحص تحديثات التطبيق (PWA)', sub: 'التحقق الفوري من وجود إصدار جديد للمنظومة', icon: 'fa-rotate', color: 'text-amber-300', run: () => window.pgCheckForAppUpdate?.(true) },
  { label: 'مزامنة سحابية فورية', sub: 'تحديث البيانات مع قاعدة بيانات Supabase', icon: 'fa-cloud-arrow-up', color: 'text-sky-400', run: () => window.pgCloudSyncNow?.() }
];

window.openCommandPalette = function () {
  let modal = document.getElementById('pgCmdPaletteModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'pgCmdPaletteModal';
    modal.className = 'fixed inset-0 modal-backdrop z-[96] hidden flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto';
    modal.addEventListener('click', e => { if (e.target === modal) closeCommandPalette(); });
    document.body.appendChild(modal);
  }

  modal.innerHTML = `
    <div class="card-bg w-full max-w-xl rounded-3xl p-4 sm:p-5 border border-amber-500/35 shadow-2xl space-y-3 sm:my-auto">
      <div class="relative flex items-center">
        <i class="fa-solid fa-magnifying-glass text-amber-400 absolute right-3.5 pointer-events-none"></i>
        <input id="pgCmdInput" type="text" oninput="renderCommandPaletteResults(this.value)" placeholder="ابحث عن لاعب (اسم / كود / هاتف) أو أداة سريعة..." class="w-full rounded-2xl border border-zinc-700 bg-zinc-950 pr-10 pl-16 py-3 text-sm text-white focus:border-amber-400 focus:outline-none">
        <button type="button" onclick="closeCommandPalette()" class="absolute left-2.5 rounded-lg bg-zinc-800 px-2.5 py-1 text-[11px] font-bold text-zinc-300">ESC</button>
      </div>
      <div id="pgCmdResults" class="max-h-[62dvh] overflow-y-auto space-y-2 pr-0.5"></div>
    </div>
  `;

  modal.classList.remove('hidden');
  renderCommandPaletteResults('');
  setTimeout(() => document.getElementById('pgCmdInput')?.focus(), 40);
};

window.closeCommandPalette = function () {
  const modal = document.getElementById('pgCmdPaletteModal');
  if (modal) modal.classList.add('hidden');
};

window.runQuickCommandIndex = function (idx) {
  const cmd = PG_QUICK_COMMANDS[idx];
  closeCommandPalette();
  if (cmd && typeof cmd.run === 'function') cmd.run();
};

window.renderCommandPaletteResults = function (rawQuery) {
  const box = document.getElementById('pgCmdResults');
  if (!box) return;
  const q = String(rawQuery || '').trim().toLowerCase();
  const isMgr = !window.pgAuth || window.pgAuth.isManager();

  const matchedCmds = PG_QUICK_COMMANDS
    .map((c, idx) => ({ ...c, idx }))
    .filter(c => (!c.captainOnly || isMgr) && (!q || c.label.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q)));

  const matchedPlayers = q
    ? players.filter(p =>
        p.name.toLowerCase().includes(q) ||
        p.phone.includes(q) ||
        (p.code && p.code.toLowerCase().includes(q))
      ).slice(0, 6)
    : players.slice(0, 4);

  let html = '';

  if (matchedPlayers.length) {
    html += `<p class="text-[10px] font-black text-amber-400 px-1 pt-1">${q ? 'المشتركون المطابقون' : 'أحدث المشتركين'}</p>`;
    html += matchedPlayers.map(p => {
      const safeId = sanitizeId(p.id);
      const sub = getSubscriptionStatus(p.endDate);
      return `
        <div class="flex items-center justify-between gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/85 p-2.5 hover:border-amber-500/35 transition">
          <div class="min-w-0 flex-1 cursor-pointer" onclick="closeCommandPalette(); openPlayerProfileModal('${safeId}');">
            <p class="text-xs font-black text-white truncate">${escapeHtml(p.name)} <span class="text-[10px] text-cyan-300 font-bold" dir="ltr">(${escapeHtml(p.code || '')})</span></p>
            <p class="text-[10px] text-zinc-400 truncate">${escapeHtml(sub.label)} · <span dir="ltr">${escapeHtml(p.phone)}</span></p>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" onclick="checkInPlayerToday('${safeId}'); closeCommandPalette();" class="rounded-lg bg-emerald-600/25 border border-emerald-500/40 px-2.5 py-1 text-[10px] font-black text-emerald-300">حضور ✓</button>
            <button type="button" onclick="closeCommandPalette(); openRenewModal('${safeId}');" class="rounded-lg bg-amber-500/20 border border-amber-500/40 px-2.5 py-1 text-[10px] font-black text-amber-300">تجديد</button>
          </div>
        </div>
      `;
    }).join('');
  }

  if (matchedCmds.length) {
    html += `<p class="text-[10px] font-black text-zinc-400 px-1 pt-1">الأدوات والأوامر السريعة</p>`;
    html += `<div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">` + matchedCmds.map(c => `
      <button type="button" onclick="runQuickCommandIndex(${c.idx})" class="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/75 hover:border-amber-500/40 hover:bg-zinc-900 p-2.5 text-right transition">
        <div class="w-8 h-8 rounded-lg bg-zinc-950 border border-zinc-800 flex items-center justify-center shrink-0 ${c.color}">
          <i class="${c.icon.includes('fa-brands') ? c.icon : 'fa-solid ' + c.icon} text-xs"></i>
        </div>
        <div class="min-w-0">
          <p class="text-xs font-black text-white truncate">${escapeHtml(c.label)}</p>
          <p class="text-[10px] text-zinc-400 truncate">${escapeHtml(c.sub)}</p>
        </div>
      </button>
    `).join('') + `</div>`;
  }

  if (!html) {
    html = `<p class="py-8 text-center text-xs text-zinc-500">لا توجد نتائج مطابقة لـ "${escapeHtml(rawQuery)}"</p>`;
  }

  box.innerHTML = html;
};

document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    if (document.documentElement.classList.contains('pg-auth-locked')) return;
    event.preventDefault();
    window.openCommandPalette();
    return;
  }
  if (event.key === 'Escape') {
    window.closeCommandPalette?.();
    window.closePlayerProfileModal?.();
  }
});

// ---------- Settings, Export & Import ----------
function openSettingsModal() {
  const { botToken, chatId } = getTelegramSettings();
  const btEl = document.getElementById('botTokenInput');
  const ciEl = document.getElementById('chatIdInput');
  if (btEl) btEl.value = botToken;
  if (ciEl) ciEl.value = chatId;
  updateSecurityPinStatus();
  document.getElementById('settingsModal').classList.remove('hidden');
}

function closeSettingsModal() {
  document.getElementById('settingsModal').classList.add('hidden');
}

function exportDatabase() {
  const backupData = {
    schemaVersion: SCHEMA_VERSION,
    gymProfile,
    financeLedger,
    exportedAt: new Date().toISOString(),
    players,
    advanced: {
      attendance: JSON.parse(localStorage.getItem('pg_attendance_v1') || '[]'),
      inventory: JSON.parse(localStorage.getItem('pg_inventory_v1') || '[]'),
      sales: JSON.parse(localStorage.getItem('pg_sales_v1') || '[]'),
      trainers: JSON.parse(localStorage.getItem('pg_trainers_v1') || '[]'),
      closes: JSON.parse(localStorage.getItem('pg_daily_closes_v1') || '[]')
    }
  };

  const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `power_gym_backup_${getTodayDateString()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  logActivity('تحميل نسخة احتياطية محلية JSON');
  showToast('تم تحميل النسخة الاحتياطية لقاعدة البيانات بنجاح 💾', 'success');
}

function importDatabase(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function (e) {
    try {
      let rawText = String(e.target.result || '');
      const embeddedMatch = rawText.match(/<script id="power_gym_backup_json" type="application\/json">([\s\S]*?)<\/script>/i);
      if (embeddedMatch && embeddedMatch[1]) rawText = embeddedMatch[1];

      const imported = JSON.parse(rawText);
      const rawPlayers = Array.isArray(imported) ? imported : imported.players;
      if (!Array.isArray(rawPlayers)) {
        showToast('ملف النسخة الاحتياطية غير صالح!', 'error');
        return;
      }

      if (imported.gymProfile && typeof imported.gymProfile === 'object') {
        gymProfile = { ...gymProfile, ...imported.gymProfile };
        localStorage.setItem(STORAGE_KEYS.GYM_PROFILE, JSON.stringify(gymProfile));
        applyGymBrandingToUI();
      }
      if (imported.financeLedger && typeof imported.financeLedger === 'object') {
        financeLedger = { ...financeLedger, ...imported.financeLedger };
        saveFinanceLedgerToStorage();
      }
      if (imported.advanced && typeof imported.advanced === 'object') {
        const adv = imported.advanced;
        ['attendance', 'inventory', 'sales', 'trainers', 'closes'].forEach(k => {
          const key = `pg_${k === 'closes' ? 'daily_closes' : k}_v1`;
          if (Array.isArray(adv[k])) localStorage.setItem(key, JSON.stringify(adv[k]));
        });
      }

      players = rawPlayers.map(sanitizePlayerRecord).filter(Boolean);
      ensureUniquePlayerCodes(players);
      savePlayersToStorage();

      logActivity(`استرجاع نسخة احتياطية (${players.length} لاعب)`);
      showToast(`تم فحص واسترجاع بيانات ${players.length} لاعب بأمان تام ✅`, 'success');
      closeSettingsModal();
    } catch (err) {
      console.error(err);
      showToast('حدث خطأ أثناء قراءة ملف النسخة الاحتياطية!', 'error');
    } finally {
      event.target.value = '';
    }
  };
  reader.readAsText(file);
}

function exportToExcelCSV() {
  if (players.length === 0) {
    showToast('لا توجد بيانات لتصديرها حالياً!', 'warning');
    return;
  }
  const headers = ['الكود', 'اسم اللاعب', 'العمر', 'الموبايل', 'القسم', 'تاريخ الاشتراك', 'المدة (أشهر)', 'شوكت يخلص (الانتهاء)', 'المبلغ المدفوع', 'الدين المتبقي', 'عدد الحضور', 'ملاحظات', 'ملاحظات الكورس', 'عدد صور الكورس'];
  const rows = players.map(p => [
    p.code || '',
    `"${String(p.name || '').replace(/"/g, '""')}"`,
    p.age || '',
    `"${p.phone || ''}"`,
    `"${p.planType || ''}"`,
    p.startDate || '',
    p.durationMonths || '',
    p.endDate || '',
    p.paidAmount || 0,
    p.debtAmount || 0,
    p.attendanceCount || 0,
    `"${String(p.notes || '').replace(/"/g, '""')}"`,
    `"${String(p.courseNotes || '').replace(/"/g, '""')}"`,
    Array.isArray(p.courseImages) ? p.courseImages.length : 0
  ]);

  const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `قائمة_مشتركي_بور_جم_${getTodayDateString()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  logActivity('تصدير سجل اللاعبين بصيغة Excel CSV');
  showToast('تم تصدير جدول اللاعبين بصيغة Excel بنجاح 📊', 'success');
}

// ---------- App Startup ----------
document.addEventListener('DOMContentLoaded', () => {
  if (COACH_MODE) {
    rememberCoachGymIdFromLink();
    renderCoachMode();
    return;
  }

  loadDataFromStorage();
  applyGymBrandingToUI();
  runSmartSplashAnimation();
  checkSecurityLockOnStartup();
  updateBotIndicator();
  renderPlayers();
});
