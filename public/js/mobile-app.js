/* PWA UI only. Authentication and authorization remain in app.js and the API. */
(() => {
  const displayMode = matchMedia('(display-mode: standalone)');
  const mobile = matchMedia('(max-width: 768px)');
  let installPrompt = null;
  let registration = null;
  let requestedReload = false;
  let installedThisSession = false;
  let state = { authenticated: false, displayName: '', role: '', mustChangePassword: false };
  let currentView = 'lookup';
  let pendingReports = false;
  const byId = id => document.getElementById(id);
  const isStandalone = () => displayMode.matches || navigator.standalone === true;
  const action = name => document.dispatchEvent(new CustomEvent('cobe:mobile-action', { detail: name }));

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault(); installPrompt = event; updateInstallUI();
  });
  window.addEventListener('appinstalled', () => { installPrompt = null; installedThisSession = true; updateInstallUI(); });
  document.addEventListener('cobe:staff-state', event => {
    state = event.detail;
    updateAccount();
    if (!state.authenticated && currentView === 'reports') setView('lookup');
    if (state.authenticated && pendingReports && mobile.matches) {
      pendingReports = false; setView('reports'); action('reports');
    }
  });
  document.addEventListener('cobe:report-unread', event => {
    const count = Math.max(0, Number(event.detail) || 0);
    const badge = byId('mobileReportsUnread');
    if (badge) { badge.hidden = count === 0; badge.textContent = count > 99 ? '99+' : String(count); }
    if (byId('mobileAccountUnread')) byId('mobileAccountUnread').textContent = count ? `${count} phản hồi` : '';
  });
  document.addEventListener('cobe:mobile-view', event => { if (mobile.matches) setView(event.detail); });

  function setView(view) {
    currentView = view;
    document.body.dataset.mobileView = view;
    const panel = byId('mobileAccountView');
    if (panel) panel.hidden = !mobile.matches || view !== 'account';
    document.querySelectorAll('[data-mobile-view]').forEach(button => {
      if (button.tagName !== 'BUTTON') return;
      if (button.dataset.mobileView === view) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }
  function navigate(view) {
    if (view === 'reports') {
      if (!state.authenticated) { pendingReports = true; action('login'); return; }
      action('reports'); setView('reports'); return;
    }
    pendingReports = false;
    action('lookup'); setView(view);
    if (view === 'lookup') window.scrollTo({ top: 0, behavior: 'auto' });
  }
  function updateAccount() {
    const name = byId('mobileAccountName'); if (!name) return;
    name.textContent = state.displayName || 'Tra cứu tự do';
    byId('mobileAccountDescription').textContent = state.authenticated
      ? `${state.role === 'admin' ? 'Quản trị viên' : 'Nhân viên'} · Báo tồn thực tế và theo dõi phản hồi.`
      : state.mustChangePassword ? 'Bạn cần đổi mật khẩu tạm để sử dụng chức năng nhân viên.'
      : 'Khách và CTV tra cứu không cần đăng nhập. Tài khoản nhân viên dùng để gửi và theo dõi báo tồn.';
    byId('mobileLoginButton').hidden = state.authenticated;
    byId('mobileLoginButton').textContent = state.mustChangePassword ? 'Đổi mật khẩu tạm' : 'Đăng nhập nhân viên';
    byId('mobileStaffTools').hidden = !state.authenticated;
    byId('mobileReportsLabel').textContent = state.authenticated ? 'Báo cáo' : 'Nhân viên';
    document.querySelectorAll('[data-mobile-admin]').forEach(el => { el.hidden = !state.authenticated || state.role !== 'admin'; });
    if (!state.authenticated) {
      byId('mobileReportsUnread').hidden = true;
      byId('mobileAccountUnread').textContent = '';
    }
  }
  function updateInstallUI() {
    const button = byId('mobileInstallButton'); if (!button) return;
    const standalone = isStandalone();
    button.hidden = standalone || installedThisSession;
    byId('mobileInstallDescription').textContent = standalone
      ? 'Bạn đang dùng Cobe Denim như ứng dụng. Cần kết nối mạng để xem tồn mới và gửi báo cáo.'
      : 'Mở từ màn hình chính, giao diện gọn như ứng dụng. Tồn kho và báo cáo luôn cần kết nối mạng.';
    button.textContent = installPrompt ? 'Cài Cobe Denim' : 'Thêm vào màn hình chính';
  }
  function syncViewport() {
    document.body.classList.toggle('mobile-app-mode', mobile.matches);
    byId('mobileAppNav').hidden = !mobile.matches;
    if (!mobile.matches) {
      if (currentView === 'reports') action('lookup');
      setView('lookup');
    } else setView(currentView);
    updateInstallUI();
  }
  function syncConnection() {
    byId('mobileConnectionNotice').hidden = navigator.onLine;
    byId('mobileOfflineCard').hidden = navigator.onLine;
    document.body.classList.toggle('mobile-is-offline', !navigator.onLine);
  }
  function syncKeyboard() {
    const active = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    const covered = window.visualViewport && window.innerHeight - window.visualViewport.height > 120;
    document.body.classList.toggle('mobile-keyboard-open', Boolean(active && covered));
  }
  async function install() {
    const help = byId('mobileInstallHelp'); help.hidden = false;
    if (installPrompt) {
      const event = installPrompt; installPrompt = null;
      await event.prompt(); const result = await event.userChoice;
      help.textContent = result.outcome === 'accepted' ? 'Ứng dụng đang được cài. Bạn có thể mở từ màn hình chính.' : 'Bạn có thể cài lại từ menu trình duyệt khi cần.';
      updateInstallUI(); return;
    }
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    help.textContent = ios
      ? 'Trên Safari: bấm Chia sẻ → Thêm vào Màn hình chính → chọn mở như ứng dụng nếu có → Thêm.'
      : 'Mở menu trình duyệt (⋮), chọn Cài ứng dụng hoặc Thêm vào màn hình chính. Nếu không thấy tùy chọn, hãy mở trang này bằng Chrome hoặc Edge và thử lại.';
  }
  function trackUpdate(worker) {
    if (!worker) return;
    byId('mobileUpdateNotice').hidden = false;
  }
  async function registerWorker() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    try {
      registration = await navigator.serviceWorker.register('/service-worker.js', { updateViaCache: 'none' });
      if (registration.waiting) trackUpdate(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) trackUpdate(worker);
        });
      });
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (requestedReload) window.location.reload(); });
    } catch (_) {
      // Browsing and staff actions continue normally if PWA registration is unavailable.
    }
  }
  document.addEventListener('DOMContentLoaded', () => {
    byId('mobileAppNav').addEventListener('click', event => {
      const button = event.target.closest('button[data-mobile-view]');
      if (button) navigate(button.dataset.mobileView);
    });
    byId('mobileLoginButton').addEventListener('click', () => action(state.mustChangePassword ? 'password' : 'login'));
    byId('mobileStaffTools').addEventListener('click', event => {
      const button = event.target.closest('[data-staff-action]'); if (!button) return;
      if (button.dataset.staffAction === 'reports') navigate('reports');
      else action(button.dataset.staffAction);
    });
    byId('mobileExtensionButton').addEventListener('click', () => action('extension'));
    byId('mobileInstallButton').addEventListener('click', () => install().catch(() => {
      byId('mobileInstallHelp').hidden = false;
      byId('mobileInstallHelp').textContent = 'Chưa thể mở cài đặt. Hãy dùng menu trình duyệt để thêm vào màn hình chính.';
    }));
    byId('mobileFiltersToggle').addEventListener('click', event => {
      const open = document.body.classList.toggle('mobile-filters-open');
      event.currentTarget.setAttribute('aria-expanded', String(open));
    });
    document.querySelector('.search-hub').addEventListener('click', () => {
      const selected = [...document.querySelectorAll('#brandTabs .active, #categoryChips .active')]
        .filter(el => !['all', undefined].includes(el.dataset.brand || el.dataset.category));
      byId('mobileFiltersLabel').textContent = selected.length ? `Bộ lọc & sắp xếp · ${selected.length} lựa chọn` : 'Bộ lọc & sắp xếp';
    });
    byId('mobileApplyUpdate').addEventListener('click', () => {
      if (!registration?.waiting) return;
      if (document.getElementById('stockReportModal')?.style.display === 'flex') {
        byId('mobileUpdateNotice').querySelector('span').textContent = 'Hãy gửi hoặc đóng bản báo tồn đang soạn trước khi cập nhật.'; return;
      }
      requestedReload = true; registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    });
    mobile.addEventListener('change', syncViewport);
    displayMode.addEventListener('change', () => updateInstallUI());
    window.addEventListener('online', syncConnection); window.addEventListener('offline', syncConnection);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && navigator.onLine && document.getElementById('staffChangePasswordModal')?.style.display !== 'flex') {
        action('session'); registration?.update().catch(() => {});
      }
    });
    window.visualViewport?.addEventListener('resize', syncKeyboard);
    document.addEventListener('focusin', syncKeyboard); document.addEventListener('focusout', syncKeyboard);
    syncViewport(); syncConnection(); updateAccount(); registerWorker();
  });
})();
