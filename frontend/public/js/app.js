// Tự động phát hiện API_BASE: dùng '/api' (Nginx/Docker/AWS ALB), tự động fallback sang http://localhost:5000/api khi chạy npx serve trên Laragon
let API_BASE = '/api';
let BACKEND_ORIGIN = '';

const STATUS_LABELS = {
  PENDING: 'Chờ tiếp nhận',
  REVIEWING: 'Đang thẩm định',
  NEED_INFO: 'Cần bổ sung',
  APPROVED: 'Trúng tuyển',
  REJECTED: 'Không đạt'
};

const METHOD_LABELS = {
  HOC_BA: 'Xét học bạ THPT',
  THPT_QG: 'Điểm thi THPT',
  DGNL: 'Đánh giá năng lực',
  XET_TUYEN_THANG: 'Xét tuyển thẳng'
};

const DOC_TYPE_LABELS = {
  HOC_BA: 'Học bạ THPT',
  CCCD: 'CCCD/CMND',
  TOT_NGHIEP: 'Giấy CNTN',
  ANH_THE: 'Ảnh chân dung',
  CHUNG_CHI: 'Chứng chỉ',
  KHAC: 'Tài liệu khác'
};

const TAB_TITLES = {
  home: 'Tuyển sinh 2026',
  register: 'Đăng ký xét tuyển',
  lookup: 'Tra cứu & Hồ sơ',
  stats: 'Thống kê tuyển sinh',
  admin: 'Quản trị hồ sơ'
};

let majorsCache = [];
let currentMajorFilter = 'ALL';
let adminToken = localStorage.getItem('bdu_admin_token') || '';
let charts = {};

async function isBackendHealthEndpoint(res) {
  if (!res || (!res.ok && res.status !== 503)) return false;
  try {
    const data = await res.clone().json();
    return Boolean(data && (data.tier === 'backend' || data.hostname));
  } catch (_) {
    return false;
  }
}

