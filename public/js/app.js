/**
 * COBE DENIM INVENTORY LOOKUP — APP CLIENT LOGIC
 * Refined under taste-skill directives: high visual density, tactile response, skeleton loaders
 */

document.addEventListener('DOMContentLoaded', () => {
  const productImages = window.CobeProductImages;
  // State
  let allProducts = [];
  let currentBrands = [];
  let currentCategories = [];
  let currentTheme = localStorage.getItem('cobe_theme') || 'denim';
  if (currentTheme !== 'light') currentTheme = 'denim';
  let activeStatus = 'all';
  let activeBrand = 'all';
  let activeCategory = 'all';
  let activeSize = 'all';
  let activeSort = 'default';
  let currentSearch = '';
  let currentPage = 1;
  let totalPages = 1;
  let pageSize = 24;
  let totalProductsCount = 0;
  let debounceTimer = null;

  // DOM Elements
  const searchInput = document.getElementById('searchInput');
  const btnClearSearch = document.getElementById('btnClearSearch');
  const productsContainer = document.getElementById('productsContainer');
  const resultsCount = document.getElementById('resultsCount');
  const statusTabs = document.getElementById('statusTabs');
  const brandTabs = document.getElementById('brandTabs');
  const categoryChips = document.getElementById('categoryChips');
  const sortSelect = document.getElementById('sortSelect');
  const btnThemeToggle = document.getElementById('btnThemeToggle');
  const themeIconSun = document.getElementById('themeIconSun');
  const themeIconMoon = document.getElementById('themeIconMoon');
  const statusSyncText = document.getElementById('statusSyncText');
  const statTotalModels = document.getElementById('statTotalModels');
  const statTotalStock = document.getElementById('statTotalStock');
  const toastEl = document.getElementById('toast');
  const toastText = document.getElementById('toastText');

  // Pagination Elements
  const paginationContainer = document.getElementById('paginationContainer');
  const paginationNav = document.getElementById('paginationNav');
  const pageRangeStart = document.getElementById('pageRangeStart');
  const pageRangeEnd = document.getElementById('pageRangeEnd');
  const pageTotalCount = document.getElementById('pageTotalCount');
  const limitSelect = document.getElementById('limitSelect');

  // Lightbox Elements
  const imageLightbox = document.getElementById('imageLightbox');
  const lightboxImg = document.getElementById('lightboxImg');
  const lightboxTitle = document.getElementById('lightboxTitle');
  const lightboxSku = document.getElementById('lightboxSku');
  const lightboxDesc = document.getElementById('lightboxDesc');
  const lightboxStock = document.getElementById('lightboxStock');
  const btnCloseLightbox = document.getElementById('btnCloseLightbox');
  const lightboxBackdrop = document.getElementById('lightboxBackdrop');
  const btnDownloadImg = document.getElementById('btnDownloadImg');
  const btnCopySkuModal = document.getElementById('btnCopySkuModal');
  const btnRefreshImageModal = document.getElementById('btnRefreshImageModal');
  const btnReportStockModal = document.getElementById('btnReportStockModal');
  let currentLightboxProduct = null;
  let adminToken = sessionStorage.getItem('cobe_admin_token') || '';
  let staffUser = null;
  let staffCsrfToken = '';
  let isAdminMode = Boolean(adminToken);
  const refreshingImageSkus = new Set();
  let wasImagesRunning = false;

  // Staff Auth DOM Elements
  const btnStaffLogin = document.getElementById('btnStaffLogin');
  const staffAccountWrap = document.getElementById('staffAccountWrap');
  const btnStaffMenuToggle = document.getElementById('btnStaffMenuToggle');
  const staffDisplayNameLabel = document.getElementById('staffDisplayNameLabel');
  const staffAccountDropdown = document.getElementById('staffAccountDropdown');
  const staffMenuFullName = document.getElementById('staffMenuFullName');
  const staffMenuRoleBadge = document.getElementById('staffMenuRoleBadge');
  const menuAdminStaffLink = document.getElementById('menuAdminStaffLink');
  const menuAdminReportsLink = document.getElementById('menuAdminReportsLink');
  const menuMyReportsBtn = document.getElementById('menuMyReportsBtn');
  const staffUnreadBadge = document.getElementById('staffUnreadBadge');
  const menuChangePasswordBtn = document.getElementById('menuChangePasswordBtn');
  const menuLogoutBtn = document.getElementById('menuLogoutBtn');

  // Stock Report & My Reports DOM Elements
  const stockReportModal = document.getElementById('stockReportModal');
  const stockReportBackdrop = document.getElementById('stockReportBackdrop');
  const btnCloseStockReport = document.getElementById('btnCloseStockReport');
  const stockReportModalTitle = document.getElementById('stockReportModalTitle');
  const stockReportModalSubtitle = document.getElementById('stockReportModalSubtitle');
  const srProductImg = document.getElementById('srProductImg');
  [lightboxImg, srProductImg].filter(Boolean).forEach(image => {
    image.addEventListener('error', () => productImages.error(image));
  });
  const srProductSku = document.getElementById('srProductSku');
  const srProductName = document.getElementById('srProductName');
  const srProductRef = document.getElementById('srProductRef');
  const stockReportForm = document.getElementById('stockReportForm');
  const srTypeTabs = document.getElementById('srTypeTabs');
  const srPaneAvailableSizes = document.getElementById('srPaneAvailableSizes');
  const srPaneSizeQuantities = document.getElementById('srPaneSizeQuantities');
  const srPaneTotalQuantity = document.getElementById('srPaneTotalQuantity');
  const srAvailableSizesList = document.getElementById('srAvailableSizesList');
  const srSizeQuantitiesList = document.getElementById('srSizeQuantitiesList');
  const srTotalQtyInput = document.getElementById('srTotalQtyInput');
  const srCountedAt = document.getElementById('srCountedAt');
  const srScope = document.getElementById('srScope');
  const srNote = document.getElementById('srNote');
  const srFormFeedback = document.getElementById('srFormFeedback');
  const srConfirmStep = document.getElementById('srConfirmStep');
  const srConfirmSummary = document.getElementById('srConfirmSummary');
  const srConfirmFeedback = document.getElementById('srConfirmFeedback');
  const btnSrBackEdit = document.getElementById('btnSrBackEdit');
  const btnSrFinalSubmit = document.getElementById('btnSrFinalSubmit');

  const myReportsModal = document.getElementById('myReportsModal');
  const myReportsBackdrop = document.getElementById('myReportsBackdrop');
  const btnCloseMyReports = document.getElementById('btnCloseMyReports');
  const myReportsListView = document.getElementById('myReportsListView');
  const myReportsDetailView = document.getElementById('myReportsDetailView');
  const myReportsStatusFilter = document.getElementById('myReportsStatusFilter');
  const btnRefreshMyReports = document.getElementById('btnRefreshMyReports');
  const myReportsListBody = document.getElementById('myReportsListBody');
  const myReportsPageInfo = document.getElementById('myReportsPageInfo');
  const btnMyReportsPrev = document.getElementById('btnMyReportsPrev');
  const btnMyReportsNext = document.getElementById('btnMyReportsNext');
  const btnBackMyReportsList = document.getElementById('btnBackMyReportsList');
  const myReportDetailContent = document.getElementById('myReportDetailContent');

  let srState = {
    product: null,
    resubmitReportId: null,
    reportType: 'available_sizes',
    pendingPayload: null,
    idempotencyKey: ''
  };
  let myReportsPage = 1;
  let myReportsTotalPages = 1;

  const staffLoginModal = document.getElementById('staffLoginModal');
  const staffLoginBackdrop = document.getElementById('staffLoginBackdrop');
  const btnCloseStaffLogin = document.getElementById('btnCloseStaffLogin');
  const staffLoginForm = document.getElementById('staffLoginForm');
  const staffLoginUsername = document.getElementById('staffLoginUsername');
  const staffLoginPassword = document.getElementById('staffLoginPassword');
  const staffLoginFeedback = document.getElementById('staffLoginFeedback');
  const btnSubmitStaffLogin = document.getElementById('btnSubmitStaffLogin');

  const staffChangePasswordModal = document.getElementById('staffChangePasswordModal');
  const staffChangePwBackdrop = document.getElementById('staffChangePwBackdrop');
  const btnCloseStaffChangePw = document.getElementById('btnCloseStaffChangePw');
  const staffForcePwNotice = document.getElementById('staffForcePwNotice');
  const staffChangePasswordForm = document.getElementById('staffChangePasswordForm');
  const staffCurrentPassword = document.getElementById('staffCurrentPassword');
  const staffNewPassword = document.getElementById('staffNewPassword');
  const staffConfirmPassword = document.getElementById('staffConfirmPassword');
  const staffChangePwFeedback = document.getElementById('staffChangePwFeedback');
  const btnSubmitChangePw = document.getElementById('btnSubmitChangePw');
  const staffForcePwActions = document.getElementById('staffForcePwActions');
  const btnForcePwLogout = document.getElementById('btnForcePwLogout');
  const btnForcePwBackPublic = document.getElementById('btnForcePwBackPublic');

  // Extension Modal Elements
  const btnPartnerApi = document.getElementById('btnPartnerApi');
  const btnOpenExtModal = document.getElementById('btnOpenExtModal');
  const extensionModal = document.getElementById('extensionModal');
  const extensionModalBackdrop = document.getElementById('extensionModalBackdrop');
  const btnCloseExtensionModal = document.getElementById('btnCloseExtensionModal');
  const btnOpenExtGuideFromSync = document.getElementById('btnOpenExtGuideFromSync');
  const btnCopyExtUrl = document.getElementById('btnCopyExtUrl');
  const btnDownloadZipMain = document.getElementById('btnDownloadZipMain');

  // Admin Modal Elements
  const btnOpenSync = document.getElementById('btnOpenSync');
  const syncModal = document.getElementById('syncModal');
  const syncModalBackdrop = document.getElementById('syncModalBackdrop');
  const btnCloseSyncModal = document.getElementById('btnCloseSyncModal');
  const modalLastSyncTime = document.getElementById('modalLastSyncTime');
  const modalTotalItems = document.getElementById('modalTotalItems');
  const btnTriggerDemoSync = document.getElementById('btnTriggerDemoSync');
  const btnTriggerTokenSync = document.getElementById('btnTriggerTokenSync');
  const btnImportJson = document.getElementById('btnImportJson');
  const tokenInput = document.getElementById('tokenInput');
  const syncFeedback = document.getElementById('syncFeedback');

  // Live Sync & Image Fill Progress Tracker Elements
  const syncProgressCard = document.getElementById('syncProgressCard');
  const syncProgressTitle = document.getElementById('syncProgressTitle');
  const syncProgressPercent = document.getElementById('syncProgressPercent');
  const syncProgressBar = document.getElementById('syncProgressBar');
  const syncProgressDetail = document.getElementById('syncProgressDetail');
  const syncProgressElapsed = document.getElementById('syncProgressElapsed');
  const syncImageExtraRow = document.getElementById('syncImageExtraRow');
  const statImgProcessed = document.getElementById('statImgProcessed');
  const statImgAlreadyReady = document.getElementById('statImgAlreadyReady');
  const statImgFilled = document.getElementById('statImgFilled');
  const statImgSkipped = document.getElementById('statImgSkipped');
  const btnCancelFillImages = document.getElementById('btnCancelFillImages');
  const btnStartFillImages = document.getElementById('btnStartFillImages');
  const adminLockedState = document.getElementById('adminLockedState');
  const adminUnlockedState = document.getElementById('adminUnlockedState');
  const adminPinInput = document.getElementById('adminPinInput');
  const btnUnlockAdmin = document.getElementById('btnUnlockAdmin');
  const btnLockAdmin = document.getElementById('btnLockAdmin');
  let progressPollingTimer = null;

  // Live Session Checker Elements
  const sessionCheckerCard = document.getElementById('sessionCheckerCard');
  const sessionIndicator = document.getElementById('sessionIndicator');
  const sessionStatusBadge = document.getElementById('sessionStatusBadge');
  const sessionStatusDesc = document.getElementById('sessionStatusDesc');
  const btnCheckSession = document.getElementById('btnCheckSession');

  // Initialize
  init();

  async function init() {
    applyTheme(currentTheme);
    updateAdminUI();
    setupEventListeners();
    renderSkeletons();
    await restoreStaffSession();
    await loadStats();
    await fetchProducts();
  }

  function isStaffLoggedInActive() {
    return Boolean(staffUser && !staffUser.mustChangePassword && staffCsrfToken);
  }

  function hasStaffAdminSession() {
    return Boolean(staffUser && staffUser.role === 'admin' && !staffUser.mustChangePassword && staffCsrfToken);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatVietnamDateTime(isoStr) {
    if (!isoStr) return '—';
    try {
      return new Intl.DateTimeFormat('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      }).format(new Date(isoStr));
    } catch (e) {
      return isoStr;
    }
  }

  function toLocalDatetimeInputValue(date = new Date()) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  async function refreshUnreadReportsBadge() {
    if (!isStaffLoggedInActive() || !staffUnreadBadge) {
      if (staffUnreadBadge) staffUnreadBadge.style.display = 'none';
      document.dispatchEvent(new CustomEvent('cobe:report-unread', { detail: 0 }));
      return;
    }
    try {
      const res = await fetch('/api/stock-reports?page=1&limit=1', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      const count = Number(data.unreadCount || 0);
      document.dispatchEvent(new CustomEvent('cobe:report-unread', { detail: count }));
      if (count > 0) {
        staffUnreadBadge.textContent = String(count);
        staffUnreadBadge.style.display = 'inline-block';
      } else {
        staffUnreadBadge.style.display = 'none';
      }
    } catch (e) {}
  }

  function updateAdminUI() {
    const showAdminHeaderTools = hasStaffAdminSession();
    if (btnPartnerApi) btnPartnerApi.style.display = showAdminHeaderTools ? 'inline-flex' : 'none';
    if (btnOpenExtModal) btnOpenExtModal.style.display = showAdminHeaderTools ? 'inline-flex' : 'none';
    if (btnOpenSync) btnOpenSync.style.display = showAdminHeaderTools ? 'inline-flex' : 'none';

    isAdminMode = Boolean(adminToken) || showAdminHeaderTools;
    if (adminLockedState) adminLockedState.style.display = isAdminMode ? 'none' : 'flex';
    if (adminUnlockedState) adminUnlockedState.style.display = isAdminMode ? 'flex' : 'none';
    if (btnRefreshImageModal) {
      btnRefreshImageModal.style.display = isAdminMode && currentLightboxProduct ? 'inline-flex' : 'none';
    }
    if (btnReportStockModal) {
      btnReportStockModal.style.display = isStaffLoggedInActive() && currentLightboxProduct ? 'inline-flex' : 'none';
    }
  }

  function updateStaffAuthUI() {
    if (staffUser) {
      if (btnStaffLogin) btnStaffLogin.style.display = 'none';
      if (staffAccountWrap) staffAccountWrap.style.display = 'inline-block';
      if (staffDisplayNameLabel) staffDisplayNameLabel.textContent = staffUser.displayName || staffUser.username;
      if (staffMenuFullName) staffMenuFullName.textContent = staffUser.displayName || staffUser.username;
      if (staffMenuRoleBadge) {
        staffMenuRoleBadge.textContent = staffUser.role === 'admin' ? 'ADMIN' : 'STAFF';
        staffMenuRoleBadge.classList.toggle('is-admin', staffUser.role === 'admin');
      }
      if (menuAdminStaffLink) {
        menuAdminStaffLink.style.display =
          staffUser.role === 'admin' && !staffUser.mustChangePassword ? 'flex' : 'none';
      }
      if (menuAdminReportsLink) {
        menuAdminReportsLink.style.display =
          staffUser.role === 'admin' && !staffUser.mustChangePassword ? 'flex' : 'none';
      }
      if (menuMyReportsBtn) {
        menuMyReportsBtn.style.display = !staffUser.mustChangePassword ? 'flex' : 'none';
      }
      refreshUnreadReportsBadge();
    } else {
      if (btnStaffLogin) btnStaffLogin.style.display = 'inline-flex';
      if (staffAccountWrap) staffAccountWrap.style.display = 'none';
      if (staffAccountDropdown) staffAccountDropdown.style.display = 'none';
      if (staffUnreadBadge) staffUnreadBadge.style.display = 'none';
    }
    if (!staffUser && myReportsModal?.style.display === 'flex') {
      closeMyReportsModal();
      if (myReportsListBody) myReportsListBody.textContent = '';
      if (myReportDetailContent) myReportDetailContent.textContent = '';
    }
    updateAdminUI();
    document.dispatchEvent(new CustomEvent('cobe:staff-state', { detail: {
      authenticated: isStaffLoggedInActive(),
      displayName: staffUser ? (staffUser.displayName || staffUser.username) : '',
      role: staffUser?.role || '',
      mustChangePassword: Boolean(staffUser?.mustChangePassword)
    } }));
  }

  function openStaffLoginModal() {
    if (!staffLoginModal) return;
    if (staffLoginFeedback) staffLoginFeedback.style.display = 'none';
    if (staffLoginForm) staffLoginForm.reset();
    if (staffLoginPassword) staffLoginPassword.type = 'password';
    const eyeOpen = document.getElementById('iconEyeOpen');
    const eyeClosed = document.getElementById('iconEyeClosed');
    if (eyeOpen) eyeOpen.style.display = 'block';
    if (eyeClosed) eyeClosed.style.display = 'none';
    staffLoginModal.style.display = 'flex';
    if (staffLoginUsername) staffLoginUsername.focus();
  }

  function closeStaffLoginModal() {
    if (staffLoginModal) staffLoginModal.style.display = 'none';
  }

  function openStaffChangePwModal(forced = false) {
    if (!staffChangePasswordModal) return;
    if (staffChangePwFeedback) staffChangePwFeedback.style.display = 'none';
    if (staffChangePasswordForm) staffChangePasswordForm.reset();
    if (staffForcePwNotice) staffForcePwNotice.style.display = forced ? 'block' : 'none';
    if (staffForcePwActions) staffForcePwActions.style.display = forced ? 'flex' : 'none';
    if (btnCloseStaffChangePw) btnCloseStaffChangePw.style.display = forced ? 'none' : 'inline-flex';
    staffChangePasswordModal.dataset.forced = forced ? '1' : '0';
    staffChangePasswordModal.style.display = 'flex';
    if (staffCurrentPassword) staffCurrentPassword.focus();
  }

  function closeStaffChangePwModal() {
    if (!staffChangePasswordModal) return;
    if (staffChangePasswordModal.dataset.forced === '1') return;
    staffChangePasswordModal.style.display = 'none';
  }

  async function restoreStaffSession() {
    try {
      const res = await fetch('/api/staff-auth/me', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!res.ok) {
        staffUser = null;
        staffCsrfToken = '';
        updateStaffAuthUI();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (data.success && data.authenticated && data.user) {
        staffUser = data.user;
        staffCsrfToken = data.csrfToken || '';
        updateStaffAuthUI();
        if (staffUser.mustChangePassword) {
          openStaffChangePwModal(true);
        }
      } else {
        staffUser = null;
        staffCsrfToken = '';
        updateStaffAuthUI();
      }
    } catch (e) {
      staffUser = null;
      staffCsrfToken = '';
      updateStaffAuthUI();
    }
  }

  async function performStaffLogout() {
    if (!navigator.onLine) {
      showToast('Cần kết nối mạng để đăng xuất an toàn.');
      return;
    }
    try {
      const response = await fetch('/api/staff-auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': staffCsrfToken
        },
        body: '{}'
      });
      if (!response.ok && response.status !== 401) {
        showToast('Chưa thể đăng xuất. Vui lòng thử lại.');
        return;
      }
    } catch (e) {
      showToast('Chưa thể đăng xuất do lỗi kết nối. Vui lòng thử lại.');
      return;
    }
    staffUser = null;
    staffCsrfToken = '';
    if (staffChangePasswordModal) {
      staffChangePasswordModal.dataset.forced = '0';
      staffChangePasswordModal.style.display = 'none';
    }
    updateStaffAuthUI();
    renderProducts(allProducts);
    showToast('Đã đăng xuất tài khoản nhân viên.');
  }

  // Helper: Kiểm tra phiên đăng nhập MShopKeeper (LevelDB hoặc Token nhập vào)
  async function checkSessionStatus(opts = {}) {
    const silent = Boolean(opts.silent);
    if (!sessionCheckerCard || !sessionIndicator || !sessionStatusBadge || !sessionStatusDesc) return { valid: false };

    // Chỉ đổi giao diện nút khi người dùng chủ động bấm (không làm đơ nút khi chạy ngầm)
    if (btnCheckSession && !silent) {
      btnCheckSession.disabled = true;
      btnCheckSession.innerHTML = '<span class="btn-spinner-mini"></span> <span>Đang kiểm tra...</span>';
    }

    sessionCheckerCard.classList.remove('valid', 'expired');
    sessionIndicator.className = 'session-pulse-indicator loading';
    sessionStatusBadge.className = 'session-status-badge loading';
    sessionStatusBadge.textContent = 'Đang kiểm tra...';
    sessionStatusDesc.textContent = 'Đang gửi tín hiệu kiểm tra tới MShopKeeper...';

    let inputToken = tokenInput ? tokenInput.value.trim() : '';
    if (inputToken) {
      // Làm sạch token: xóa khoảng trắng, xuống dòng và ngoặc kép nếu có
      inputToken = inputToken.replace(/[\r\n]+/g, '').replace(/^["']|["']$/g, '').replace(/^Bearer\s+/i, '').trim();
    }

    try {
      let res;
      if (inputToken) {
        res = await fetch('/api/sync/check-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: inputToken })
        });
      } else {
        res = await fetch('/api/sync/check-session');
      }

      const data = await res.json();

      if (data.success && data.valid) {
        sessionCheckerCard.classList.remove('expired');
        sessionCheckerCard.classList.add('valid');
        sessionIndicator.className = 'session-pulse-indicator valid';
        sessionStatusBadge.className = 'session-status-badge valid';
        sessionStatusBadge.textContent = data.browser ? `Hợp lệ (${data.browser}) ✓` : 'Hợp lệ ✓';
        sessionStatusDesc.textContent = 'Phiên đăng nhập còn hạn, sẵn sàng đồng bộ tồn kho!';

        if (tokenInput && !tokenInput.value.trim() && data.token) {
          tokenInput.value = data.token;
        }

        if (!silent) {
          showToast('Phiên đăng nhập MShopKeeper hợp lệ!');
        }
        return { valid: true, token: data.token };
      } else if (data.expired) {
        sessionCheckerCard.classList.remove('valid');
        sessionCheckerCard.classList.add('expired');
        sessionIndicator.className = 'session-pulse-indicator expired';
        sessionStatusBadge.className = 'session-status-badge expired';
        sessionStatusBadge.textContent = 'Hết hạn ⚠';
        sessionStatusDesc.textContent = 'Phiên đã hết hạn. Hãy mở tab cobedenim.mshopkeeper.vn trên Chrome để làm mới phiên.';
        if (!silent) {
          showToast('Phiên đăng nhập MShopKeeper đã hết hạn!', 'error');
        }
        return { valid: false, expired: true };
      } else {
        sessionCheckerCard.classList.remove('valid');
        sessionCheckerCard.classList.add('expired');
        sessionIndicator.className = 'session-pulse-indicator expired';
        sessionStatusBadge.className = 'session-status-badge expired';
        sessionStatusBadge.textContent = 'Chưa sẵn sàng';
        sessionStatusDesc.textContent = data.message || 'Chưa tìm thấy phiên đăng nhập. Vui lòng dán token hoặc mở Chrome.';
        if (!silent) {
          showToast(data.message || 'Chưa xác thực được phiên đăng nhập', 'error');
        }
        return { valid: false, message: data.message };
      }
    } catch (err) {
      sessionCheckerCard.classList.remove('valid');
      sessionCheckerCard.classList.add('expired');
      sessionIndicator.className = 'session-pulse-indicator expired';
      sessionStatusBadge.className = 'session-status-badge expired';
      sessionStatusBadge.textContent = 'Lỗi kết nối';
      sessionStatusDesc.textContent = 'Không thể kết nối đến máy chủ để kiểm tra phiên.';
      if (!silent) {
        showToast('Lỗi kiểm tra phiên: ' + err.message, 'error');
      }
      return { valid: false, error: err.message };
    } finally {
      if (btnCheckSession) {
        btnCheckSession.disabled = false;
        btnCheckSession.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="btn-svg-mini"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg><span>Kiểm Tra Phiên</span>';
      }
    }
  }

  // Setup Event Listeners
  function setupEventListeners() {
    document.addEventListener('cobe:mobile-action', event => {
      switch (event.detail) {
        case 'login': openStaffLoginModal(); break;
        case 'lookup': closeMyReportsModal(); break;
        case 'reports':
          if (isStaffLoggedInActive()) openMyReportsModal();
          else openStaffLoginModal();
          break;
        case 'password':
          if (staffUser) openStaffChangePwModal(Boolean(staffUser.mustChangePassword));
          else openStaffLoginModal();
          break;
        case 'logout': performStaffLogout(); break;
        case 'sync': if (hasStaffAdminSession()) openSyncModal(); break;
        case 'extension': openExtensionModal(); break;
        case 'session': restoreStaffSession(); break;
      }
    });
    // Search input with debounce
    searchInput.addEventListener('input', (e) => {
      currentSearch = e.target.value.trim();
      currentPage = 1;
      btnClearSearch.style.display = currentSearch ? 'flex' : 'none';
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchProducts();
      }, 180);
    });

    btnClearSearch.addEventListener('click', () => {
      searchInput.value = '';
      currentSearch = '';
      currentPage = 1;
      btnClearSearch.style.display = 'none';
      searchInput.focus();
      fetchProducts();
    });

    // Dedicated Size Search Input beside main search input
    const sizeInput = document.getElementById('sizeInput');
    const btnClearSize = document.getElementById('btnClearSize');
    let sizeDebounceTimer = null;

    if (sizeInput) {
      sizeInput.addEventListener('input', (e) => {
        const val = e.target.value.trim();
        btnClearSize.style.display = val ? 'flex' : 'none';
        activeSize = val || 'all';
        currentPage = 1;

        clearTimeout(sizeDebounceTimer);
        sizeDebounceTimer = setTimeout(() => {
          fetchProducts();
        }, 180);
      });

      btnClearSize.addEventListener('click', () => {
        sizeInput.value = '';
        btnClearSize.style.display = 'none';
        activeSize = 'all';
        currentPage = 1;
        sizeInput.focus();
        fetchProducts();
      });
    }

    // Status segment tabs
    statusTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.segment-btn');
      if (!btn) return;
      document.querySelectorAll('.segment-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeStatus = btn.dataset.status;
      currentPage = 1;
      fetchProducts();
    });

    // Sort dropdown
    sortSelect.addEventListener('change', (e) => {
      activeSort = e.target.value;
      currentPage = 1;
      fetchProducts();
    });

    // Brand tabs click delegation
    if (brandTabs) {
      brandTabs.addEventListener('click', (e) => {
        const btn = e.target.closest('.brand-btn');
        if (!btn) return;
        document.querySelectorAll('.brand-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeBrand = btn.dataset.brand;
        activeCategory = 'all'; // Reset subcategory when brand changes
        currentPage = 1;
        fetchProducts();
      });
    }

    // Category pills click delegation
    categoryChips.addEventListener('click', (e) => {
      const btn = e.target.closest('.pill-btn');
      if (!btn) return;
      document.querySelectorAll('.pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeCategory = btn.dataset.category;
      currentPage = 1;
      fetchProducts();
    });

    // Pagination nav button delegation
    if (paginationNav) {
      paginationNav.addEventListener('click', (e) => {
        const btn = e.target.closest('.page-btn');
        if (!btn || btn.disabled) return;
        const targetPage = parseInt(btn.dataset.page, 10);
        if (targetPage && targetPage !== currentPage && targetPage >= 1 && targetPage <= totalPages) {
          currentPage = targetPage;
          fetchProducts();
          const anchor = document.getElementById('productsContainer');
          if (anchor) {
            anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
      });
    }

    // Limit select change
    if (limitSelect) {
      limitSelect.addEventListener('change', (e) => {
        pageSize = e.target.value === 'all' ? 'all' : parseInt(e.target.value, 10);
        currentPage = 1;
        fetchProducts();
      });
    }

    // Toggle Light / Dark Mode directly
    if (btnThemeToggle) {
      btnThemeToggle.addEventListener('click', () => {
        const newTheme = currentTheme === 'light' ? 'denim' : 'light';
        applyTheme(newTheme);
        showToast(newTheme === 'light' ? 'Đã chuyển sang giao diện Sáng' : 'Đã chuyển sang giao diện Tối');
      });
    }

    // Floating Back to Top Button
    const btnScrollTop = document.getElementById('btnScrollTop');
    if (btnScrollTop) {
      window.addEventListener('scroll', () => {
        if (window.scrollY > 280) {
          btnScrollTop.classList.add('visible');
        } else {
          btnScrollTop.classList.remove('visible');
        }
      }, { passive: true });

      btnScrollTop.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }

    // Lightbox events
    btnCloseLightbox.addEventListener('click', closeLightbox);
    lightboxBackdrop.addEventListener('click', closeLightbox);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeLightbox();
        closeSyncModal();
        closeExtensionModal();
      }
    });

    btnCopySkuModal.addEventListener('click', () => {
      if (currentLightboxProduct) {
        copyToClipboard(currentLightboxProduct.sku, `Đã copy mã: ${currentLightboxProduct.sku}`);
      }
    });

    if (btnRefreshImageModal) {
      btnRefreshImageModal.addEventListener('click', () => {
        if (currentLightboxProduct) {
          window.refreshProductImage(currentLightboxProduct.sku, btnRefreshImageModal);
        }
      });
    }

    async function handleAdminUnlock() {
      const pin = adminPinInput ? adminPinInput.value.trim() : '';
      if (!pin) {
        showSyncFeedback('Vui lòng nhập mã PIN Admin.', 'error');
        if (adminPinInput) adminPinInput.focus();
        return;
      }
      if (btnUnlockAdmin) btnUnlockAdmin.disabled = true;
      try {
        const res = await fetch('/api/sync/verify-pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin })
        });
        const data = await res.json();
        if (res.ok && data.success) {
          adminToken = data.adminToken || '';
          isAdminMode = Boolean(adminToken);
          if (adminToken) sessionStorage.setItem('cobe_admin_token', adminToken);
          if (adminPinInput) adminPinInput.value = '';
          updateAdminUI();
          renderProducts(allProducts);
          showSyncFeedback(data.message || 'Đã bật quyền Admin!', 'success');
          showToast('Đã bật quyền Quản trị!');
        } else {
          showSyncFeedback(data.message || 'Mã PIN Admin không đúng.', 'error');
        }
      } catch (err) {
        showSyncFeedback('Lỗi kết nối khi xác thực Admin: ' + err.message, 'error');
      } finally {
        if (btnUnlockAdmin) btnUnlockAdmin.disabled = false;
      }
    }

    if (btnUnlockAdmin) {
      btnUnlockAdmin.addEventListener('click', handleAdminUnlock);
    }
    if (adminPinInput) {
      adminPinInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handleAdminUnlock();
      });
    }
    if (btnLockAdmin) {
      btnLockAdmin.addEventListener('click', () => {
        adminToken = '';
        isAdminMode = false;
        sessionStorage.removeItem('cobe_admin_token');
        updateAdminUI();
        renderProducts(allProducts);
        showToast('Đã khóa chế độ Quản trị.');
      });
    }

    // Staff Auth Events
    if (btnStaffLogin) {
      btnStaffLogin.addEventListener('click', openStaffLoginModal);
    }
    if (btnCloseStaffLogin) {
      btnCloseStaffLogin.addEventListener('click', closeStaffLoginModal);
    }
    if (staffLoginBackdrop) {
      staffLoginBackdrop.addEventListener('click', closeStaffLoginModal);
    }
    const btnToggleLoginPassword = document.getElementById('btnToggleLoginPassword');
    if (btnToggleLoginPassword && staffLoginPassword) {
      btnToggleLoginPassword.addEventListener('click', () => {
        const show = staffLoginPassword.type === 'password';
        staffLoginPassword.type = show ? 'text' : 'password';
        const eyeOpen = document.getElementById('iconEyeOpen');
        const eyeClosed = document.getElementById('iconEyeClosed');
        if (eyeOpen) eyeOpen.style.display = show ? 'none' : 'block';
        if (eyeClosed) eyeClosed.style.display = show ? 'block' : 'none';
        btnToggleLoginPassword.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
      });
    }
    if (btnStaffMenuToggle && staffAccountDropdown) {
      btnStaffMenuToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = staffAccountDropdown.style.display === 'block';
        staffAccountDropdown.style.display = isOpen ? 'none' : 'block';
        btnStaffMenuToggle.setAttribute('aria-expanded', String(!isOpen));
      });
      document.addEventListener('click', (e) => {
        if (staffAccountWrap && !staffAccountWrap.contains(e.target)) {
          staffAccountDropdown.style.display = 'none';
          btnStaffMenuToggle.setAttribute('aria-expanded', 'false');
        }
      });
    }
    if (menuChangePasswordBtn) {
      menuChangePasswordBtn.addEventListener('click', () => {
        if (staffAccountDropdown) staffAccountDropdown.style.display = 'none';
        openStaffChangePwModal(Boolean(staffUser && staffUser.mustChangePassword));
      });
    }
    if (menuLogoutBtn) {
      menuLogoutBtn.addEventListener('click', () => {
        if (staffAccountDropdown) staffAccountDropdown.style.display = 'none';
        performStaffLogout();
      });
    }
    if (menuMyReportsBtn) {
      menuMyReportsBtn.addEventListener('click', () => {
        if (staffAccountDropdown) staffAccountDropdown.style.display = 'none';
        openMyReportsModal();
      });
    }
    if (btnReportStockModal) {
      btnReportStockModal.addEventListener('click', () => {
        if (currentLightboxProduct) {
          window.openStockReportModal(currentLightboxProduct.sku);
        }
      });
    }
    if (btnCloseStockReport) btnCloseStockReport.addEventListener('click', closeStockReportModal);
    if (stockReportBackdrop) stockReportBackdrop.addEventListener('click', closeStockReportModal);
    if (btnCloseMyReports) btnCloseMyReports.addEventListener('click', closeMyReportsModal);
    if (myReportsBackdrop) myReportsBackdrop.addEventListener('click', closeMyReportsModal);
    if (myReportsStatusFilter) {
      myReportsStatusFilter.addEventListener('change', () => {
        myReportsPage = 1;
        loadMyReportsList();
      });
    }
    if (btnRefreshMyReports) btnRefreshMyReports.addEventListener('click', loadMyReportsList);
    if (btnMyReportsPrev) {
      btnMyReportsPrev.addEventListener('click', () => {
        if (myReportsPage > 1) { myReportsPage--; loadMyReportsList(); }
      });
    }
    if (btnMyReportsNext) {
      btnMyReportsNext.addEventListener('click', () => {
        if (myReportsPage < myReportsTotalPages) { myReportsPage++; loadMyReportsList(); }
      });
    }
    if (btnBackMyReportsList) {
      btnBackMyReportsList.addEventListener('click', () => {
        myReportsDetailView.style.display = 'none';
        myReportsListView.style.display = 'block';
      });
    }

    if (srTypeTabs) {
      srTypeTabs.addEventListener('click', (e) => {
        const btn = e.target.closest('.sr-type-btn');
        if (!btn) return;
        setStockReportType(btn.dataset.type, true);
      });
    }
    if (btnSrBackEdit) {
      btnSrBackEdit.addEventListener('click', () => {
        srConfirmStep.style.display = 'none';
        stockReportForm.style.display = 'flex';
        if (srConfirmFeedback) srConfirmFeedback.style.display = 'none';
      });
    }
    if (stockReportForm) {
      stockReportForm.addEventListener('submit', (e) => {
        e.preventDefault();
        handleStockReportPreview();
      });
    }
    if (btnSrFinalSubmit) {
      btnSrFinalSubmit.addEventListener('click', submitStockReportFinal);
    }
    if (btnCloseStaffChangePw) {
      btnCloseStaffChangePw.addEventListener('click', closeStaffChangePwModal);
    }
    if (staffChangePwBackdrop) {
      staffChangePwBackdrop.addEventListener('click', closeStaffChangePwModal);
    }
    if (btnForcePwLogout) {
      btnForcePwLogout.addEventListener('click', performStaffLogout);
    }
    if (btnForcePwBackPublic) {
      btnForcePwBackPublic.addEventListener('click', () => {
        if (staffChangePasswordModal) {
          staffChangePasswordModal.dataset.forced = '0';
          staffChangePasswordModal.style.display = 'none';
        }
      });
    }

    if (staffLoginForm) {
      staffLoginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = staffLoginUsername ? staffLoginUsername.value.trim() : '';
        const password = staffLoginPassword ? staffLoginPassword.value : '';
        if (staffLoginFeedback) staffLoginFeedback.style.display = 'none';
        if (btnSubmitStaffLogin) {
          btnSubmitStaffLogin.disabled = true;
          btnSubmitStaffLogin.textContent = 'Đang đăng nhập...';
        }

        try {
          const res = await fetch('/api/staff-auth/login', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.success) {
            if (staffLoginFeedback) {
              staffLoginFeedback.textContent = data.message || 'Đăng nhập thất bại.';
              staffLoginFeedback.className = 'feedback-banner error';
              staffLoginFeedback.style.display = 'block';
            }
            return;
          }

          staffUser = data.user;
          staffCsrfToken = data.csrfToken || '';
          closeStaffLoginModal();
          updateStaffAuthUI();
          renderProducts(allProducts);
          showToast(`Xin chào ${staffUser.displayName || staffUser.username}!`);

          if (staffUser.mustChangePassword) {
            openStaffChangePwModal(true);
          }
        } catch (err) {
          if (staffLoginFeedback) {
            staffLoginFeedback.textContent = 'Lỗi kết nối máy chủ: ' + err.message;
            staffLoginFeedback.className = 'feedback-banner error';
            staffLoginFeedback.style.display = 'block';
          }
        } finally {
          if (btnSubmitStaffLogin) {
            btnSubmitStaffLogin.disabled = false;
            btnSubmitStaffLogin.textContent = 'Đăng nhập';
          }
        }
      });
    }

    if (staffChangePasswordForm) {
      staffChangePasswordForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const currentPassword = staffCurrentPassword ? staffCurrentPassword.value : '';
        const newPassword = staffNewPassword ? staffNewPassword.value : '';
        const confirmPassword = staffConfirmPassword ? staffConfirmPassword.value : '';
        if (staffChangePwFeedback) staffChangePwFeedback.style.display = 'none';

        if (newPassword !== confirmPassword) {
          if (staffChangePwFeedback) {
            staffChangePwFeedback.textContent = 'Xác nhận mật khẩu mới không khớp.';
            staffChangePwFeedback.className = 'feedback-banner error';
            staffChangePwFeedback.style.display = 'block';
          }
          return;
        }

        if (btnSubmitChangePw) {
          btnSubmitChangePw.disabled = true;
          btnSubmitChangePw.textContent = 'Đang cập nhật...';
        }

        try {
          const res = await fetch('/api/staff-auth/change-password', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              'x-csrf-token': staffCsrfToken
            },
            body: JSON.stringify({ currentPassword, newPassword, confirmPassword })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.success) {
            if (staffChangePwFeedback) {
              staffChangePwFeedback.textContent = data.message || 'Đổi mật khẩu thất bại.';
              staffChangePwFeedback.className = 'feedback-banner error';
              staffChangePwFeedback.style.display = 'block';
            }
            return;
          }

          staffUser = data.user;
          staffCsrfToken = data.csrfToken || staffCsrfToken;
          if (staffChangePasswordModal) {
            staffChangePasswordModal.dataset.forced = '0';
            staffChangePasswordModal.style.display = 'none';
          }
          updateStaffAuthUI();
          renderProducts(allProducts);
          showToast('Đổi mật khẩu thành công!');
        } catch (err) {
          if (staffChangePwFeedback) {
            staffChangePwFeedback.textContent = 'Lỗi kết nối: ' + err.message;
            staffChangePwFeedback.className = 'feedback-banner error';
            staffChangePwFeedback.style.display = 'block';
          }
        } finally {
          if (btnSubmitChangePw) {
            btnSubmitChangePw.disabled = false;
            btnSubmitChangePw.textContent = 'Xác nhận đổi mật khẩu';
          }
        }
      });
    }

    // Extension Modal Events
    if (btnOpenExtModal) {
      btnOpenExtModal.addEventListener('click', openExtensionModal);
    }
    if (btnCloseExtensionModal) {
      btnCloseExtensionModal.addEventListener('click', closeExtensionModal);
    }
    if (extensionModalBackdrop) {
      extensionModalBackdrop.addEventListener('click', closeExtensionModal);
    }
    if (btnOpenExtGuideFromSync) {
      btnOpenExtGuideFromSync.addEventListener('click', () => {
        closeSyncModal();
        openExtensionModal();
      });
    }
    if (btnCopyExtUrl) {
      btnCopyExtUrl.addEventListener('click', () => {
        copyToClipboard('chrome://extensions/', 'Đã sao chép: chrome://extensions/');
      });
    }
    if (btnDownloadZipMain) {
      btnDownloadZipMain.addEventListener('click', () => {
        showToast('Đang tải tiện ích toolCalcCTV.zip...');
      });
    }

    // Sync modal events (mở trực tiếp không cần nhập mã PIN)
    btnOpenSync.addEventListener('click', () => {
      openSyncModal();
    });
    btnCloseSyncModal.addEventListener('click', closeSyncModal);
    syncModalBackdrop.addEventListener('click', closeSyncModal);

    // Sync tab switching
    document.querySelectorAll('.nav-tab').forEach(tabBtn => {
      tabBtn.addEventListener('click', () => {
        document.querySelectorAll('.nav-tab').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-pane').forEach(c => c.classList.remove('active'));
        tabBtn.classList.add('active');
        document.getElementById(`tab-${tabBtn.dataset.tab}`).classList.add('active');
        hideSyncFeedback();
      });
    });

    // Trigger Demo Sync
    btnTriggerDemoSync.addEventListener('click', async () => {
      btnTriggerDemoSync.disabled = true;
      btnTriggerDemoSync.textContent = '⏳ Đang đồng bộ kho...';
      startProgressPolling('sync');
      try {
        const res = await fetch('/api/sync/mshopkeeper', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ demoMode: true })
        });
        const data = await res.json();
        if (data.success) {
          showSyncFeedback(data.message, 'success');
          await loadStats();
          await fetchProducts();
          showToast('Đồng bộ kho thành công!');
        } else {
          showSyncFeedback(data.message, 'error');
        }
      } catch (err) {
        showSyncFeedback('Lỗi kết nối máy chủ', 'error');
      } finally {
        btnTriggerDemoSync.disabled = false;
        btnTriggerDemoSync.textContent = '⚡ Làm Mới Dữ Liệu Kho Tức Thì';
      }
    });

    // Dynamic Bookmarklet Generator (Points directly to current domain/origin)
    const bookmarkletLink = document.getElementById('bookmarkletLink');
    if (bookmarkletLink) {
      const targetOrigin = window.location.origin;
      const bmCode = `javascript:(function(){let t='';try{const keys=['cobedenim_access_token','misa_common_access_token','access_token','token','cobe_token'];for(const k of keys){t=localStorage.getItem(k)||sessionStorage.getItem(k);if(t)break;}if(!t){for(let i=0;i<localStorage.length;i++){const v=localStorage.getItem(localStorage.key(i))||'';if(v.length>60&&(v.startsWith('eyJ')||v.startsWith('Znuh')||v.includes('eyJ')||v.includes('Znuh'))){t=v;break;}}}if(!t){for(let i=0;i<sessionStorage.length;i++){const v=sessionStorage.getItem(sessionStorage.key(i))||'';if(v.length>60&&(v.startsWith('eyJ')||v.startsWith('Znuh')||v.includes('eyJ')||v.includes('Znuh'))){t=v;break;}}}}catch(e){}if(t){t=t.replace(/^Bearer\\s*/i,'').trim();if(navigator.clipboard){navigator.clipboard.writeText(t);}window.open('${targetOrigin}/#token='+encodeURIComponent(t),'_blank');}else{alert('Không tìm thấy token. Hãy mở tab cobedenim.mshopkeeper.vn và đăng nhập rồi thử lại!');}})();`;
      bookmarkletLink.setAttribute('href', bmCode);

      // Khi người dùng bấm trực tiếp vào nút trên trang (thay vì kéo thả)
      bookmarkletLink.addEventListener('click', (e) => {
        e.preventDefault();
        const curTok = tokenInput ? tokenInput.value.trim() : '';
        if (curTok) {
          showToast('Access Token đã có trong ô! Bạn hãy bấm nút "Bắt Đầu Đồng Bộ" bên dưới.');
          if (btnTriggerTokenSync) btnTriggerTokenSync.focus();
        } else {
          showToast('👉 Hãy KÉO nút này thả lên thanh Bookmark (Ctrl+Shift+B) của trình duyệt!', 'info');
        }
      });
    }

    // Auto-fill token from URL hash (Bookmarklet 1-click support)
    if (window.location.hash && window.location.hash.startsWith('#token=')) {
      const incomingToken = decodeURIComponent(window.location.hash.replace('#token=', ''));
      history.replaceState(null, '', window.location.pathname);
      if (tokenInput) {
        tokenInput.value = incomingToken;
      }
      openSyncModal();
      if (btnTriggerTokenSync) {
        btnTriggerTokenSync.disabled = false;
      }
      showToast('✓ Đã nạp Access Token từ Bookmark! Bấm "Bắt đầu đồng bộ" để chạy.');
      // Tự động kiểm tra phiên ngay với token vừa nạp để hiển thị tick xanh
      setTimeout(() => {
        checkSessionStatus({ silent: false });
      }, 100);
    }

    // Button: Kiểm tra phiên đăng nhập
    if (btnCheckSession) {
      btnCheckSession.addEventListener('click', () => {
        checkSessionStatus({ silent: false });
      });
    }

    // Auto-detect token from Chrome/Edge LevelDB with Session Verification
    const btnAutoDetectToken = document.getElementById('btnAutoDetectToken');
    if (btnAutoDetectToken) {
      btnAutoDetectToken.addEventListener('click', async () => {
        btnAutoDetectToken.disabled = true;
        btnAutoDetectToken.textContent = '⏳ Đang quét Chrome & kiểm tra phiên...';
        try {
          const check = await checkSessionStatus({ silent: false });
          if (check && check.valid) {
            showSyncFeedback(`Phiên đăng nhập hợp lệ! Đang bắt đầu đồng bộ tồn kho...`, 'success');
            setTimeout(() => {
              btnTriggerTokenSync.click();
            }, 500);
          } else {
            showSyncFeedback(check && check.message ? check.message : 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Hãy mở tab cobedenim.mshopkeeper.vn trên Chrome rồi thử lại.', 'error');
          }
        } catch (e) {
          showSyncFeedback('Lỗi kết nối máy chủ: ' + e.message, 'error');
        } finally {
          btnAutoDetectToken.disabled = false;
          btnAutoDetectToken.textContent = '🔍 Tự Động Đọc Token Từ Chrome & Đồng Bộ';
        }
      });
    }

    // Excel Drag & Drop Zone
    const excelDropZone = document.getElementById('excelDropZone');
    const excelFileInput = document.getElementById('excelFileInput');

    if (excelDropZone && excelFileInput) {
      excelDropZone.addEventListener('click', () => excelFileInput.click());

      excelDropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        excelDropZone.classList.add('dragover');
      });

      excelDropZone.addEventListener('dragleave', () => {
        excelDropZone.classList.remove('dragover');
      });

      excelDropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        excelDropZone.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          handleExcelFile(e.dataTransfer.files[0]);
        }
      });

      excelFileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          handleExcelFile(e.target.files[0]);
        }
      });
    }

    function handleExcelFile(file) {
      if (!file.name.match(/\.(xlsx|xls)$/i)) {
        showSyncFeedback('Vui lòng chọn file định dạng Excel (.xlsx hoặc .xls)', 'error');
        return;
      }
      showSyncFeedback(`Đang đọc file ${file.name}...`, 'success');
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const res = await fetch('/api/sync/upload-excel', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileData: e.target.result })
          });
          const data = await res.json();
          if (data.success) {
            showSyncFeedback(data.message, 'success');
            await loadStats();
            await fetchProducts();
            showToast('Đã nạp file Excel tồn kho thành công!');
          } else {
            showSyncFeedback(data.message, 'error');
          }
        } catch (err) {
          showSyncFeedback(`Lỗi tải file: ${err.message}`, 'error');
        }
      };
      reader.readAsDataURL(file);
    }

    // Quick Paste Token Button
    const btnQuickPasteToken = document.getElementById('btnQuickPasteToken');
    if (btnQuickPasteToken) {
      btnQuickPasteToken.addEventListener('click', async () => {
        try {
          const clipText = await navigator.clipboard.readText();
          if (clipText && clipText.trim()) {
            tokenInput.value = clipText.trim();
            showToast('Đã dán Token từ Clipboard!');
            checkSessionStatus({ silent: false });
          } else {
            showToast('Clipboard trống', 'error');
          }
        } catch (e) {
          tokenInput.focus();
          showToast('Hãy bấm Ctrl+V để dán', 'error');
        }
      });
    }

    // Auto verify session when typing or pasting into tokenInput
    if (tokenInput) {
      let tokenDebounceTimer = null;
      tokenInput.addEventListener('input', () => {
        const val = tokenInput.value.trim();
        if (val.length > 50) {
          clearTimeout(tokenDebounceTimer);
          tokenDebounceTimer = setTimeout(() => {
            checkSessionStatus({ silent: true });
          }, 350);
        }
      });
    }

    // Trigger Token Sync (Đồng bộ trực tiếp qua Web hoặc máy trạm)
    if (btnTriggerTokenSync) {
      btnTriggerTokenSync.addEventListener('click', async () => {
        let token = tokenInput ? tokenInput.value.trim() : '';
        if (!token) {
          showSyncFeedback('Vui lòng dán Access Token MShopKeeper vào ô trên trước khi đồng bộ', 'error');
          if (tokenInput) tokenInput.focus();
          return;
        }
        token = token.replace(/[\r\n]+/g, '').replace(/^["']|["']$/g, '').replace(/^Bearer\s+/i, '').trim();

        btnTriggerTokenSync.disabled = true;
        btnTriggerTokenSync.innerHTML = '<span class="btn-spinner"></span> Đang đồng bộ kho... <span class="btn-percent-pill" id="btnSyncPercentBadge">15%</span>';
        hideSyncFeedback();

        // Show Live Progress Card Immediately
        updateSyncProgressUI({
          title: '⚡ Đang kết nối MShopKeeper...',
          percent: 15,
          detail: 'Đang tải danh mục sản phẩm & tồn kho chi tiết...',
          elapsed: 0,
          step: 1
        });
        if (syncProgressCard) {
          syncProgressCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }

        // Smooth simulated interpolator for instant feedback
        let simulatedPercent = 15;
        let elapsedSec = 0;
        const syncStartedAt = Date.now();
        const simTimer = setInterval(() => {
          elapsedSec++;
          if (simulatedPercent < 85) {
            simulatedPercent += Math.floor(Math.random() * 8) + 4;
            let currentStep = 1;
            let stepTitle = 'Đang tải danh mục sản phẩm & tồn kho...';
            if (simulatedPercent > 30 && simulatedPercent <= 60) {
              currentStep = 2;
              stepTitle = 'Đang phân loại tồn kho theo từng Size/Màu...';
            } else if (simulatedPercent > 60) {
              currentStep = 3;
              stepTitle = 'Đang cập nhật bảng giá và ghi nhận số lượng...';
            }
            updateSyncProgressUI({
              title: `⚡ [Bước ${currentStep}/4] ${stepTitle}`,
              percent: simulatedPercent,
              detail: stepTitle,
              elapsed: elapsedSec,
              step: currentStep
            });
          }
        }, 700);

        try {
          let data;
          let cursor = 0;
          let catalogVersion;
          do {
            const res = await fetch('/api/sync/mshopkeeper', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ token, cursor, catalogVersion, syncVersion: 2 })
            });
            clearInterval(simTimer);
            data = await res.json();
            elapsedSec = Math.round((Date.now() - syncStartedAt) / 1000);
            if (!res.ok || !data.success) throw new Error(data.message || 'Không thể đồng bộ MISA.');
            if (data.hasMore) {
              if (!Number.isSafeInteger(data.nextCursor) || data.nextCursor <= cursor) throw new Error('Đồng bộ không tiến triển. Vui lòng thử lại.');
              cursor = data.nextCursor;
              catalogVersion = data.catalogVersion;
              updateSyncProgressUI({ title: 'Đang tải sản phẩm, màu và size từ MISA...',
                percent: Math.round(data.processed / data.totalMasters * 95),
                detail: data.message, elapsed: elapsedSec, step: 3 });
            }
          } while (data.hasMore);
          if (data.success) {
            updateSyncProgressUI({
              title: '✓ Hoàn tất đồng bộ kho!',
              percent: 100,
              detail: data.message || 'Đã nạp đầy đủ sản phẩm và tồn kho.',
              elapsed: elapsedSec,
              step: 4
            });
            showSyncFeedback(data.message, 'success');
            await loadStats();
            await fetchProducts();
            startProgressPolling('images');
            showToast('Đã đồng bộ kho MShopKeeper thành công!');
          } else {
            updateSyncProgressUI({
              title: '⚠ Lỗi đồng bộ',
              percent: 0,
              detail: data.message || 'Không thể đồng bộ từ MShopKeeper',
              elapsed: elapsedSec
            });
            showSyncFeedback(data.message || 'Lỗi đồng bộ từ MShopKeeper', 'error');
          }
        } catch (err) {
          clearInterval(simTimer);
          updateSyncProgressUI({
            title: '⚠ Lỗi kết nối',
            percent: 0,
            detail: err.message,
            elapsed: elapsedSec
          });
          showSyncFeedback('Lỗi kết nối máy chủ: ' + err.message, 'error');
        } finally {
          clearInterval(simTimer);
          btnTriggerTokenSync.disabled = false;
          btnTriggerTokenSync.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="btn-action-icon"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg><span>Bắt Đầu Đồng Bộ Tồn Kho Ngay</span>';
        }
      });
    }

    // Tab 4: Cloudinary Image Fill Event Listeners
    if (btnStartFillImages) {
      btnStartFillImages.addEventListener('click', async () => {
        btnStartFillImages.disabled = true;
        btnStartFillImages.textContent = '⏳ Đang bắt đầu quét ảnh...';
        hideSyncFeedback();
        try {
          const res = await fetch('/api/sync/fill-images', { method: 'POST' });
          const data = await res.json();
          if (data.success) {
            showSyncFeedback('Đã bắt đầu tiến trình quét và nạp ảnh nền!', 'success');
            startProgressPolling('images');
          } else {
            showSyncFeedback(data.message, 'error');
            btnStartFillImages.disabled = false;
            btnStartFillImages.textContent = '🚀 Bắt Đầu Quét & Nạp Ảnh Lên Cloudinary';
          }
        } catch (err) {
          showSyncFeedback('Lỗi kết nối máy chủ: ' + err.message, 'error');
          btnStartFillImages.disabled = false;
          btnStartFillImages.textContent = '🚀 Bắt Đầu Quét & Nạp Ảnh Lên Cloudinary';
        }
      });
    }

    if (btnCancelFillImages) {
      btnCancelFillImages.addEventListener('click', async () => {
        btnCancelFillImages.disabled = true;
        try {
          const res = await fetch('/api/sync/fill-images/cancel', { method: 'POST' });
          const data = await res.json();
          showSyncFeedback(data.message || 'Đã gửi yêu cầu dừng quét ảnh.', 'info');
        } catch (e) {}
        setTimeout(() => { btnCancelFillImages.disabled = false; }, 1500);
      });
    }

    // Import JSON
    btnImportJson.addEventListener('click', async () => {
      const rawJson = jsonImportInput.value.trim();
      if (!rawJson) {
        showSyncFeedback('Vui lòng nhập dữ liệu JSON', 'error');
        return;
      }
      try {
        const parsed = JSON.parse(rawJson);
        const res = await fetch('/api/sync/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ products: parsed })
        });
        const data = await res.json();
        if (data.success) {
          showSyncFeedback(data.message, 'success');
          await loadStats();
          await fetchProducts();
          showToast('Đã cập nhật kho mới thành công!');
        } else {
          showSyncFeedback(data.message, 'error');
        }
      } catch (err) {
        showSyncFeedback(`Lỗi định dạng JSON: ${err.message}`, 'error');
      }
    });

    // Tự động cập nhật tồn kho mới nhất khi người dùng quay lại tab tra cứu
    // 1. Tự động nhận tín hiệu cập nhật tức thì từ Chrome Extension khi có giao dịch POS / Nhập kho
    if (window.chrome && chrome.runtime && chrome.runtime.onMessage) {
      try {
        chrome.runtime.onMessage.addListener((msg) => {
          if (msg && msg.action === 'AUTO_REFRESH_PRODUCTS') {
            console.log('[APP] ⚡ Nhận tín hiệu cập nhật tồn kho tức thì từ Extension!');
            fetchProducts();
            loadStats();
            showToast('⚡ Đã tự động cập nhật tồn kho mới!');
          }
        });
      } catch (e) {}
    }

    // 2. Tự động theo dõi biến động kho ngầm (Lightweight Status Polling mỗi 3.5s)
    let currentKnownSyncTime = null;
    let isPollingSync = false;
    async function checkLiveSyncStatus() {
      if (isPollingSync || document.visibilityState !== 'visible') return;
      isPollingSync = true;
      try {
        const res = await fetch('/api/sync/status', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data && data.lastSyncTime) {
            if (currentKnownSyncTime && data.lastSyncTime !== currentKnownSyncTime) {
              console.log('[APP] ⚡ Phát hiện biến động kho mới từ máy chủ:', data.lastSyncTime);
              currentKnownSyncTime = data.lastSyncTime;
              fetchProducts();
              loadStats();
              showToast('⚡ Tồn kho đã tự động cập nhật số lượng mới!');
            } else {
              currentKnownSyncTime = data.lastSyncTime;
            }
          }
        }
      } catch (e) {
      } finally {
        isPollingSync = false;
      }
    }
    setInterval(checkLiveSyncStatus, 3500);

    // 3. Tự động cập nhật ngay khi người dùng chuyển lại tab tra cứu
    let lastVisibilityCheck = Date.now();
    function refreshOnTabActive() {
      if (Date.now() - lastVisibilityCheck > 1000) {
        lastVisibilityCheck = Date.now();
        fetchProducts();
        loadStats();
        checkLiveSyncStatus();
      }
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        refreshOnTabActive();
      }
    });

    window.addEventListener('focus', () => {
      refreshOnTabActive();
    });
  }

  // Apply Theme (Light / Dark)
  function applyTheme(theme) {
    if (theme !== 'light') theme = 'denim';
    currentTheme = theme;
    localStorage.setItem('cobe_theme', theme);
    document.documentElement.setAttribute('data-theme', theme);

    if (themeIconSun && themeIconMoon) {
      if (theme === 'light') {
        themeIconSun.style.display = 'none';
        themeIconMoon.style.display = 'block';
        btnThemeToggle.setAttribute('title', 'Chuyển sang giao diện Tối');
      } else {
        themeIconSun.style.display = 'block';
        themeIconMoon.style.display = 'none';
        btnThemeToggle.setAttribute('title', 'Chuyển sang giao diện Sáng');
      }
    }
  }

  // Render Skeletons for Instant Perceived Performance
  function renderSkeletons() {
    productsContainer.innerHTML = Array(6).fill(0).map(() => `
      <div class="skeleton-card">
        <div class="sk-top">
          <div class="sk-thumb skeleton-shimmer"></div>
          <div class="sk-meta">
            <div class="sk-line-sm skeleton-shimmer"></div>
            <div class="sk-line-lg skeleton-shimmer"></div>
            <div class="sk-line-md skeleton-shimmer"></div>
          </div>
        </div>
        <div class="sk-body skeleton-shimmer"></div>
        <div class="sk-footer skeleton-shimmer"></div>
      </div>
    `).join('');
  }

  // Fetch Products API
  async function fetchProducts() {
    try {
      const params = new URLSearchParams({
        q: currentSearch,
        brand: activeBrand,
        status: activeStatus,
        category: activeCategory,
        size: activeSize,
        sort: activeSort,
        page: currentPage,
        limit: pageSize
      });

      const res = await fetch(`/api/products?${params.toString()}`);
      const data = await res.json();

      if (data.success) {
        allProducts = data.products || [];
        currentBrands = data.brands || [];
        currentCategories = data.categories || [];
        currentPage = data.page || 1;
        totalPages = data.totalPages || 1;
        totalProductsCount = data.total || 0;

        updateBrandTabs(currentBrands);
        updateCategoryChips(currentCategories);
        renderProducts(allProducts);
        if (currentLightboxProduct && imageLightbox.style.display !== 'none') {
          const latest = allProducts.find(p => p.sku === currentLightboxProduct.sku);
          if (latest) { currentLightboxProduct = latest; renderLightboxStock(latest); }
        }
        updateResultsCount(data.total);
        renderPagination();
      } else {
        productsContainer.innerHTML = `<div class="empty-view"><p>Lỗi: ${data.message}</p></div>`;
        if (paginationContainer) paginationContainer.style.display = 'none';
      }
    } catch (err) {
      console.error(err);
      productsContainer.innerHTML = `
        <div class="empty-view">
          <svg class="empty-view-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          <h3>Không thể kết nối máy chủ</h3>
          <p>Vui lòng kiểm tra lại đường truyền hoặc thử lại sau.</p>
        </div>
      `;
      if (paginationContainer) paginationContainer.style.display = 'none';
    }
  }

  // Load Stats API
  async function loadStats() {
    try {
      const res = await fetch('/api/stats');
      const data = await res.json();
      if (data.success) {
        statTotalModels.textContent = data.totalProducts;
        statTotalStock.textContent = data.totalStockQuantity;

        const syncDate = new Date(data.lastSyncTime);
        const timeFormatted = syncDate.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        const dateFormatted = syncDate.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
        statusSyncText.textContent = `Kho trực tuyến • Cập nhật lúc ${timeFormatted} ngày ${dateFormatted}`;

        modalLastSyncTime.textContent = `${timeFormatted} — ${dateFormatted}`;
        modalTotalItems.textContent = `${data.totalProducts} mẫu (${data.totalStockQuantity} chiếc)`;
      }
    } catch (err) {
      statusSyncText.textContent = 'Kho trực tuyến Cobe Denim';
    }
  }

  // Brand Tabs Update
  function updateBrandTabs(brands) {
    if (!brandTabs) return;
    const totalCount = brands.reduce((acc, b) => acc + (b.count || 0), 0);

    let html = `
      <button class="brand-btn ${activeBrand === 'all' ? 'active' : ''}" data-brand="all">
        Tất cả <span class="badge-count">${totalCount}</span>
      </button>
    `;

    brands.forEach(b => {
      const isActive = activeBrand.toLowerCase() === b.name.toLowerCase() ? 'active' : '';
      html += `
        <button class="brand-btn ${isActive}" data-brand="${b.name}">
          ${b.name} <span class="badge-count">${b.count}</span>
        </button>
      `;
    });

    brandTabs.innerHTML = html;
  }

  // Category Pills Update
  function updateCategoryChips(categories) {
    const totalCatCount = categories.reduce((acc, c) => acc + (c.count || 0), 0);

    let html = `
      <button class="pill-btn ${activeCategory === 'all' ? 'active' : ''}" data-category="all">
        Tất cả <span class="badge-count">${totalCatCount}</span>
      </button>
    `;

    categories.forEach(cat => {
      const catName = typeof cat === 'object' ? cat.name : cat;
      const catCount = typeof cat === 'object' && cat.count !== undefined ? cat.count : null;
      const isActive = activeCategory.toLowerCase() === catName.toLowerCase() ? 'active' : '';
      html += `
        <button class="pill-btn ${isActive}" data-category="${catName}">
          ${catName} ${catCount !== null ? `<span class="badge-count">${catCount}</span>` : ''}
        </button>
      `;
    });

    categoryChips.innerHTML = html;
  }

  function updateResultsCount(count) {
    let text = `Hiển thị ${count} mẫu`;
    if (activeSize !== 'all') {
      text += ` (Size ${activeSize})`;
    }
    if (currentSearch) {
      text += ` khớp với "${currentSearch}"`;
    }
    if (totalPages > 1 && pageSize !== 'all') {
      text += ` • Trang ${currentPage}/${totalPages}`;
    }
    resultsCount.textContent = text;
  }

  // Render Dynamic Pagination Bar
  function renderPagination() {
    if (!paginationContainer || !paginationNav) return;

    if (totalProductsCount <= 0) {
      paginationContainer.style.display = 'none';
      return;
    }

    paginationContainer.style.display = 'flex';

    // Update range info
    if (pageTotalCount) pageTotalCount.textContent = totalProductsCount;
    if (pageRangeStart && pageRangeEnd) {
      if (pageSize === 'all') {
        pageRangeStart.textContent = '1';
        pageRangeEnd.textContent = totalProductsCount;
      } else {
        const start = (currentPage - 1) * pageSize + 1;
        const end = Math.min(currentPage * pageSize, totalProductsCount);
        pageRangeStart.textContent = start;
        pageRangeEnd.textContent = end;
      }
    }

    if (pageSize === 'all' || totalPages <= 1) {
      paginationNav.innerHTML = '';
      return;
    }

    // Build page buttons list
    let html = '';

    // Previous button
    const prevDisabled = currentPage <= 1 ? 'disabled' : '';
    html += `
      <button class="page-btn" data-page="${currentPage - 1}" ${prevDisabled} title="Trang trước" aria-label="Trang trước">
        ◀ Trước
      </button>
    `;

    // Smart page numbers
    const pages = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (currentPage > 4) {
        pages.push('...');
      }

      const start = Math.max(2, currentPage - 1);
      const end = Math.min(totalPages - 1, currentPage + 1);

      for (let i = start; i <= end; i++) {
        if (!pages.includes(i)) pages.push(i);
      }

      if (currentPage < totalPages - 3) {
        pages.push('...');
      }
      if (!pages.includes(totalPages)) {
        pages.push(totalPages);
      }
    }

    pages.forEach(p => {
      if (p === '...') {
        html += `<span class="page-ellipsis">...</span>`;
      } else {
        const activeClass = p === currentPage ? 'active' : '';
        html += `
          <button class="page-btn ${activeClass}" data-page="${p}" aria-label="Trang ${p}">
            ${p}
          </button>
        `;
      }
    });

    // Next button
    const nextDisabled = currentPage >= totalPages ? 'disabled' : '';
    html += `
      <button class="page-btn" data-page="${currentPage + 1}" ${nextDisabled} title="Trang sau" aria-label="Trang sau">
        Sau ▶
      </button>
    `;

    paginationNav.innerHTML = html;
  }

  // Shared Size Comparison Helper (numeric -> standard letter -> freesize/one size -> other -> empty)
  function getSizeSortKey(size) {
    const raw = String(size ?? '').trim();
    if (!raw) {
      return { category: 4, value: 0, text: '' };
    }

    // 1. Numeric size (integers and decimals, e.g. 29, 39.5)
    if (/^\d+(?:\.\d+)?$/.test(raw)) {
      return { category: 0, value: Number(raw), text: raw };
    }

    const upper = raw.toUpperCase();

    // 2. Standard letter sizes (XXS < XS < S < M < L < XL < XXL/2XL < XXXL/3XL < 4XL < 5XL...)
    const fixedLetterRanks = {
      S: 3,
      M: 4,
      L: 5
    };
    if (Object.prototype.hasOwnProperty.call(fixedLetterRanks, upper)) {
      return { category: 1, value: fixedLetterRanks[upper], text: upper };
    }

    const xSmallMatch = upper.match(/^(X+)S$/);
    if (xSmallMatch) {
      return { category: 1, value: 3 - xSmallMatch[1].length, text: upper };
    }

    const numSmallMatch = upper.match(/^(\d+)XS$/);
    if (numSmallMatch) {
      return { category: 1, value: 3 - Number(numSmallMatch[1]), text: upper };
    }

    const xLargeMatch = upper.match(/^(X+)L$/);
    if (xLargeMatch) {
      return { category: 1, value: 5 + xLargeMatch[1].length, text: upper };
    }

    const numLargeMatch = upper.match(/^(\d+)XL$/);
    if (numLargeMatch) {
      const count = Number(numLargeMatch[1]);
      if (count >= 1) {
        return { category: 1, value: 5 + count, text: upper };
      }
    }

    // 3. FREESIZE / ONE SIZE
    if (/^(?:FREE\s*-?\s*SIZE|ONE\s*-?\s*SIZE)$/.test(upper)) {
      return { category: 2, value: 0, text: upper };
    }

    // 4. Other labels (natural sort)
    return { category: 3, value: 0, text: raw };
  }

  function compareSizes(sizeA, sizeB) {
    const keyA = getSizeSortKey(sizeA);
    const keyB = getSizeSortKey(sizeB);

    if (keyA.category !== keyB.category) {
      return keyA.category - keyB.category;
    }

    if (keyA.category === 0 || keyA.category === 1) {
      return keyA.value - keyB.value;
    }

    if (keyA.category === 3) {
      return keyA.text.localeCompare(keyB.text, 'vi', { numeric: true, sensitivity: 'base' });
    }

    return 0;
  }

  // Render Product Cards
  function renderProducts(products) {
    if (!products || products.length === 0) {
      productsContainer.innerHTML = `
        <div class="empty-view">
          <svg class="empty-view-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
          </svg>
          <h3>Không tìm thấy mẫu phù hợp</h3>
          <p>Thử tìm bằng mã ngắn hơn (QJ, AK, CV) hoặc chọn lại danh mục "Tất cả".</p>
        </div>
      `;
      return;
    }

    productsContainer.innerHTML = products.map(product => {
      // Group variants by color
      const colorGroups = {};
      (product.variants || []).forEach(v => {
        const color = v.color || 'Tiêu Chuẩn';
        if (!colorGroups[color]) colorGroups[color] = [];
        colorGroups[color].push(v);
      });

      // Stock status label (Only 2 states: in_stock vs out_of_stock)
      const isAvailable = Number(product.totalStock) > 0;
      const stockHeadlineClass = isAvailable ? 'in_stock' : 'out_of_stock';
      const stockHeadlineText = isAvailable 
        ? `<svg class="status-svg in-stock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="m8.5 12 2.5 2.5 5-5"></path></svg> <span>Còn hàng (${product.totalStock} chiếc)</span>`
        : `<svg class="status-svg out-stock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><line x1="5.64" y1="5.64" x2="18.36" y2="18.36"></line></svg> <span>Hết hàng</span>`;

      const retailPriceFmt = new Intl.NumberFormat('vi-VN').format(product.retailPrice) + 'đ';

      // Colors & Sizes HTML (Hide sizes that are out of stock)
      const matrixHtml = Object.keys(colorGroups).map(color => {
        const sizes = colorGroups[color];
        const inStockSizes = sizes
          .filter(v => Number(v.stock) > 0)
          .sort((a, b) => compareSizes(a.size, b.size));

        let sizePillsHtml = '';
        if (inStockSizes.length > 0) {
          sizePillsHtml = inStockSizes.map(v => {
            const isTarget = activeSize !== 'all' && String(v.size || '').toUpperCase().trim() === activeSize.toUpperCase().trim();
            const targetClass = isTarget ? 'active-target-size' : '';
            const fullVariantSku = v.skuVariant || `${product.sku}-${v.size}`;
            return `
              <div class="size-pill in-stock ${targetClass}" 
                   onclick="copySizeSku(this, '${fullVariantSku}')"
                   title="Bấm để copy mã: ${fullVariantSku} (Còn ${v.stock} chiếc)">
                <span>${v.size}</span>
                <span class="qty-number">${v.stock}</span>
              </div>
            `;
          }).join('');
        } else {
          sizePillsHtml = `<span class="out-stock-label"><svg class="status-svg out-stock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><line x1="5.64" y1="5.64" x2="18.36" y2="18.36"></line></svg> Hết hàng</span>`;
        }

        return `
          <div class="color-row-card">
            <div class="color-title-row">
              <span class="color-text">
                <span class="color-indicator-dot"></span>
                ${color}
              </span>
            </div>
            <div class="sizes-cluster">
              ${sizePillsHtml}
            </div>
          </div>
        `;
      }).join('');

      return `
        <article class="product-card" data-sku="${product.sku}">
          <!-- Card Upper: Media & Info -->
          <div class="card-hero">
            <div class="product-photo-link is-loading" onclick="openLightboxBySku('${product.sku}')">
              <img 
                src="${escapeHtml(productImages.source(product.imageUrl))}"
                alt="${product.name}" 
                loading="lazy"
                onload="this.classList.add('loaded'); this.parentElement.classList.remove('is-loading');"
                onerror="CobeProductImages.error(this)"
              >
              <div class="zoom-overlay-badge">
                <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.5">
                  <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/><path d="M11 8v6M8 11h6"/>
                </svg>
                Zoom
              </div>
            </div>

            <div class="card-info">
              <div>
                <div class="card-eyebrow">
                  <span class="sku-code-badge" onclick="copySku('${product.sku}')" title="Bấm để copy mã SP">
                    ${product.sku}
                    <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2">
                      <rect width="14" height="14" x="8" y="8" rx="2" ry="2"/>
                      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>
                    </svg>
                  </span>
                  <div class="eyebrow-tags">
                    ${product.brand ? `<span class="brand-tag">${product.brand}</span>` : ''}
                    <span class="category-name">${product.category}</span>
                  </div>
                </div>
                <h2 class="product-name-heading" title="${product.name}">${product.name}</h2>
              </div>

              <div>
                <div class="pricing-strip">
                  <span class="retail-amount">${retailPriceFmt}</span>
                </div>
                <div class="stock-headline ${stockHeadlineClass}">
                  ${stockHeadlineText}
                </div>
              </div>
            </div>
          </div>

          <!-- Card Mid: Variant Matrix -->
          <div class="card-variants-board">
            <div class="matrix-header">
              <span>Phân loại & Số lượng</span>
              <span>Theo Size</span>
            </div>
            ${matrixHtml}
          </div>

          <!-- Card Lower: Actions -->
          <div class="card-action-bar">
            <button class="btn-card-tool btn-photo-tool" onclick="openLightboxBySku('${product.sku}')" title="Xem & Tải ảnh">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
                <rect width="18" height="18" x="3" y="3" rx="2" ry="2"/>
                <circle cx="9" cy="9" r="2"/>
                <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>
              </svg>
              <span>Xem</span>
            </button>
            ${isAdminMode ? `
            <button class="btn-card-tool btn-refresh-image-admin ${refreshingImageSkus.has(String(product.sku || '').toUpperCase()) ? 'is-refreshing' : ''}"
                    data-refresh-sku="${product.sku}"
                    title="Cập nhật ảnh mới"
                    onclick="refreshProductImage('${product.sku}', this)"
                    ${refreshingImageSkus.has(String(product.sku || '').toUpperCase()) ? 'disabled' : ''}>
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21.5 2v6h-6M2.5 22v-6h6"/>
                <path d="M2 11.5a10 10 0 0 1 18.8-4.3L21.5 8M22 12.5a10 10 0 0 1-18.8 4.2L2.5 16"/>
              </svg>
              <span>${refreshingImageSkus.has(String(product.sku || '').toUpperCase()) ? 'Đang cập nhật...' : 'Cập nhật'}</span>
            </button>
            ` : ''}
            ${isStaffLoggedInActive() ? `
            <button class="btn-card-tool btn-report-stock" onclick="openStockReportModal('${product.sku}')" title="Báo tồn thực tế">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <rect x="8" y="2" width="8" height="4" rx="1" ry="1"/>
                <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>
                <path d="M9 14l2 2 4-4"/>
              </svg>
              <span>Check size</span>
            </button>
            ` : ''}
          </div>
        </article>
      `;
    }).join('');
  }

  // Copy SKU
  window.copySku = function(sku) {
    copyToClipboard(sku, `Đã copy mã: ${sku}`);
  };

  // Copy Full Variant SKU (e.g. 3QNC01-MON04-L) when clicking Size Pill with visual "Copied" effect
  window.copySizeSku = function(pillEl, fullSku) {
    if (!pillEl || pillEl.dataset.isCopying === '1') return;

    // 1. Copy exact full SKU including size
    copyToClipboard(fullSku, `Đã copy: ${fullSku}`);

    // 2. Visual feedback: change to green and show "Copied"
    pillEl.dataset.isCopying = '1';
    const originalContent = pillEl.innerHTML;
    pillEl.classList.add('is-copied');
    pillEl.innerHTML = `<span class="copied-label">Copied ✓</span>`;

    // 3. Restore back after 1.5s
    setTimeout(() => {
      pillEl.classList.remove('is-copied');
      pillEl.innerHTML = originalContent;
      delete pillEl.dataset.isCopying;
    }, 1500);
  };

  // Copy Stock Summary for Customer Messaging
  window.copyStockMessage = function(sku) {
    const product = allProducts.find(p => p.sku === sku);
    if (!product) return;

    const lines = [];
    lines.push(`👖 Cobe Denim — ${product.name}`);
    lines.push(`🏷️ Mã SP: ${product.sku}`);
    lines.push(`💵 Giá bán: ${new Intl.NumberFormat('vi-VN').format(product.retailPrice)}đ`);
    lines.push(`📦 Báo tồn chi tiết:`);

    const colorGroups = {};
    (product.variants || []).forEach(v => {
      const color = v.color || 'Tiêu chuẩn';
      if (!colorGroups[color]) colorGroups[color] = [];
      colorGroups[color].push(v);
    });

    Object.keys(colorGroups).forEach(color => {
      const inStockSizes = colorGroups[color]
        .filter(v => Number(v.stock) > 0)
        .sort((a, b) => compareSizes(a.size, b.size));
      if (inStockSizes.length > 0) {
        const sizeStrs = inStockSizes.map(v => `${v.size}: còn ${v.stock}`);
        lines.push(`• ${color}: [${sizeStrs.join(', ')}]`);
      } else {
        lines.push(`• ${color}: [Hết hàng]`);
      }
    });

    const fullMessage = lines.join('\n');
    copyToClipboard(fullMessage, `Đã copy báo tồn mã ${sku} để gửi khách!`);
  };

  // Active Single Product Image Refresh (Admin Only)
  window.refreshProductImage = async function(sku, btnEl) {
    const skuKey = String(sku || '').toUpperCase().trim();
    const canUseStaffAdmin = hasStaffAdminSession();
    if (!skuKey || (!canUseStaffAdmin && (!isAdminMode || !adminToken))) {
      showToast('Vui lòng đăng nhập Admin hoặc mở khóa quyền Admin trong mục Đồng bộ trước.');
      return;
    }
    if (refreshingImageSkus.has(skuKey)) {
      return;
    }

    const product = allProducts.find(p => String(p.sku || '').toUpperCase().trim() === skuKey);
    refreshingImageSkus.add(skuKey);

    const targetButtons = [];
    document.querySelectorAll(`[data-refresh-sku="${sku}"]`).forEach(el => targetButtons.push(el));
    if (btnEl && !targetButtons.includes(btnEl)) targetButtons.push(btnEl);
    if (btnRefreshImageModal && currentLightboxProduct && String(currentLightboxProduct.sku || '').toUpperCase().trim() === skuKey) {
      if (!targetButtons.includes(btnRefreshImageModal)) targetButtons.push(btnRefreshImageModal);
    }

    const originalStates = targetButtons.map(el => ({ el, html: el.innerHTML }));
    targetButtons.forEach(el => {
      el.disabled = true;
      el.classList.add('is-refreshing');
      el.innerHTML = '<span>Đang cập nhật...</span>';
    });

    try {
      const reqHeaders = { 'Content-Type': 'application/json' };
      if (canUseStaffAdmin) {
        reqHeaders['x-csrf-token'] = staffCsrfToken;
      } else {
        reqHeaders['x-admin-token'] = adminToken;
      }

      const res = await fetch('/api/sync/refresh-product-image', {
        method: 'POST',
        credentials: 'same-origin',
        headers: reqHeaders,
        body: JSON.stringify({
          sku: product ? product.sku : sku,
          productId: product ? product.id : undefined
        })
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 401 && data.code === 'ADMIN_AUTH_REQUIRED') {
        adminToken = '';
        isAdminMode = false;
        sessionStorage.removeItem('cobe_admin_token');
        updateAdminUI();
        renderProducts(allProducts);
        showToast('Phiên Admin đã hết hạn, vui lòng mở khóa lại.');
        return;
      }

      if (!res.ok || !data.success) {
        if (data.requiresLocalServer) {
          showToast(data.message || 'Thao tác cập nhật ảnh cần thực hiện tại máy tính cửa hàng (Local Server).');
        } else {
          showToast(data.message || 'Cập nhật ảnh thất bại, giữ nguyên ảnh cũ.');
        }
        return;
      }

      if (data.product) {
        const idx = allProducts.findIndex(p =>
          String(p.sku || '').toUpperCase().trim() === skuKey
        );
        if (idx !== -1) {
          allProducts[idx] = { ...allProducts[idx], ...data.product };
        }

        const cardImg = document.querySelector(`.product-card[data-sku="${sku}"] .product-photo-link img`);
        if (cardImg && data.product.imageUrl) {
          productImages.retry(data.product.imageUrl);
          productImages.set(cardImg, data.product.imageUrl);
        }

        if (currentLightboxProduct && String(currentLightboxProduct.sku || '').toUpperCase().trim() === skuKey) {
          currentLightboxProduct = { ...currentLightboxProduct, ...data.product };
          productImages.retry(data.product.imageUrl);
          productImages.set(lightboxImg, data.product.imageUrl);
          btnDownloadImg.href = data.product.imageUrl;
        }
      }

      showToast(data.message || `Đã cập nhật ảnh mới cho ${sku}!`);
    } catch (err) {
      showToast('Lỗi kết nối khi cập nhật ảnh: ' + err.message);
    } finally {
      refreshingImageSkus.delete(skuKey);
      originalStates.forEach(({ el, html }) => {
        el.disabled = false;
        el.classList.remove('is-refreshing');
        el.innerHTML = html;
      });
    }
  };

  // ==========================================
  // STAFF PHYSICAL STOCK REPORT & MY REPORTS
  // ==========================================
  function setStockReportType(nextType, clearOtherInputs = false) {
    srState.reportType = nextType;
    if (srTypeTabs) {
      srTypeTabs.querySelectorAll('.sr-type-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.type === nextType);
      });
    }
    if (srPaneAvailableSizes) srPaneAvailableSizes.style.display = nextType === 'available_sizes' ? 'block' : 'none';
    if (srPaneSizeQuantities) srPaneSizeQuantities.style.display = nextType === 'size_quantities' ? 'block' : 'none';
    if (srPaneTotalQuantity) srPaneTotalQuantity.style.display = nextType === 'total_quantity' ? 'block' : 'none';

    if (clearOtherInputs) {
      if (nextType !== 'available_sizes' && srAvailableSizesList) {
        srAvailableSizesList.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = false; });
      }
      if (nextType !== 'size_quantities' && srSizeQuantitiesList) {
        srSizeQuantitiesList.querySelectorAll('input[type="number"]').forEach(inp => { inp.value = ''; });
      }
      if (nextType !== 'total_quantity' && srTotalQtyInput) {
        srTotalQtyInput.value = '';
      }
    }
  }

  function closeStockReportModal() {
    if (stockReportModal) stockReportModal.style.display = 'none';
  }

  window.openStockReportModal = function(sku, resubmitReport = null) {
    if (!isStaffLoggedInActive()) {
      showToast('Vui lòng đăng nhập nhân viên để báo tồn thực tế.');
      return;
    }
    const product = allProducts.find(p => String(p.sku || '').toUpperCase() === String(sku || '').toUpperCase());
    if (!product) {
      showToast('Không tìm thấy sản phẩm trong danh sách hiện tại.');
      return;
    }

    srState = {
      product,
      resubmitReportId: resubmitReport ? resubmitReport.id : null,
      reportType: resubmitReport ? resubmitReport.reportType : 'available_sizes',
      pendingPayload: null,
      idempotencyKey: `sr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    };

    if (stockReportModalTitle) {
      stockReportModalTitle.textContent = resubmitReport
        ? `Bổ Sung Báo Cáo ${resubmitReport.reportCode}`
        : 'Báo Tồn Thực Tế';
    }
    if (stockReportModalSubtitle) {
      stockReportModalSubtitle.textContent = resubmitReport
        ? `Gửi lại phiên bản ${Number(resubmitReport.currentRevision || 1) + 1} sau yêu cầu kiểm tra lại`
        : 'Ghi nhận số liệu kiểm đếm thực tế tại cửa hàng';
    }

    if (srProductImg) productImages.set(srProductImg, product.imageUrl);
    if (srProductSku) srProductSku.textContent = `${product.sku} • Màu: ${product.color || 'Tiêu chuẩn'}`;
    if (srProductName) srProductName.textContent = product.name;
    if (srProductRef) {
      srProductRef.textContent = `Tồn hệ thống tham khảo: ${product.totalStock} chiếc (cập nhật lúc ${formatVietnamDateTime(product.updatedAt)})`;
    }

    // Include ALL catalog variants (even stock === 0), sorted with shared compareSizes
    const sortedVariants = [...(product.variants || [])].sort((a, b) => compareSizes(a.size, b.size));

    const preCheckedSkus = new Set(
      resubmitReport && resubmitReport.reportType === 'available_sizes'
        ? (resubmitReport.payload.availableVariants || []).map(v => String(v.skuVariant).toUpperCase())
        : []
    );
    const preQtyMap = new Map(
      resubmitReport && resubmitReport.reportType === 'size_quantities'
        ? (resubmitReport.payload.items || []).map(it => [String(it.skuVariant).toUpperCase(), it.countedQty])
        : []
    );

    if (srAvailableSizesList) {
      srAvailableSizesList.innerHTML = sortedVariants.map(v => {
        const vSku = v.skuVariant || `${product.sku}-${v.size}`;
        const checked = preCheckedSkus.has(String(vSku).toUpperCase()) ? 'checked' : '';
        return `
          <label class="sr-size-check">
            <input type="checkbox" value="${escapeHtml(vSku)}" data-size="${escapeHtml(v.size)}" ${checked}>
            <span><strong>${escapeHtml(v.size)}</strong></span>
            <span class="sys-ref">HT: ${Number(v.stock) || 0}</span>
          </label>
        `;
      }).join('');
    }

    if (srSizeQuantitiesList) {
      srSizeQuantitiesList.innerHTML = sortedVariants.map(v => {
        const vSku = v.skuVariant || `${product.sku}-${v.size}`;
        const preVal = preQtyMap.has(String(vSku).toUpperCase()) ? preQtyMap.get(String(vSku).toUpperCase()) : '';
        return `
          <div class="sr-qty-row">
            <div>
              <div class="sr-qty-label">Size <strong>${escapeHtml(v.size)}</strong> <span style="font-size:0.72rem;color:var(--text-secondary);">(${escapeHtml(vSku)})</span></div>
              <div class="sr-qty-sub">Tồn hệ thống tham khảo: ${Number(v.stock) || 0}</div>
            </div>
            <input type="number" class="staff-text-input sr-variant-qty-input"
                   data-variant-sku="${escapeHtml(vSku)}"
                   data-size="${escapeHtml(v.size)}"
                   min="0" max="100000" step="1"
                   placeholder="Bỏ trống"
                   value="${preVal !== '' ? escapeHtml(String(preVal)) : ''}">
          </div>
        `;
      }).join('');
    }

    if (srTotalQtyInput) {
      srTotalQtyInput.value =
        resubmitReport && resubmitReport.reportType === 'total_quantity' && resubmitReport.payload.totalQty !== undefined
          ? String(resubmitReport.payload.totalQty)
          : '';
    }
    if (srCountedAt) {
      srCountedAt.value = toLocalDatetimeInputValue(new Date());
    }
    if (srScope) srScope.value = (resubmitReport && resubmitReport.scope) || '';
    if (srNote) srNote.value = (resubmitReport && resubmitReport.note) || '';
    if (srFormFeedback) srFormFeedback.style.display = 'none';
    if (srConfirmFeedback) srConfirmFeedback.style.display = 'none';

    setStockReportType(srState.reportType, false);
    srConfirmStep.style.display = 'none';
    stockReportForm.style.display = 'flex';
    stockReportModal.style.display = 'flex';
  };

  function handleStockReportPreview() {
    if (srFormFeedback) srFormFeedback.style.display = 'none';
    const product = srState.product;
    if (!product) return;

    const countedRaw = srCountedAt ? srCountedAt.value : '';
    const countedDate = countedRaw ? new Date(countedRaw) : new Date();
    if (!Number.isFinite(countedDate.getTime())) {
      srFormFeedback.textContent = 'Thời điểm kiểm đếm không hợp lệ.';
      srFormFeedback.className = 'feedback-banner error';
      srFormFeedback.style.display = 'block';
      return;
    }

    const body = {
      productId: product.id,
      productSku: product.sku,
      reportType: srState.reportType,
      countedAt: countedDate.toISOString(),
      scope: srScope ? srScope.value.trim() : '',
      note: srNote ? srNote.value.trim() : ''
    };

    let summaryLines = [
      `<div><strong>Sản phẩm/Màu:</strong> ${escapeHtml(product.name)} (${escapeHtml(product.sku)} — ${escapeHtml(product.color || 'Tiêu chuẩn')})</div>`,
      `<div><strong>Thời điểm kiểm đếm:</strong> ${escapeHtml(formatVietnamDateTime(body.countedAt))}</div>`
    ];
    if (body.scope) summaryLines.push(`<div><strong>Phạm vi:</strong> ${escapeHtml(body.scope)}</div>`);
    if (body.note) summaryLines.push(`<div><strong>Ghi chú:</strong> ${escapeHtml(body.note)}</div>`);

    if (srState.reportType === 'available_sizes') {
      const selected = [];
      const labels = [];
      srAvailableSizesList.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
        selected.push(cb.value);
        labels.push(cb.dataset.size || cb.value);
      });
      if (selected.length === 0) {
        srFormFeedback.textContent = 'Vui lòng chọn ít nhất một size thực tế còn hàng.';
        srFormFeedback.className = 'feedback-banner error';
        srFormFeedback.style.display = 'block';
        return;
      }
      body.availableVariantSkus = selected;
      summaryLines.push(`<div><strong>Kiểu báo:</strong> Chỉ báo size còn hàng</div>`);
      summaryLines.push(`<div><strong>Size còn hàng:</strong> ${escapeHtml(labels.join(', '))} <em>(các size khác không bị hiểu là hết hàng)</em></div>`);
    } else if (srState.reportType === 'size_quantities') {
      const items = [];
      const displayParts = [];
      let invalidMsg = '';
      srSizeQuantitiesList.querySelectorAll('.sr-variant-qty-input').forEach(inp => {
        const raw = inp.value.trim();
        if (raw === '') return;
        if (!/^\d+$/.test(raw)) {
          invalidMsg = `Số lượng size ${inp.dataset.size} phải là số nguyên không âm.`;
          return;
        }
        const qty = Number(raw);
        if (!Number.isInteger(qty) || qty < 0 || qty > 100000) {
          invalidMsg = `Số lượng size ${inp.dataset.size} vượt quá giới hạn cho phép.`;
          return;
        }
        items.push({ skuVariant: inp.dataset.variantSku, countedQty: qty });
        displayParts.push(`${inp.dataset.size}: ${qty}`);
      });
      if (invalidMsg) {
        srFormFeedback.textContent = invalidMsg;
        srFormFeedback.className = 'feedback-banner error';
        srFormFeedback.style.display = 'block';
        return;
      }
      if (items.length === 0) {
        srFormFeedback.textContent = 'Vui lòng nhập số lượng cho ít nhất một size.';
        srFormFeedback.className = 'feedback-banner error';
        srFormFeedback.style.display = 'block';
        return;
      }
      body.items = items;
      summaryLines.push(`<div><strong>Kiểu báo:</strong> Báo số lượng theo size</div>`);
      summaryLines.push(`<div><strong>Chi tiết:</strong> ${escapeHtml(displayParts.join(', '))}</div>`);
    } else if (srState.reportType === 'total_quantity') {
      const rawTotal = srTotalQtyInput ? srTotalQtyInput.value.trim() : '';
      if (!/^\d+$/.test(rawTotal)) {
        srFormFeedback.textContent = 'Vui lòng nhập tổng số lượng là số nguyên không âm.';
        srFormFeedback.className = 'feedback-banner error';
        srFormFeedback.style.display = 'block';
        return;
      }
      const totalQty = Number(rawTotal);
      if (!Number.isInteger(totalQty) || totalQty < 0 || totalQty > 100000) {
        srFormFeedback.textContent = 'Tổng số lượng vượt quá giới hạn cho phép (0 - 100.000).';
        srFormFeedback.className = 'feedback-banner error';
        srFormFeedback.style.display = 'block';
        return;
      }
      body.totalQty = totalQty;
      summaryLines.push(`<div><strong>Kiểu báo:</strong> Tổng số lượng (riêng sản phẩm/màu này)</div>`);
      summaryLines.push(`<div><strong>Tổng thực đếm:</strong> ${totalQty} chiếc</div>`);
    }

    srState.pendingPayload = body;
    srConfirmSummary.innerHTML = summaryLines.join('');
    if (srConfirmFeedback) srConfirmFeedback.style.display = 'none';
    stockReportForm.style.display = 'none';
    srConfirmStep.style.display = 'block';
  }

  async function submitStockReportFinal() {
    if (!srState.pendingPayload) return;
    if (!navigator.onLine) {
      srConfirmFeedback.textContent = 'Đang mất mạng. Nội dung vẫn được giữ ở đây; hãy kết nối lại rồi bấm gửi.';
      srConfirmFeedback.className = 'feedback-banner error';
      srConfirmFeedback.style.display = 'block';
      return;
    }
    if (srConfirmFeedback) srConfirmFeedback.style.display = 'none';
    btnSrFinalSubmit.disabled = true;
    btnSrFinalSubmit.textContent = 'Đang gửi báo cáo...';

    const endpoint = srState.resubmitReportId
      ? `/api/stock-reports/${encodeURIComponent(srState.resubmitReportId)}/resubmit`
      : '/api/stock-reports';

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': staffCsrfToken,
          'x-idempotency-key': srState.idempotencyKey
        },
        body: JSON.stringify({
          ...srState.pendingPayload,
          idempotencyKey: srState.idempotencyKey
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        srConfirmFeedback.textContent = data.message || 'Gửi báo cáo thất bại.';
        srConfirmFeedback.className = 'feedback-banner error';
        srConfirmFeedback.style.display = 'block';
        return;
      }

      closeStockReportModal();
      showToast(data.message || 'Đã gửi báo cáo tồn thực tế!');
      refreshUnreadReportsBadge();
      if (myReportsModal && myReportsModal.style.display === 'flex') {
        myReportsDetailView.style.display = 'none';
        myReportsListView.style.display = 'block';
        loadMyReportsList();
      }
    } catch (err) {
      // Keep form + same idempotencyKey so user can safely retry
      srConfirmFeedback.textContent = 'Lỗi kết nối: ' + err.message + '. Bấm gửi lại để thử lại an toàn.';
      srConfirmFeedback.className = 'feedback-banner error';
      srConfirmFeedback.style.display = 'block';
    } finally {
      btnSrFinalSubmit.disabled = false;
      btnSrFinalSubmit.textContent = 'Gửi báo cáo ngay';
    }
  }

  function statusLabelText(st, recStatus = 'none') {
    if (st === 'awaiting_misa_check') {
      if (recStatus === 'reconciled') return 'Đã đối soát';
      if (recStatus === 'mismatched') return 'Còn chênh lệch';
      if (recStatus === 'insufficient_data') return 'Chưa đủ dữ liệu đối chiếu';
      return 'Chờ kiểm kê trên MISA';
    }
    const map = {
      pending: 'Chờ duyệt',
      needs_recheck: 'Cần kiểm tra lại',
      rejected: 'Đã từ chối'
    };
    return map[st] || st;
  }

  function reportTypeLabelText(rt) {
    const map = {
      available_sizes: 'Chỉ báo size còn',
      size_quantities: 'Theo từng size',
      total_quantity: 'Tổng số lượng'
    };
    return map[rt] || rt;
  }

  function openMyReportsModal() {
    if (!myReportsModal) return;
    myReportsPage = 1;
    myReportsDetailView.style.display = 'none';
    myReportsListView.style.display = 'block';
    myReportsModal.style.display = 'flex';
    document.dispatchEvent(new CustomEvent('cobe:mobile-view', { detail: 'reports' }));
    loadMyReportsList();
  }

  function closeMyReportsModal() {
    if (myReportsModal) myReportsModal.style.display = 'none';
    document.dispatchEvent(new CustomEvent('cobe:mobile-view', { detail: 'lookup' }));
  }

  async function loadMyReportsList() {
    if (!myReportsListBody) return;
    myReportsListBody.innerHTML = '<div class="empty-state">Đang tải báo cáo của bạn...</div>';
    const params = new URLSearchParams({
      page: String(myReportsPage),
      limit: '10',
      status: myReportsStatusFilter ? myReportsStatusFilter.value : 'all'
    });
    try {
      const res = await fetch(`/api/stock-reports?${params.toString()}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        myReportsListBody.innerHTML = `<div class="empty-state">${escapeHtml(data.message || 'Không tải được danh sách.')}</div>`;
        return;
      }
      myReportsTotalPages = data.totalPages || 1;
      if (myReportsPageInfo) myReportsPageInfo.textContent = `Trang ${data.page}/${myReportsTotalPages} • ${data.total} báo cáo`;
      if (btnMyReportsPrev) btnMyReportsPrev.disabled = myReportsPage <= 1;
      if (btnMyReportsNext) btnMyReportsNext.disabled = myReportsPage >= myReportsTotalPages;
      refreshUnreadReportsBadge();

      const items = data.items || [];
      if (items.length === 0) {
        myReportsListBody.innerHTML = '<div class="empty-state">Bạn chưa có báo cáo nào.</div>';
        return;
      }

      myReportsListBody.innerHTML = items.map(r => `
        <div class="sr-my-item ${r.staffNotifiedUnread ? 'unread' : ''}" data-report-id="${escapeHtml(r.id)}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
            <strong>${escapeHtml(r.reportCode)} — ${escapeHtml(r.productSku)}</strong>
            <span class="sr-status-pill sr-status-${escapeHtml(r.status)}">${escapeHtml(statusLabelText(r.status, r.reconciliationStatus))}</span>
          </div>
          <div style="font-size:0.8rem;color:var(--text-secondary);margin-top:0.2rem;">
            ${escapeHtml(r.productName)} (${escapeHtml(r.productColor)}) • ${escapeHtml(reportTypeLabelText(r.reportType))}
          </div>
          <div style="font-size:0.74rem;color:var(--text-tertiary,#94a3b8);margin-top:0.15rem;">
            Kiểm đếm: ${escapeHtml(formatVietnamDateTime(r.countedAt))} • Lần ${r.currentRevision}
          </div>
        </div>
      `).join('');

      myReportsListBody.querySelectorAll('.sr-my-item').forEach(el => {
        el.addEventListener('click', () => openMyReportDetail(el.dataset.reportId));
      });
    } catch (e) {
      myReportsListBody.innerHTML = '<div class="empty-state">Lỗi kết nối máy chủ.</div>';
    }
  }

  function renderPayloadReadable(reportType, payload) {
    if (reportType === 'available_sizes') {
      const list = (payload.availableVariants || []).map(v => v.size || v.skuVariant);
      return `Size còn hàng: <strong>${escapeHtml(list.join(', '))}</strong>`;
    }
    if (reportType === 'size_quantities') {
      const list = (payload.items || []).map(it => `${it.size}: ${it.countedQty}`);
      return `Số lượng theo size: <strong>${escapeHtml(list.join(', '))}</strong>`;
    }
    if (reportType === 'total_quantity') {
      return `Tổng số lượng (màu này): <strong>${Number(payload.totalQty)}</strong>`;
    }
    return '';
  }

  async function openMyReportDetail(reportId) {
    myReportsListView.style.display = 'none';
    myReportsDetailView.style.display = 'block';
    myReportDetailContent.innerHTML = '<div class="empty-state">Đang tải chi tiết...</div>';

    try {
      const res = await fetch(`/api/stock-reports/${encodeURIComponent(reportId)}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        myReportDetailContent.innerHTML = `<div class="empty-state">${escapeHtml(data.message || 'Không tải được chi tiết.')}</div>`;
        return;
      }

      refreshUnreadReportsBadge();
      const r = data.report;
      const reviews = data.reviews || [];
      const revisions = data.revisions || [];
      const reconciliations = data.reconciliations || [];

      myReportDetailContent.innerHTML = `
        <div class="sr-confirm-box" style="margin-bottom:0.75rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.4rem;">
            <strong>${escapeHtml(r.reportCode)}</strong>
            <span class="sr-status-pill sr-status-${escapeHtml(r.status)}">${escapeHtml(statusLabelText(r.status, r.reconciliationStatus))}</span>
          </div>
          <div style="font-size:0.82rem;line-height:1.5;">
            <div><strong>Sản phẩm:</strong> ${escapeHtml(r.productName)} (${escapeHtml(r.productSku)} — ${escapeHtml(r.productColor)})</div>
            <div><strong>Nội dung báo:</strong> ${renderPayloadReadable(r.reportType, r.payload)}</div>
            <div><strong>Kiểm đếm lúc:</strong> ${escapeHtml(formatVietnamDateTime(r.countedAt))}</div>
            ${r.scope ? `<div><strong>Phạm vi:</strong> ${escapeHtml(r.scope)}</div>` : ''}
            ${r.note ? `<div><strong>Ghi chú:</strong> ${escapeHtml(r.note)}</div>` : ''}
            ${r.lastReviewReason ? `<div style="margin-top:0.35rem;color:#fbbf24;"><strong>Phản hồi Admin (${escapeHtml(r.lastReviewerUsername || '')}):</strong> ${escapeHtml(r.lastReviewReason)}</div>` : ''}
          </div>
          ${r.status === 'needs_recheck' ? `
            <button type="button" id="btnResubmitThisReport" class="btn-primary-block" style="margin-top:0.65rem;">
              Bổ sung & gửi lại (lần ${r.currentRevision + 1})
            </button>
          ` : ''}
        </div>
        <div style="font-size:0.8rem;">
          <strong>Kết quả đối soát MISA (${reconciliations.length}):</strong>
          ${reconciliations.length === 0 ? '<div style="color:var(--text-secondary);">Chưa có kết quả đối soát.</div>' : reconciliations.map(rec => `
            <div style="padding:0.35rem 0;border-bottom:1px solid var(--border-hairline);">
              [<strong>${escapeHtml(rec.outcome)}</strong> • ${escapeHtml(rec.conclusionScope)}] (${escapeHtml(formatVietnamDateTime(rec.sourceReadFinishedAt))})
              <br>${escapeHtml(rec.summaryMessage)}
              ${rec.adminNote ? `<br>Ghi chú Admin: ${escapeHtml(rec.adminNote)}` : ''}
            </div>
          `).join('')}
        </div>
        <div style="font-size:0.8rem;margin-top:0.65rem;">
          <strong>Lịch sử phản hồi (${reviews.length}):</strong>
          ${reviews.length === 0 ? '<div style="color:var(--text-secondary);">Chưa có phản hồi.</div>' : reviews.map(rv => `
            <div style="padding:0.35rem 0;border-bottom:1px solid var(--border-hairline);">
              [${escapeHtml(formatVietnamDateTime(rv.reviewedAt))}] <strong>${escapeHtml(rv.reviewerUsername)}</strong> → ${escapeHtml(statusLabelText(rv.newStatus))} (Rev ${rv.revision})
              ${rv.reason ? `<br>Lý do: ${escapeHtml(rv.reason)}` : ''}
            </div>
          `).join('')}
        </div>
        <div style="font-size:0.8rem;margin-top:0.65rem;">
          <strong>Các phiên bản đã gửi (${revisions.length}):</strong>
          ${revisions.map(rev => `
            <div style="padding:0.35rem 0;border-bottom:1px solid var(--border-hairline);">
              Rev ${rev.revision} (${escapeHtml(formatVietnamDateTime(rev.submittedAt))}): ${renderPayloadReadable(rev.reportType, rev.payload)}
            </div>
          `).join('')}
        </div>
      `;

      const resubmitBtn = document.getElementById('btnResubmitThisReport');
      if (resubmitBtn) {
        resubmitBtn.addEventListener('click', () => {
          window.openStockReportModal(r.productSku, r);
        });
      }
    } catch (e) {
      myReportDetailContent.innerHTML = '<div class="empty-state">Lỗi kết nối máy chủ.</div>';
    }
  }

  // Open Lightbox by SKU
  function renderLightboxStock(product) {
    if (!lightboxStock) return;
    lightboxStock.innerHTML = window.CobeProductStock.render(product, compareSizes);
    lightboxStock.querySelectorAll('button[data-variant-sku]').forEach(button => {
      button.addEventListener('click', () => {
        const sku = button.getAttribute('data-variant-sku');
        if (sku) window.copySizeSku(button, sku);
      });
    });
  }

  window.openLightboxBySku = function(sku) {
    const product = allProducts.find(p => p.sku === sku);
    if (!product) return;
    currentLightboxProduct = product;
    renderLightboxStock(product);

    productImages.set(lightboxImg, product.imageUrl);
    lightboxTitle.textContent = product.name;
    lightboxSku.textContent = `Mã: ${product.sku}`;
    lightboxDesc.textContent = product.description || 'Sản phẩm denim chính hãng Cobe Denim.';
    btnDownloadImg.href = product.imageUrl;
    btnDownloadImg.setAttribute('download', `${product.sku}-cobe-denim.jpg`);
    if (btnRefreshImageModal) {
      btnRefreshImageModal.style.display = isAdminMode ? 'inline-flex' : 'none';
    }
    if (btnReportStockModal) {
      btnReportStockModal.style.display = isStaffLoggedInActive() ? 'inline-flex' : 'none';
    }

    imageLightbox.style.display = 'flex';
    document.body.style.overflow = 'hidden';
  };

  function closeLightbox() {
    imageLightbox.style.display = 'none';
    document.body.style.overflow = '';
  }

  // Admin Modal Logic
  function openSyncModal() {
    syncModal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    startProgressPolling('auto');
    checkSessionStatus({ silent: true });
  }

  function closeSyncModal() {
    syncModal.style.display = 'none';
    document.body.style.overflow = '';
  }

  // Extension Modal Logic
  function openExtensionModal() {
    if (!extensionModal) return;
    extensionModal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
  }

  function closeExtensionModal() {
    if (!extensionModal) return;
    extensionModal.style.display = 'none';
    document.body.style.overflow = '';
  }

  // Helper: Live Progress & UI Step Synchronizer
  function updateSyncProgressUI({ title, percent, detail, elapsed, step }) {
    if (!syncProgressCard) return;
    syncProgressCard.style.display = 'block';
    if (title && syncProgressTitle) syncProgressTitle.textContent = title;
    if (percent !== undefined) {
      const clamped = Math.min(100, Math.max(0, Math.round(percent)));
      if (syncProgressPercent) syncProgressPercent.textContent = `${clamped}%`;
      if (syncProgressBar) syncProgressBar.style.width = `${clamped}%`;
      const btnPercent = document.getElementById('btnSyncPercentBadge');
      if (btnPercent) {
        btnPercent.textContent = `${clamped}%`;
        btnPercent.style.display = 'inline-block';
      }
    }
    if (detail && syncProgressDetail) syncProgressDetail.textContent = detail;
    if (elapsed !== undefined && syncProgressElapsed) syncProgressElapsed.textContent = `${elapsed}s`;

    // Dynamic Step Pills (1 to 4)
    if (step) {
      for (let i = 1; i <= 4; i++) {
        const pill = document.getElementById(`syncStepPill${i}`);
        if (pill) {
          pill.classList.remove('active', 'done');
          if (i < step) pill.classList.add('done');
          else if (i === step) pill.classList.add('active');
        }
      }
    }
  }

  // Real-time Progress Polling Function
  function startProgressPolling(mode = 'auto') {
    if (progressPollingTimer) clearInterval(progressPollingTimer);

    async function poll() {
      try {
        const res = await fetch('/api/sync/progress');
        const data = await res.json();
        if (!data.success) return;

        const sync = data.sync;
        const images = data.images;
        const isSyncRunning = sync && sync.running;
        const isImagesRunning = images && images.running;

        if (isImagesRunning) {
          wasImagesRunning = true;
          syncProgressCard.style.display = 'block';
          syncProgressTitle.textContent = '🖼️ Đang quét & nạp ảnh thật lên Cloudinary...';
          syncProgressPercent.textContent = `${images.percent}%`;
          syncProgressBar.style.width = `${images.percent}%`;
          syncProgressDetail.textContent = images.currentSku 
            ? `Mã: ${images.currentSku} — ${images.message}` 
            : images.message;
          syncProgressElapsed.textContent = `${images.elapsedSec || 0}s`;

          syncImageExtraRow.style.display = 'grid';
          statImgProcessed.textContent = `${images.processed} / ${images.total}`;
          if (statImgAlreadyReady) statImgAlreadyReady.textContent = images.alreadyReady ?? 0;
          statImgFilled.textContent = images.filled ?? 0;
          statImgSkipped.textContent = images.skipped ?? 0;

          if (btnStartFillImages) {
            btnStartFillImages.disabled = true;
            btnStartFillImages.textContent = '⏳ Đang quét & nạp ảnh...';
          }
        } else if (isSyncRunning) {
          const elapsed = sync.startedAt 
            ? Math.max(0, Math.round((Date.now() - new Date(sync.startedAt).getTime()) / 1000))
            : 0;

          updateSyncProgressUI({
            title: `⚡ [Bước ${sync.step || 1}/${sync.totalSteps || 4}] ${sync.stepTitle || 'Đang đồng bộ...'}`,
            percent: sync.percent || 10,
            detail: sync.detail || 'Đang xử lý dữ liệu từ MShopKeeper...',
            elapsed,
            step: sync.step || 1
          });
          syncImageExtraRow.style.display = 'none';
        } else {
          // If neither is running
          if (btnStartFillImages) {
            btnStartFillImages.disabled = false;
            btnStartFillImages.textContent = '🚀 Bắt Đầu Quét & Nạp Ảnh Lên Cloudinary';
          }

          if (wasImagesRunning) {
            wasImagesRunning = false;
            // Refresh products & stats while keeping current page and filters
            fetchProducts();
            loadStats();
          }

          if (images && images.finishedAt && (images.total > 0 || images.alreadyReady > 0) && mode === 'images') {
            syncProgressCard.style.display = 'block';
            syncProgressTitle.textContent = '✓ Hoàn tất nạp ảnh thật!';
            syncProgressPercent.textContent = '100%';
            syncProgressBar.style.width = '100%';
            syncProgressDetail.textContent = images.message;
            syncImageExtraRow.style.display = 'grid';
            statImgProcessed.textContent = `${images.processed} / ${images.total}`;
            if (statImgAlreadyReady) statImgAlreadyReady.textContent = images.alreadyReady ?? 0;
            statImgFilled.textContent = images.filled ?? 0;
            statImgSkipped.textContent = images.skipped ?? 0;
          } else if (sync && sync.finishedAt && sync.percent === 100 && mode === 'sync') {
            updateSyncProgressUI({
              title: '✓ Hoàn tất đồng bộ kho!',
              percent: 100,
              detail: sync.detail || 'Dữ liệu đã được nạp hoàn chỉnh.',
              step: 4
            });
          } else if (mode === 'auto') {
            // In auto mode, if neither was running, hide progress card
            syncProgressCard.style.display = 'none';
          }

          if (progressPollingTimer) {
            clearInterval(progressPollingTimer);
            progressPollingTimer = null;
          }
        }
      } catch (err) {
        console.warn('Lỗi polling progress:', err);
      }
    }

    poll();
    progressPollingTimer = setInterval(poll, 450);
  }

  function showSyncFeedback(msg, type) {
    syncFeedback.textContent = msg;
    syncFeedback.className = `feedback-banner ${type}`;
    syncFeedback.style.display = 'block';
  }

  function hideSyncFeedback() {
    syncFeedback.style.display = 'none';
  }

  // Clipboard Helper
  function copyToClipboard(text, successMessage) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        showToast(successMessage || 'Đã sao chép!');
        triggerHaptic();
      }).catch(() => {
        fallbackCopy(text, successMessage);
      });
    } else {
      fallbackCopy(text, successMessage);
    }
  }

  function fallbackCopy(text, successMessage) {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    try {
      document.execCommand('copy');
      showToast(successMessage || 'Đã sao chép!');
      triggerHaptic();
    } catch (e) {
      showToast('Không thể sao chép');
    }
    document.body.removeChild(el);
  }

  function showToast(message) {
    toastText.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(toastEl.timer);
    toastEl.timer = setTimeout(() => {
      toastEl.classList.remove('show');
    }, 2200);
  }

  function triggerHaptic() {
    if (navigator.vibrate) {
      navigator.vibrate(30);
    }
  }
});