async function detectApiBase() {
  if (window.location.protocol !== 'file:') {
    try {
      const res = await fetch('/api/health');
      if (await isBackendHealthEndpoint(res)) {
        API_BASE = '/api';
        BACKEND_ORIGIN = '';
        return;
      }
    } catch (_) {}
  }

  // Nếu '/api/health' không tồn tại (chạy npx serve trên Laragon hoặc mở trực tiếp file), tự động nối cổng 5000
  const host = window.location.hostname || 'localhost';
  const candidates = host === 'localhost' || host === '127.0.0.1'
    ? ['http://localhost:5000', 'http://127.0.0.1:5000']
    : ['http://localhost:5000', `http://${host}:5000`];

  for (const origin of candidates) {
    try {
      const r = await fetch(`${origin}/api/health`);
      if (await isBackendHealthEndpoint(r)) {
        API_BASE = `${origin}/api`;
        BACKEND_ORIGIN = origin;
        return;
      }
    } catch (_) {}
  }

  // Fallback mặc định để báo trạng thái rõ ràng nếu Backend chưa bật
  API_BASE = 'http://localhost:5000/api';
  BACKEND_ORIGIN = 'http://localhost:5000';
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => { el.style.display = 'none'; }, 3500);
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDate(iso) {
  if (!iso) return '--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('vi-VN');
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

// Smooth Count-Up Animation for KPI numbers
function animateNumber(elId, targetVal, decimals = 0) {
  const el = document.getElementById(elId);
  if (!el) return;
  const end = Number(targetVal) || 0;
  const start = Number(el.dataset.val || 0);
  el.dataset.val = end;
  const duration = 520;
  const startTime = performance.now();

  function step(now) {
    const p = Math.min((now - startTime) / duration, 1);
    const eased = 1 - Math.pow(1 - p, 3);
    const val = start + (end - start) * eased;
    el.textContent = decimals > 0 ? val.toFixed(decimals) : Math.round(val).toLocaleString('vi-VN');
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

// ==========================================================================
// THEME TOGGLE (Light Stone <-> Dark Obsidian)
// ==========================================================================
function applySavedTheme() {
  const saved = localStorage.getItem('bdu_theme');
  if (saved === 'dark') {
    document.body.classList.add('theme-dark');
    document.getElementById('theme-icon-moon').style.display = 'none';
    document.getElementById('theme-icon-sun').style.display = 'block';
  }
}

function toggleTheme() {
  const isDark = document.body.classList.toggle('theme-dark');
  localStorage.setItem('bdu_theme', isDark ? 'dark' : 'light');
  document.getElementById('theme-icon-moon').style.display = isDark ? 'none' : 'block';
  document.getElementById('theme-icon-sun').style.display = isDark ? 'block' : 'none';
  if (document.getElementById('tab-stats').classList.contains('active')) {
    loadStatsPage();
  }
}

// ==========================================================================
// NAVIGATION & COMMAND PALETTE (Ctrl + K)
// ==========================================================================
function switchTab(tabId) {
  document.querySelectorAll('.tab-section').forEach((s) => s.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
  const sec = document.getElementById(`tab-${tabId}`);
  const btn = document.querySelector(`.nav-btn[data-tab="${tabId}"]`);
  if (sec) sec.classList.add('active');
  if (btn) btn.classList.add('active');

  const titleEl = document.getElementById('page-main-title');
  if (titleEl && TAB_TITLES[tabId]) titleEl.textContent = TAB_TITLES[tabId];

  window.scrollTo({ top: 0, behavior: 'smooth' });

  if (tabId === 'home') {
    refreshCloudInfo();
    loadHomeStats();
    loadMajors();
  } else if (tabId === 'register') {
    updateLivePreview();
  } else if (tabId === 'stats') {
    loadStatsPage();
  } else if (tabId === 'admin') {
    initAdminView();
  }
}

function openCmdModal() {
  document.getElementById('cmd-modal').classList.add('open');
  const inp = document.getElementById('cmd-input');
  inp.value = '';
  renderCmdList();
  setTimeout(() => inp.focus(), 40);
}

function closeCmdModal() {
  document.getElementById('cmd-modal').classList.remove('open');
}

function renderCmdList() {
  const q = (document.getElementById('cmd-input').value || '').trim();
  const list = document.getElementById('cmd-list');
  const items = [];

  if (q.length >= 4) {
    items.push({
      label: `Tra cứu hồ sơ "${escapeHtml(q)}"`,
      hint: 'Enter để tìm',
      action: `closeCmdModal(); quickLookup('${escapeHtml(q.replace(/'/g, ''))}')`
    });
  }

  const presets = [
    { label: 'Tổng quan tuyển sinh', hint: 'Dashboard', action: "closeCmdModal(); switchTab('home')" },
    { label: 'Đăng ký xét tuyển mới', hint: 'Biểu mẫu', action: "closeCmdModal(); switchTab('register')" },
    { label: 'Tra cứu mã mẫu BDU2026-100001', hint: 'Hồ sơ mẫu', action: "closeCmdModal(); quickLookup('BDU2026-100001')" },
    { label: 'Xem biểu đồ thống kê', hint: 'Chart.js', action: "closeCmdModal(); switchTab('stats')" },
    { label: 'Mở Cổng Quản trị Cán bộ', hint: 'Admin JWT', action: "closeCmdModal(); switchTab('admin')" },
    { label: 'Đổi giao diện Sáng / Tối', hint: 'Theme', action: 'closeCmdModal(); toggleTheme()' }
  ];

  for (const p of presets) {
    if (!q || p.label.toLowerCase().includes(q.toLowerCase())) {
      items.push(p);
    }
  }

  list.innerHTML = items.map((it) => `
    <div class="cmd-item" onclick="${it.action}">
      <span>${it.label}</span>
      <span class="cmd-hint">${it.hint}</span>
    </div>
  `).join('');
}

function handleCmdEnter(e) {
  if (e.key === 'Enter') {
    const q = e.target.value.trim();
    if (q.length >= 6) {
      closeCmdModal();
      quickLookup(q);
    }
  }
}

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openCmdModal();
  } else if (e.key === 'Escape') {
    closeCmdModal();
    closeModal();
  }
});

// ==========================================================================
// AWS 3-TIER LIVE STATUS & S3 SCHOOL MEDIA
// ==========================================================================
function setConnectionIndicators({ backendOk, dbOk, s3State, backendLabel, dbLabel, s3Label }) {
  const dotBe = document.getElementById('dot-backend');
  const dotDb = document.getElementById('dot-database');
  const dotS3 = document.getElementById('dot-s3');
  const txtBe = document.getElementById('status-backend-text');
  const txtDb = document.getElementById('status-database-text');
  const txtS3 = document.getElementById('status-s3-text');
  const pill = document.getElementById('header-status-pill');
  const cardDot = document.getElementById('card-pulse-dot');
  const navDot = document.getElementById('nav-health-dot');

  if (dotBe) dotBe.classList.toggle('offline', !backendOk);
  if (dotDb) dotDb.classList.toggle('offline', !dbOk);

  if (dotS3) {
    dotS3.classList.remove('offline', 'local');
    if (s3State === 'local') {
      dotS3.classList.add('local');
    } else if (s3State !== 'connected') {
      dotS3.classList.add('offline');
    }
  }

  if (txtBe) {
    txtBe.textContent = backendLabel;
    txtBe.classList.toggle('is-online', backendOk);
    txtBe.classList.toggle('is-offline', !backendOk);
  }
  if (txtDb) {
    txtDb.textContent = dbLabel;
    txtDb.classList.toggle('is-online', dbOk);
    txtDb.classList.toggle('is-offline', !dbOk);
  }
  if (txtS3) {
    txtS3.textContent = s3Label;
    txtS3.classList.toggle('is-online', s3State === 'connected');
    txtS3.classList.toggle('is-local', s3State === 'local');
    txtS3.classList.toggle('is-offline', s3State !== 'connected' && s3State !== 'local');
  }

  const allOk = backendOk && dbOk && s3State !== 'error';
  if (pill) pill.classList.toggle('has-error', !allOk);
  if (cardDot) cardDot.classList.toggle('offline', !allOk);
  if (navDot) navDot.classList.toggle('offline', !allOk);
}

function renderS3SchoolMedia(beRes) {
  const logoEl = document.getElementById('bdu-s3-logo');
  const gallerySection = document.getElementById('s3-gallery-section');
  const galleryGrid = document.getElementById('s3-gallery-grid');
  const bucketLabel = document.getElementById('s3-gallery-bucket-label');

  const isS3Connected = Boolean(beRes && beRes.s3 === 'connected');
  const media = (beRes && beRes.media) || {};

  // 1. Logo trường BDU trên thanh trạng thái
  if (logoEl) {
    if (isS3Connected && media.logo && media.logo.url) {
      logoEl.onload = () => { logoEl.style.display = 'block'; };
      logoEl.onerror = () => { logoEl.style.display = 'none'; };
      logoEl.title = media.logo.title || 'Logo Đại học Bình Dương';
      logoEl.src = media.logo.url;
    } else {
      logoEl.style.display = 'none';
      logoEl.removeAttribute('src');
    }
  }

  // 2. Gallery 4 ảnh banner/poster sự kiện BDU
  if (!gallerySection || !galleryGrid) return;

  const gallery = isS3Connected && Array.isArray(media.gallery) ? media.gallery : [];
  if (gallery.length === 0) {
    gallerySection.style.display = 'none';
    galleryGrid.innerHTML = '';
    return;
  }

  if (bucketLabel) {
    bucketLabel.textContent = beRes.s3Bucket ? `S3: ${beRes.s3Bucket}` : 'Amazon S3';
  }

  galleryGrid.innerHTML = gallery.map((item) => {
    const title = escapeHtml(item.title || 'Hình ảnh Đại học Bình Dương');
    const url = escapeHtml(item.url || '');
    const key = escapeHtml(item.key || '');
    return `
      <figure class="s3-gallery-item">
        <div class="s3-gallery-thumb">
          <img src="${url}" alt="${title}" loading="lazy"
               onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
          <div class="s3-gallery-fallback" style="display:none">
            <span>Chưa có tệp trên S3</span>
            <code>${key}</code>
          </div>
        </div>
        <figcaption class="s3-gallery-caption">${title}</figcaption>
      </figure>
    `;
  }).join('');

  gallerySection.style.display = 'block';
}

async function refreshCloudInfo(withToast = false) {
  const beEl = document.getElementById('info-be-host');
  if (beEl) beEl.style.opacity = '0.45';
  try {
    const fePromise = BACKEND_ORIGIN
      ? Promise.resolve({ hostname: 'Local Static (Laragon)' })
      : fetch('/health').then((r) => (r.ok ? r.json() : { hostname: 'Frontend' })).catch(() => ({ hostname: 'Frontend' }));

    let beHttpRes;
    try {
      beHttpRes = await fetch(`${API_BASE}/health`);
    } catch (_) {
      await detectApiBase();
      beHttpRes = await fetch(`${API_BASE}/health`);
    }
    if (!beHttpRes.ok && beHttpRes.status !== 503) {
      throw new Error(`HTTP ${beHttpRes.status}`);
    }
    const beRes = await beHttpRes.json();
    const feRes = await fePromise;

    const backendOk = Boolean(beRes && (beRes.tier === 'backend' || beRes.hostname));
    const dbOk = beRes.db === 'connected';
    const s3State = beRes.s3 || (beRes.storageMode === 's3' ? 'error' : 'local');

    let s3Label = 'Chế độ Local';
    if (s3State === 'connected') {
      s3Label = beRes.s3Bucket ? `Đã kết nối (${beRes.s3Bucket})` : 'Đã kết nối S3';
    } else if (s3State === 'error') {
      s3Label = 'Lỗi kết nối S3';
    } else if (s3State !== 'local') {
      s3Label = 'Chưa kết nối';
    }

    const storageText = beRes.storageMode === 's3'
      ? `Amazon S3 (${beRes.s3Bucket || 'bucket'})`
      : 'Local Disk (Dev)';

    document.getElementById('info-fe-host').textContent = feRes.hostname || 'frontend';
    document.getElementById('info-be-host').textContent = beRes.hostname || 'backend';
    document.getElementById('info-db-status').textContent = dbOk ? 'MySQL Connected' : 'Chưa kết nối';
    document.getElementById('info-storage').textContent = storageText;
    document.getElementById('info-uptime').textContent = `${beRes.uptimeSec || 0}s`;
    document.getElementById('info-uptime-line').textContent = `Uptime: ${beRes.uptimeSec || 0}s • ${storageText}`;

    setConnectionIndicators({
      backendOk,
      dbOk,
      s3State,
      backendLabel: backendOk ? `Đã kết nối (${beRes.hostname || 'node'})` : 'Chưa kết nối',
      dbLabel: dbOk ? 'MySQL đã kết nối' : 'Chưa kết nối',
      s3Label
    });

    renderS3SchoolMedia(beRes);

    if (withToast) {
      if (!dbOk) {
        showToast('Backend đã kết nối nhưng Database đang mất kết nối');
      } else if (s3State === 'connected') {
        showToast(`Backend (${beRes.hostname}), Database & Amazon S3 đã kết nối`);
      } else if (s3State === 'error') {
        showToast(`Backend & Database OK — Lỗi S3: ${beRes.s3Error || 'Không truy cập được bucket'}`);
      } else {
        showToast(`Backend (${beRes.hostname}) & Database OK (Lưu trữ Local)`);
      }
    }
  } catch (err) {
    document.getElementById('info-be-host').textContent = 'Không kết nối được API';
    document.getElementById('info-db-status').textContent = 'Chưa kết nối';

    setConnectionIndicators({
      backendOk: false,
      dbOk: false,
      s3State: 'error',
      backendLabel: 'Chưa kết nối',
      dbLabel: 'Chưa kết nối',
      s3Label: 'Chưa kết nối'
    });
    renderS3SchoolMedia(null);
    if (withToast) showToast('Backend & Database chưa kết nối (kiểm tra cổng 5000)');
  } finally {
    if (beEl) beEl.style.opacity = '1';
  }
}

// ==========================================================================
// MAJORS BOARD (Talmo Schedule-Row Style)
// ==========================================================================
function getMajorInitials(code, name) {
  if (code === '7480107') return 'AI';
  if (code === '7480201') return 'IT';
  if (code === '7510205') return 'OT';
  const words = name.split(' ').filter(Boolean);
  return ((words[0]?.[0] || '') + (words[1]?.[0] || '')).toUpperCase();
}

function filterMajors(type, btnEl) {
  currentMajorFilter = type;
  document.querySelectorAll('#major-filter-seg .seg-btn').forEach((b) => b.classList.remove('active'));
  if (btnEl) btnEl.classList.add('active');
  renderMajorsBoard();
}

function renderMajorsBoard() {
  const container = document.getElementById('majors-list');
  if (!container) return;

  const list = majorsCache.filter((m) => {
    if (currentMajorFilter === 'TECH') return m.code.startsWith('748') || m.code.startsWith('75102');
    if (currentMajorFilter === 'OTHER') return !(m.code.startsWith('748') || m.code.startsWith('75102'));
    return true;
  });

  container.innerHTML = list.map((m, idx) => {
    const initials = getMajorInitials(m.code, m.name);
    const mutedClass = idx % 2 === 1 ? 'muted' : '';
    return `
      <div class="major-row">
        <div class="major-identity">
          <div class="major-avatar ${mutedClass}">${escapeHtml(initials)}</div>
          <div class="major-name-wrap">
            <div class="major-title-text" title="${escapeHtml(m.name)}">${escapeHtml(m.name)}</div>
            <div class="major-code-sub">${escapeHtml(m.code)} • ${escapeHtml(m.faculty)}</div>
          </div>
        </div>
        <div class="major-track-area">
          <span class="schedule-pill">${escapeHtml(m.subject_groups)}</span>
          <span class="schedule-pill soft">Sàn ${m.min_score}</span>
          <span class="schedule-pill soft tabular">${m.total_applications} / ${m.quota} hồ sơ</span>
        </div>
        <div class="major-row-action">
          <button class="btn btn-outline btn-sm" onclick="selectMajorAndRegister(${m.id})">Đăng ký →</button>
        </div>
      </div>
    `;
  }).join('');
}

async function loadMajors() {
  try {
    const res = await fetch(`${API_BASE}/majors`);
    const data = await res.json();
    majorsCache = data.majors || [];

    const totalQuota = majorsCache.reduce((s, m) => s + Number(m.quota || 0), 0);
    const denom = document.getElementById('kpi-quota-denom');
    if (denom && totalQuota > 0) denom.textContent = `/ ${totalQuota.toLocaleString('vi-VN')}`;

    renderMajorsBoard();

    const regSelect = document.getElementById('reg-major-select');
    const fltSelect = document.getElementById('flt-major');
    const opts = majorsCache.map((m) => `<option value="${m.id}">${escapeHtml(m.code)} - ${escapeHtml(m.name)}</option>`).join('');
    if (regSelect) regSelect.innerHTML = opts;
    if (fltSelect) fltSelect.innerHTML = '<option value="">Tất cả ngành</option>' + opts;
    updateLivePreview();
  } catch (err) {
    console.error('Lỗi tải danh sách ngành:', err);
  }
}

function selectMajorAndRegister(majorId) {
  switchTab('register');
  const sel = document.getElementById('reg-major-select');
  if (sel) {
    sel.value = String(majorId);
    updateLivePreview();
  }
}

async function loadHomeStats() {
  try {
    const res = await fetch(`${API_BASE}/stats/overview`);
    const { summary } = await res.json();
    const pendingTotal = summary.pending_count + summary.reviewing_count + summary.need_info_count;

    animateNumber('kpi-total', summary.total_applications);
    animateNumber('kpi-approved', summary.approved_count);
    animateNumber('kpi-pending', pendingTotal);
    animateNumber('kpi-docs', summary.total_documents);

    document.getElementById('nav-pending-badge').textContent = pendingTotal;
    document.getElementById('header-pending-summary').textContent = `${pendingTotal} hồ sơ đang chờ xét duyệt`;
    document.getElementById('kpi-pending-detail').textContent = `${summary.reviewing_count} thẩm định • ${summary.need_info_count} bổ sung`;
    document.getElementById('kpi-docs-detail').textContent = `${summary.s3_documents} trên S3 • ${summary.total_documents - summary.s3_documents} cục bộ`;
    document.getElementById('kpi-avg-foot').textContent = `Điểm xét tuyển TB: ${summary.avg_score || 0}`;

    const total = Math.max(summary.total_applications, 1);
    const pApp = Math.round((summary.approved_count / total) * 100);
    const pRev = Math.round(((summary.reviewing_count + summary.need_info_count) / total) * 100);
    const pPen = Math.max(0, 100 - pApp - pRev);

    document.getElementById('progress-percent-text').textContent = `${pApp}%`;
    document.getElementById('prog-approved').style.width = `${pApp}%`;
    document.getElementById('prog-reviewing').style.width = `${pRev}%`;
    document.getElementById('prog-pending').style.width = `${pPen}%`;
  } catch (err) {
    console.error(err);
  }
}

// ==========================================================================
// ĐĂNG KÝ HỒ SƠ & LIVE PREVIEW
// ==========================================================================
function updateLivePreview() {
  const form = document.getElementById('register-form');
  if (!form) return;
  const name = form.elements.full_name?.value.trim() || 'Thí sinh mới';
  const majorSel = document.getElementById('reg-major-select');
  const majorText = majorSel && majorSel.selectedOptions[0] ? majorSel.selectedOptions[0].text : 'Chưa chọn ngành đào tạo';
  const method = form.elements.admission_method?.value || 'HOC_BA';
  const group = form.elements.subject_group?.value || 'A00';
  const score = form.elements.score?.value;

  document.getElementById('prev-name').textContent = name;
  document.getElementById('prev-major').textContent = majorText;
  document.getElementById('prev-method').textContent = METHOD_LABELS[method] || method;
  document.getElementById('prev-group').textContent = group;
  document.getElementById('prev-score').textContent = score ? `${score} / 30` : '-- / 30';
}

document.getElementById('register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('reg-submit-btn');
  const alertBox = document.getElementById('register-alert');
  alertBox.innerHTML = '';
  btn.disabled = true;
  btn.textContent = 'Đang gửi hồ sơ...';

  try {
    const formData = new FormData(e.target);
    const payload = Object.fromEntries(formData.entries());

    const res = await fetch(`${API_BASE}/applications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Đăng ký thất bại.');

    const appCode = data.application.application_code;
    let uploadMsg = '';

    const fileInput = document.getElementById('reg-file');
    if (fileInput.files && fileInput.files.length > 0) {
      const fd = new FormData();
      fd.append('file', fileInput.files[0]);
      fd.append('doc_type', document.getElementById('reg-doc-type').value);
      const upRes = await fetch(`${API_BASE}/documents/application/${appCode}`, { method: 'POST', body: fd });
      const upData = await upRes.json();
      uploadMsg = upRes.ok
        ? `<br/>Tài liệu đính kèm đã được lưu thành công (${escapeHtml(upData.document.storage_provider.toUpperCase())}).`
        : `<br/>Cảnh báo tải tệp: ${escapeHtml(upData.error)}`;
    }

    alertBox.innerHTML = `
      <div class="alert alert-success">
        <strong>Đăng ký thành công!</strong> Mã hồ sơ của bạn là:
        <strong style="font-size:15px">${escapeHtml(appCode)}</strong>
        ${uploadMsg}
        <div style="margin-top:10px">
          <button type="button" class="btn btn-primary btn-sm" onclick="quickLookup('${escapeHtml(appCode)}')">Xem hồ sơ &amp; Bổ sung tài liệu →</button>
        </div>
      </div>
    `;
    e.target.reset();
    updateLivePreview();
    showToast(`Đã tạo hồ sơ ${appCode}`);
  } catch (err) {
    alertBox.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Nộp hồ sơ xét tuyển';
  }
});

function quickLookup(code) {
  switchTab('lookup');
  document.getElementById('lookup-query').value = code;
  performLookup(code);
}

// ==========================================================================
// TRA CỨU & CẬP NHẬT HỒ SƠ
// ==========================================================================
document.getElementById('lookup-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = document.getElementById('lookup-query').value.trim();
  if (q) performLookup(q);
});

async function performLookup(q) {
  const box = document.getElementById('lookup-results');
  box.innerHTML = '<div class="bento-card">Đang tra cứu dữ liệu...</div>';
  try {
    const res = await fetch(`${API_BASE}/applications/lookup?q=${encodeURIComponent(q)}`);
    const data = await res.json();
    if (!res.ok) {
      box.innerHTML = `<div class="alert alert-error">${escapeHtml(data.error)}</div>`;
      return;
    }

    box.innerHTML = data.applications.map((app) => {
      const canEdit = ['PENDING', 'NEED_INFO'].includes(app.status);
      const docsHtml = (app.documents || []).length
        ? app.documents.map((d) => `
          <div class="doc-item">
            <div>
              <strong>${escapeHtml(DOC_TYPE_LABELS[d.doc_type] || d.doc_type)}</strong> —
              ${escapeHtml(d.original_name)}
              <span style="font-size:12px;color:var(--text-muted)">(${formatBytes(d.file_size)} • ${d.storage_provider.toUpperCase()})</span>
            </div>
            <button class="btn btn-outline btn-sm" onclick="openDocument(${d.id})">Xem / Tải tệp</button>
          </div>
        `).join('')
        : '<p style="font-size:13px;color:var(--text-muted)">Chưa có tài liệu đính kèm.</p>';

      const logsHtml = (app.logs || []).map((l) => `
        <li>
          <strong>${escapeHtml(l.action)}</strong> — ${escapeHtml(l.detail)}
          <div style="font-size:11.5px;color:var(--text-muted)">${formatDate(l.created_at)} • ${escapeHtml(l.actor)}</div>
        </li>
      `).join('');

      return `
        <div class="bento-card bento-item" style="margin-bottom:18px">
          <div class="card-header">
            <div>
              <h3 class="card-title">${escapeHtml(app.application_code)} — ${escapeHtml(app.full_name)}</h3>
              <p class="card-sub">Ngành: ${escapeHtml(app.major_code)} - ${escapeHtml(app.major_name)}</p>
            </div>
            <span class="badge badge-${app.status}">${STATUS_LABELS[app.status] || app.status}</span>
          </div>

          ${app.reviewer_note ? `<div class="alert alert-info"><strong>Phản hồi Hội đồng Tuyển sinh:</strong> ${escapeHtml(app.reviewer_note)}</div>` : ''}

          <div class="grid-2" style="font-size:13.5px;margin-bottom:16px">
            <div>
              <p><strong>CCCD:</strong> ${escapeHtml(app.cccd)}</p>
              <p><strong>Liên hệ:</strong> ${escapeHtml(app.phone)} • ${escapeHtml(app.email)}</p>
              <p><strong>Trường THPT:</strong> ${escapeHtml(app.high_school)}</p>
            </div>
            <div>
              <p><strong>Phương thức:</strong> ${METHOD_LABELS[app.admission_method] || app.admission_method}</p>
              <p><strong>Tổ hợp &amp; Điểm:</strong> ${escapeHtml(app.subject_group)} — <strong>${app.score}</strong> điểm</p>
              <p><strong>Khu vực &amp; Ngày nộp:</strong> ${escapeHtml(app.priority_area)} • ${formatDate(app.created_at)}</p>
            </div>
          </div>

          <h4 style="font-size:14px;margin-bottom:10px">Tài liệu đính kèm (Amazon S3 / Storage)</h4>
          ${docsHtml}

          <div class="upload-zone" style="margin-top:14px">
            <strong style="font-size:12.5px">Bổ sung tài liệu mới (PDF/JPG/PNG tối đa 10MB):</strong>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center">
              <select id="up-type-${app.application_code}" style="width:auto;min-width:160px">
                <option value="HOC_BA">Học bạ THPT</option>
                <option value="CCCD">CCCD/CMND</option>
                <option value="TOT_NGHIEP">Giấy CNTN</option>
                <option value="ANH_THE">Ảnh chân dung</option>
                <option value="CHUNG_CHI">Chứng chỉ</option>
              </select>
              <input type="file" id="up-file-${app.application_code}" accept=".pdf,.jpg,.jpeg,.png,.webp" style="flex:1;min-width:200px" />
              <button class="btn btn-primary btn-sm" onclick="uploadExtraDoc('${app.application_code}', '${escapeHtml(q)}')">Tải lên</button>
            </div>
          </div>

          ${canEdit ? `
            <details style="margin-top:16px">
              <summary style="cursor:pointer;font-weight:700;font-size:13.5px">Cập nhật thông tin thí sinh (mở khi chờ duyệt / cần bổ sung)</summary>
              <div class="form-grid" style="margin-top:12px">
                <div class="form-group"><label>SĐT mới</label><input id="ed-phone-${app.application_code}" value="${escapeHtml(app.phone)}" /></div>
                <div class="form-group"><label>Email mới</label><input id="ed-email-${app.application_code}" value="${escapeHtml(app.email)}" /></div>
                <div class="form-group"><label>Điểm xét tuyển</label><input type="number" step="0.05" id="ed-score-${app.application_code}" value="${app.score}" /></div>
                <div class="form-group"><label>Xác nhận CCCD <span class="req">*</span></label><input id="ed-cccd-${app.application_code}" placeholder="Nhập lại số CCCD" /></div>
              </div>
              <button class="btn btn-primary btn-sm" style="margin-top:12px" onclick="updateCandidateInfo('${app.application_code}', '${escapeHtml(q)}')">Lưu thay đổi</button>
            </details>
          ` : ''}

          <h4 style="font-size:14px;margin:18px 0 10px">Lịch sử xử lý hồ sơ</h4>
          <ul class="timeline-list">${logsHtml}</ul>
        </div>
      `;
    }).join('');
  } catch (err) {
    box.innerHTML = `<div class="alert alert-error">Lỗi kết nối máy chủ: ${escapeHtml(err.message)}</div>`;
  }
}

async function openDocument(docId) {
  try {
    const res = await fetch(`${API_BASE}/documents/${docId}/url`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    let targetUrl = data.url;
    if (targetUrl.startsWith('/uploads/') && BACKEND_ORIGIN) {
      targetUrl = `${BACKEND_ORIGIN}${targetUrl}`;
    }
    window.open(targetUrl, '_blank', 'noopener');
  } catch (err) {
    showToast(err.message || 'Không thể mở tệp');
  }
}

async function uploadExtraDoc(code, currentQuery) {
  const fileEl = document.getElementById(`up-file-${code}`);
  const typeEl = document.getElementById(`up-type-${code}`);
  if (!fileEl.files || fileEl.files.length === 0) {
    showToast('Vui lòng chọn tệp cần tải lên.');
    return;
  }
  const fd = new FormData();
  fd.append('file', fileEl.files[0]);
  fd.append('doc_type', typeEl.value);

  try {
    const res = await fetch(`${API_BASE}/documents/application/${code}`, { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    showToast(data.message);
    performLookup(currentQuery);
  } catch (err) {
    showToast(err.message);
  }
}

async function updateCandidateInfo(code, currentQuery) {
  const payload = {
    phone: document.getElementById(`ed-phone-${code}`).value,
    email: document.getElementById(`ed-email-${code}`).value,
    score: document.getElementById(`ed-score-${code}`).value,
    cccd: document.getElementById(`ed-cccd-${code}`).value
  };
  try {
    const res = await fetch(`${API_BASE}/applications/candidate/${code}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    showToast(data.message);
    performLookup(currentQuery);
  } catch (err) {
    showToast(err.message);
  }
}

// ==========================================================================
// THỐNG KÊ (Talmo Monochrome Chart.js Styling)
// ==========================================================================
async function loadStatsPage() {
  try {
    const res = await fetch(`${API_BASE}/stats/overview`);
    const data = await res.json();
    const s = data.summary;

    animateNumber('st-total', s.total_applications);
    animateNumber('st-approved', s.approved_count);
    animateNumber('st-avg', s.avg_score || 0, 2);
    document.getElementById('st-docs').textContent = `${s.s3_documents} / ${s.total_documents}`;

    document.getElementById('stats-major-table').innerHTML = data.byMajor.map((m) => `
      <tr>
        <td><code>${escapeHtml(m.code)}</code></td>
        <td><strong>${escapeHtml(m.name)}</strong></td>
        <td class="tabular">${m.quota}</td>
        <td class="tabular"><strong>${m.count}</strong></td>
        <td class="tabular">${m.approved || 0}</td>
      </tr>
    `).join('');

    if (typeof Chart !== 'undefined') {
      const isDark = document.body.classList.contains('theme-dark');
      const barColor = isDark ? '#3b82f6' : '#2563eb';
      const barHover = isDark ? '#38bdf8' : '#1d4ed8';
      const tickColor = isDark ? '#94a3b8' : '#475569';
      const gridColor = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.07)';
      const sliceBorder = isDark ? '#0f172a' : '#ffffff';

      renderChart('chart-major', 'bar', {
        labels: data.byMajor.map((m) => (m.name.length > 20 ? m.name.slice(0, 20) + '…' : m.name)),
        datasets: [{
          label: 'Hồ sơ',
          data: data.byMajor.map((m) => Number(m.count)),
          backgroundColor: barColor,
          hoverBackgroundColor: barHover,
          borderRadius: 8,
          barPercentage: 0.6
        }]
      }, {
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: tickColor }, grid: { display: false } },
          y: { ticks: { color: tickColor, stepSize: 1 }, grid: { color: gridColor } }
        }
      });

      renderChart('chart-status', 'doughnut', {
        labels: ['Trúng tuyển', 'Chờ tiếp nhận', 'Đang thẩm định', 'Cần bổ sung', 'Không đạt'],
        datasets: [{
          data: [s.approved_count, s.pending_count, s.reviewing_count, s.need_info_count, s.rejected_count],
          backgroundColor: ['#10b981', '#f59e0b', '#38bdf8', '#f97316', '#ef4444'],
          borderColor: sliceBorder,
          borderWidth: 2
        }]
      }, {
        cutout: '66%',
        plugins: { legend: { position: 'bottom', labels: { color: tickColor, usePointStyle: true, padding: 14 } } }
      });

      renderChart('chart-method', 'pie', {
        labels: data.byMethod.map((x) => METHOD_LABELS[x.method] || x.method),
        datasets: [{
          data: data.byMethod.map((x) => Number(x.count)),
          backgroundColor: ['#2563eb', '#0ea5e9', '#6366f1', '#f59e0b'],
          borderColor: sliceBorder,
          borderWidth: 2
        }]
      }, {
        plugins: { legend: { position: 'bottom', labels: { color: tickColor, usePointStyle: true, padding: 14 } } }
      });
    }
  } catch (err) {
    console.error('Lỗi tải thống kê:', err);
  }
}

function renderChart(canvasId, type, data, extraOptions = {}) {
  if (charts[canvasId]) charts[canvasId].destroy();
  const ctx = document.getElementById(canvasId).getContext('2d');
  charts[canvasId] = new Chart(ctx, {
    type,
    data,
    options: { responsive: true, maintainAspectRatio: false, ...extraOptions }
  });
}

// ==========================================================================
// QUẢN TRỊ (ADMIN)
// ==========================================================================
async function initAdminView() {
  if (!adminToken) {
    document.getElementById('admin-login-card').style.display = 'block';
    document.getElementById('admin-panel').style.display = 'none';
    document.getElementById('topbar-avatar').textContent = 'BD';
    return;
  }
  try {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    if (!res.ok) throw new Error('Token hết hạn');
    const { user } = await res.json();
    document.getElementById('admin-login-card').style.display = 'none';
    document.getElementById('admin-panel').style.display = 'block';
    document.getElementById('admin-user-label').textContent = `Cán bộ đang trực: ${user.fullName} (${user.email})`;
    document.getElementById('topbar-avatar').textContent = 'AD';
    loadAdminApplications();
  } catch {
    adminLogout();
  }
}

document.getElementById('admin-login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const alertEl = document.getElementById('admin-login-alert');
  alertEl.innerHTML = '';
  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: document.getElementById('admin-email').value,
        password: document.getElementById('admin-password').value
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    adminToken = data.token;
    localStorage.setItem('bdu_admin_token', adminToken);
    showToast('Đăng nhập quản trị thành công');
    initAdminView();
  } catch (err) {
    alertEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
  }
});

function adminLogout() {
  adminToken = '';
  localStorage.removeItem('bdu_admin_token');
  document.getElementById('admin-login-card').style.display = 'block';
  document.getElementById('admin-panel').style.display = 'none';
  document.getElementById('topbar-avatar').textContent = 'BD';
}

async function loadAdminApplications() {
  const params = new URLSearchParams();
  const s = document.getElementById('flt-search').value.trim();
  const st = document.getElementById('flt-status').value;
  const mj = document.getElementById('flt-major').value;
  if (s) params.set('search', s);
  if (st) params.set('status', st);
  if (mj) params.set('major_id', mj);

  try {
    const res = await fetch(`${API_BASE}/applications/admin?${params.toString()}`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    const tbody = document.getElementById('admin-app-tbody');
    if (!data.applications.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:24px">Không có hồ sơ phù hợp.</td></tr>';
      return;
    }

    tbody.innerHTML = data.applications.map((a) => `
      <tr>
        <td><code>${escapeHtml(a.application_code)}</code></td>
        <td>
          <strong>${escapeHtml(a.full_name)}</strong><br/>
          <span style="font-size:12px;color:var(--text-muted)">${escapeHtml(a.cccd)} • ${escapeHtml(a.phone)}</span>
        </td>
        <td>${escapeHtml(a.major_name)}</td>
        <td>${METHOD_LABELS[a.admission_method] || a.admission_method}</td>
        <td class="tabular"><strong>${a.score}</strong> (${escapeHtml(a.subject_group)})</td>
        <td class="tabular">${a.doc_count} tệp</td>
        <td><span class="badge badge-${a.status}">${STATUS_LABELS[a.status] || a.status}</span></td>
        <td style="white-space:nowrap">
          <button class="btn btn-primary btn-sm" onclick="openAdminModal(${a.id})">Xét duyệt</button>
          <button class="btn btn-danger btn-sm" onclick="deleteApplication(${a.id}, '${escapeHtml(a.application_code)}')">Xóa</button>
        </td>
      </tr>
    `).join('');
  } catch (err) {
    showToast(err.message);
  }
}

async function openAdminModal(appId) {
  try {
    const res = await fetch(`${API_BASE}/applications/admin/${appId}`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const { application: a } = await res.json();
    document.getElementById('modal-app-title').textContent = `Xét duyệt hồ sơ ${a.application_code}`;

    const docsHtml = (a.documents || []).length
      ? a.documents.map((d) => `
        <div class="doc-item">
          <span><strong>${DOC_TYPE_LABELS[d.doc_type] || d.doc_type}</strong> — ${escapeHtml(d.original_name)} (${d.storage_provider.toUpperCase()})</span>
          <button class="btn btn-outline btn-sm" onclick="openDocument(${d.id})">Xem tệp</button>
        </div>
      `).join('')
      : '<p style="font-size:13px;color:var(--text-muted)">Thí sinh chưa đính kèm tài liệu.</p>';

    document.getElementById('modal-app-body').innerHTML = `
      <div class="grid-2" style="font-size:13.5px;margin-bottom:14px">
        <div>
          <p><strong>Họ tên:</strong> ${escapeHtml(a.full_name)}</p>
          <p><strong>CCCD:</strong> ${escapeHtml(a.cccd)} • ${escapeHtml(a.gender)}</p>
          <p><strong>SĐT:</strong> ${escapeHtml(a.phone)}</p>
          <p><strong>Email:</strong> ${escapeHtml(a.email)}</p>
        </div>
        <div>
          <p><strong>Trường THPT:</strong> ${escapeHtml(a.high_school)}</p>
          <p><strong>Ngành:</strong> ${escapeHtml(a.major_name)}</p>
          <p><strong>Phương thức:</strong> ${METHOD_LABELS[a.admission_method]}</p>
          <p><strong>Điểm:</strong> ${a.score} (${escapeHtml(a.subject_group)}, ${escapeHtml(a.priority_area)})</p>
        </div>
      </div>

      <h4 style="font-size:14px;margin-bottom:8px">Tài liệu đính kèm</h4>
      ${docsHtml}

      <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border-subtle)">
        <div class="form-grid">
          <div class="form-group">
            <label>Trạng thái xét duyệt</label>
            <select id="adm-status">
              <option value="PENDING" ${a.status === 'PENDING' ? 'selected' : ''}>Chờ tiếp nhận</option>
              <option value="REVIEWING" ${a.status === 'REVIEWING' ? 'selected' : ''}>Đang thẩm định</option>
              <option value="NEED_INFO" ${a.status === 'NEED_INFO' ? 'selected' : ''}>Yêu cầu bổ sung</option>
              <option value="APPROVED" ${a.status === 'APPROVED' ? 'selected' : ''}>Trúng tuyển</option>
              <option value="REJECTED" ${a.status === 'REJECTED' ? 'selected' : ''}>Không đạt</option>
            </select>
          </div>
          <div class="form-group">
            <label>Điểm thẩm định lại</label>
            <input type="number" step="0.05" id="adm-score" value="${a.score}" />
          </div>
          <div class="form-group full">
            <label>Ghi chú phản hồi cho thí sinh</label>
            <textarea id="adm-note" rows="3">${escapeHtml(a.reviewer_note || '')}</textarea>
          </div>
        </div>
        <div style="margin-top:16px;display:flex;gap:10px">
          <button class="btn btn-primary" onclick="saveAdminReview(${a.id})">Lưu kết quả xét duyệt</button>
          <button class="btn btn-outline" onclick="closeModal()">Hủy</button>
        </div>
      </div>
    `;
    document.getElementById('admin-modal').classList.add('open');
  } catch (err) {
    showToast('Không thể mở chi tiết hồ sơ');
  }
}

function closeModal() {
  document.getElementById('admin-modal').classList.remove('open');
}

async function saveAdminReview(appId) {
  try {
    const res = await fetch(`${API_BASE}/applications/admin/${appId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        status: document.getElementById('adm-status').value,
        score: document.getElementById('adm-score').value,
        reviewer_note: document.getElementById('adm-note').value
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    showToast(data.message);
    closeModal();
    loadAdminApplications();
    loadHomeStats();
  } catch (err) {
    showToast(err.message);
  }
}

async function deleteApplication(appId, code) {
  if (!confirm(`Xác nhận xóa hồ sơ ${code} và toàn bộ tài liệu đính kèm?`)) return;
  try {
    const res = await fetch(`${API_BASE}/applications/admin/${appId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    showToast(data.message);
    loadAdminApplications();
    loadHomeStats();
  } catch (err) {
    showToast(err.message);
  }
}

async function exportCsv() {
  try {
    const res = await fetch(`${API_BASE}/applications/admin/export`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    if (!res.ok) throw new Error('Không thể xuất CSV');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bdu_ho_so_tuyen_sinh_2026.csv';
    a.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    showToast(err.message);
  }
}

async function triggerStressTest() {
  if (!confirm('Kích hoạt tạo tải CPU giả lập trong 30 giây trên Backend node để kiểm thử CloudWatch Alarm & Auto Scaling?')) return;
  const btn = document.getElementById('stress-btn');
  try {
    const res = await fetch(`${API_BASE}/system/stress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ seconds: 30, workers: 2 })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    showToast(data.message);

    if (btn) {
      let left = 30;
      btn.disabled = true;
      const timer = setInterval(() => {
        left--;
        btn.textContent = `Đang tạo tải CPU (${left}s)...`;
        if (left <= 0) {
          clearInterval(timer);
          btn.disabled = false;
          btn.textContent = 'Giả lập tải CPU (Test Auto Scaling)';
        }
      }, 1000);
    }
  } catch (err) {
    showToast(err.message);
  }
}

// ==========================================================================
// KHỞI TẠO BAN ĐẦU
// ==========================================================================
window.addEventListener('DOMContentLoaded', async () => {
  applySavedTheme();

  const today = new Date();
  const formatted = today.toLocaleDateString('vi-VN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  });
  document.getElementById('today-date-str').textContent = formatted.charAt(0).toUpperCase() + formatted.slice(1);

  await detectApiBase();
  refreshCloudInfo();
  loadHomeStats();
  loadMajors();
});