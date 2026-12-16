document.addEventListener('DOMContentLoaded', () => {
  let csrfToken = '';
  let currentUser = null;
  let currentPage = 1;
  let totalPages = 1;
  const pageLimit = 20;
  let searchTimer = null;

  const accessGuardCard = document.getElementById('accessGuardCard');
  const guardTitle = document.getElementById('guardTitle');
  const guardMessage = document.getElementById('guardMessage');
  const adminContent = document.getElementById('adminContent');
  const adminIdentityText = document.getElementById('adminIdentityText');
  const btnAdminLogout = document.getElementById('btnAdminLogout');

  const createStaffForm = document.getElementById('createStaffForm');
  const newUsername = document.getElementById('newUsername');
  const newDisplayName = document.getElementById('newDisplayName');
  const newTempPassword = document.getElementById('newTempPassword');
  const btnCreateStaff = document.getElementById('btnCreateStaff');
  const createFeedback = document.getElementById('createFeedback');

  const staffSearchInput = document.getElementById('staffSearchInput');
  const staffStatusFilter = document.getElementById('staffStatusFilter');
  const btnRefreshStaffList = document.getElementById('btnRefreshStaffList');
  const listFeedback = document.getElementById('listFeedback');
  const staffTableBody = document.getElementById('staffTableBody');
  const staffPaginationInfo = document.getElementById('staffPaginationInfo');
  const btnPrevPage = document.getElementById('btnPrevPage');
  const btnNextPage = document.getElementById('btnNextPage');

  const auditTableBody = document.getElementById('auditTableBody');
  const btnRefreshAudit = document.getElementById('btnRefreshAudit');
  const actionMenu = document.getElementById('staffActionMenu');
  const roleDialog = document.getElementById('roleDialog');
  const roleSelect = document.getElementById('roleSelect');
  const roleFeedback = document.getElementById('roleFeedback');
  const confirmRole = document.getElementById('confirmRole');
  const cancelRole = document.getElementById('cancelRole');
  let menuTrigger = null;
  let roleTarget = null;
  let savingRole = false;

  function closeActionMenu(restoreFocus = false) {
    actionMenu.hidden = true;
    menuTrigger?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) menuTrigger?.focus();
  }

  function showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'staff-toast';
    const text = document.createElement('span');
    text.textContent = message;
    const dismiss = document.createElement('button');
    dismiss.type = 'button'; dismiss.textContent = '×'; dismiss.setAttribute('aria-label', 'Đóng thông báo');
    toast.append(text, dismiss);
    const region = document.getElementById('staffToastRegion');
    while (region.children.length >= 3) region.firstElementChild.remove();
    region.append(toast);
    let timer;
    const remove = () => {
      clearTimeout(timer); toast.classList.add('leaving');
      setTimeout(() => toast.remove(), 220);
    };
    const schedule = () => { clearTimeout(timer); timer = setTimeout(remove, 6000); };
    dismiss.addEventListener('click', remove);
    toast.addEventListener('mouseenter', () => clearTimeout(timer));
    toast.addEventListener('mouseleave', schedule);
    toast.addEventListener('focusin', () => clearTimeout(timer));
    toast.addEventListener('focusout', schedule);
    schedule();
  }

  cancelRole.addEventListener('click', () => { if (!savingRole) roleDialog.close(); });
  roleDialog.addEventListener('cancel', event => { if (savingRole) event.preventDefault(); });
  roleDialog.addEventListener('close', () => {
    const targetId = roleTarget?.id;
    roleTarget = null;
    [...staffTableBody.querySelectorAll('[data-action="open-menu"]')].find(el => el.dataset.id === targetId)?.focus();
  });
  document.getElementById('roleForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (savingRole || !roleTarget) return;
    if (roleSelect.value === roleTarget.role) { roleDialog.close(); return; }
    savingRole = true; confirmRole.disabled = true; cancelRole.disabled = true; roleSelect.disabled = true;
    confirmRole.textContent = 'Đang lưu…'; roleFeedback.hidden = true;
    try {
      const res = await fetch(`/api/admin/staff/${encodeURIComponent(roleTarget.id)}/role`, {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrfToken },
        body: JSON.stringify({ role: roleSelect.value })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.message || 'Không thể đổi vai trò.');
      roleDialog.close();
      showToast(data.message || 'Đã cập nhật vai trò thành công.');
      await Promise.all([loadStaffList(), loadAuditLogs()]);
    } catch (error) {
      roleFeedback.textContent = error.message || 'Lỗi kết nối máy chủ.';
      roleFeedback.hidden = false;
    } finally {
      savingRole = false; confirmRole.disabled = false; cancelRole.disabled = false; roleSelect.disabled = false;
      confirmRole.textContent = 'Xác nhận';
    }
  });
  document.addEventListener('click', event => {
    if (!actionMenu.contains(event.target) && !event.target.closest('[data-action="open-menu"]')) closeActionMenu();
  });
  document.addEventListener('keydown', event => {
    if (actionMenu.hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); closeActionMenu(true); }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const items = [...actionMenu.querySelectorAll('button:not(:disabled)')];
      const index = items.indexOf(document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }
    if (event.key === 'Tab') closeActionMenu();
  });
  window.addEventListener('resize', () => closeActionMenu());
  document.addEventListener('scroll', () => closeActionMenu(), true);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatVietnamTime(isoStr) {
    if (!isoStr) return '—';
    try {
      return new Intl.DateTimeFormat('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }).format(new Date(isoStr));
    } catch (e) {
      return isoStr;
    }
  }

  function showBanner(el, msg, type = 'success') {
    if (!el) return;
    el.textContent = msg;
    el.className = `feedback-banner ${type}`;
    el.style.display = 'block';
  }

  function hideBanner(el) {
    if (el) el.style.display = 'none';
  }

  function showGuard(title, message) {
    adminContent.style.display = 'none';
    accessGuardCard.style.display = 'block';
    guardTitle.textContent = title;
    guardMessage.textContent = message;
  }

  async function verifyAdminSession() {
    try {
      const res = await fetch('/api/staff-auth/me', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!res.ok) {
        showGuard('Chưa đăng nhập Admin', 'Vui lòng quay lại trang tra cứu và đăng nhập bằng tài khoản Admin.');
        return false;
      }
      const data = await res.json().catch(() => ({}));
      if (!data.authenticated || !data.user) {
        showGuard('Chưa đăng nhập Admin', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
        return false;
      }
      if (data.user.mustChangePassword) {
        showGuard('Cần đổi mật khẩu tạm', 'Vui lòng quay lại trang tra cứu để hoàn tất đổi mật khẩu lần đầu.');
        return false;
      }
      if (data.user.role !== 'admin') {
        showGuard('Không có quyền truy cập (403)', 'Chỉ tài khoản Admin mới được phép quản lý nhân viên.');
        return false;
      }

      currentUser = data.user;
      csrfToken = data.csrfToken || '';
      accessGuardCard.style.display = 'none';
      adminContent.style.display = 'block';
      btnAdminLogout.style.display = 'inline-flex';
      adminIdentityText.textContent = `Đang đăng nhập: ${currentUser.displayName} (${currentUser.username})`;
      return true;
    } catch (err) {
      showGuard('Lỗi kết nối', 'Không thể xác minh phiên đăng nhập: ' + err.message);
      return false;
    }
  }

  async function loadStaffList() {
    closeActionMenu();
    hideBanner(listFeedback);
    staffTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">Đang tải danh sách nhân viên...</td></tr>';

    const params = new URLSearchParams({
      page: String(currentPage),
      limit: String(pageLimit),
      status: staffStatusFilter.value || 'all'
    });
    const q = staffSearchInput.value.trim();
    if (q) params.set('q', q);

    try {
      const res = await fetch(`/api/admin/staff?${params.toString()}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        staffTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">Không tải được danh sách.</td></tr>';
        showBanner(listFeedback, data.message || 'Lỗi tải danh sách nhân viên.', 'error');
        return;
      }

      totalPages = data.totalPages || 1;
      const items = data.items || [];
      staffPaginationInfo.textContent = `Trang ${data.page}/${totalPages} • Tổng ${data.total} tài khoản`;
      btnPrevPage.disabled = currentPage <= 1;
      btnNextPage.disabled = currentPage >= totalPages;

      if (items.length === 0) {
        staffTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">Không có tài khoản nào phù hợp.</td></tr>';
        return;
      }

      staffTableBody.innerHTML = items.map(u => {
        const isSelf = currentUser && u.id === currentUser.id;
        const isStaff = u.role === 'staff';
        const statusBadge = u.status === 'active'
          ? '<span class="badge-status badge-active">Hoạt động</span>'
          : '<span class="badge-status badge-disabled">Đã khóa</span>';
        const tempBadge = u.mustChangePassword
          ? '<span class="badge-status badge-temp-pw">Chờ đổi MK</span>'
          : '';

        const actionsHtml = `<button type="button" class="btn-mini staff-more" data-action="open-menu"
          data-id="${escapeHtml(u.id)}" data-username="${escapeHtml(u.username)}"
          data-name="${escapeHtml(u.displayName)}" data-role="${escapeHtml(u.role)}" data-status="${escapeHtml(u.status)}"
          data-self="${isSelf}" aria-label="Thao tác với ${escapeHtml(u.username)}" aria-haspopup="menu" aria-controls="staffActionMenu" aria-expanded="false">⋯</button>`;

        return `
          <tr>
            <td><code>${escapeHtml(u.username)}</code></td>
            <td>${escapeHtml(u.displayName)}</td>
            <td>${isStaff ? 'Nhân viên' : 'Quản trị viên'}</td>
            <td>${statusBadge}${tempBadge}</td>
            <td>${escapeHtml(formatVietnamTime(u.createdAt))}</td>
            <td>${actionsHtml}</td>
          </tr>
        `;
      }).join('');
    } catch (err) {
      staffTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">Lỗi kết nối máy chủ.</td></tr>';
      showBanner(listFeedback, 'Lỗi tải danh sách: ' + err.message, 'error');
    }
  }

  async function loadAuditLogs() {
    auditTableBody.innerHTML = '<tr><td colspan="4" class="empty-state">Đang tải nhật ký...</td></tr>';
    try {
      const res = await fetch('/api/admin/staff/audit-logs?page=1&limit=20', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        auditTableBody.innerHTML = '<tr><td colspan="4" class="empty-state">Không tải được nhật ký.</td></tr>';
        return;
      }
      const items = data.items || [];
      if (items.length === 0) {
        auditTableBody.innerHTML = '<tr><td colspan="4" class="empty-state">Chưa có nhật ký thao tác nào.</td></tr>';
        return;
      }
      auditTableBody.innerHTML = items.map(l => `
        <tr>
          <td>${escapeHtml(formatVietnamTime(l.createdAt))}</td>
          <td><code>${escapeHtml(l.actorUsername || '—')}</code></td>
          <td><code>${escapeHtml(l.action)}</code></td>
          <td><code>${escapeHtml(l.targetUsername || '—')}</code></td>
        </tr>
      `).join('');
    } catch (e) {
      auditTableBody.innerHTML = '<tr><td colspan="4" class="empty-state">Lỗi tải nhật ký.</td></tr>';
    }
  }

  createStaffForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideBanner(createFeedback);
    btnCreateStaff.disabled = true;
    btnCreateStaff.textContent = 'Đang tạo...';

    try {
      const res = await fetch('/api/admin/staff', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({
          username: newUsername.value.trim(),
          displayName: newDisplayName.value.trim(),
          temporaryPassword: newTempPassword.value
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        showBanner(createFeedback, data.message || 'Không thể tạo tài khoản.', 'error');
        return;
      }
      createStaffForm.reset();
      showBanner(createFeedback, data.message || 'Đã tạo tài khoản thành công.', 'success');
      currentPage = 1;
      await Promise.all([loadStaffList(), loadAuditLogs()]);
    } catch (err) {
      showBanner(createFeedback, 'Lỗi kết nối: ' + err.message, 'error');
    } finally {
      btnCreateStaff.disabled = false;
      btnCreateStaff.textContent = '+ Tạo tài khoản';
    }
  });

  async function handleAccountAction(e) {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const username = btn.dataset.username;

    if (action === 'open-menu') {
      const wasOpen = menuTrigger === btn && !actionMenu.hidden;
      closeActionMenu();
      if (wasOpen) return;
      menuTrigger = btn;
      const attrs = 'data-id="' + escapeHtml(id) + '" data-username="' + escapeHtml(username) + '"';
      const self = btn.dataset.self === 'true';
      const staff = btn.dataset.role === 'staff';
      actionMenu.innerHTML = `<button type="button" role="menuitem" data-action="change-role" ${attrs}
        data-role="${escapeHtml(btn.dataset.role)}" ${self ? 'disabled title="Nhờ quản trị viên khác đổi vai trò của bạn"' : ''}>Đổi vai trò</button>
        ${staff ? `<button type="button" role="menuitem" data-action="edit-name" ${attrs} data-name="${escapeHtml(btn.dataset.name)}">Sửa tên</button>
        <button type="button" role="menuitem" data-action="toggle-status" ${attrs} data-next="${btn.dataset.status === 'active' ? 'disabled' : 'active'}" class="${btn.dataset.status === 'active' ? 'danger' : ''}">${btn.dataset.status === 'active' ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}</button>
        <button type="button" role="menuitem" data-action="reset-pw" ${attrs} class="warn">Đặt lại mật khẩu</button>` : ''}
        ${self ? '<button type="button" role="menuitem" disabled>Tài khoản của bạn</button>' : ''}`;
      actionMenu.hidden = false; btn.setAttribute('aria-expanded', 'true');
      const rect = btn.getBoundingClientRect();
      const height = actionMenu.offsetHeight;
      actionMenu.style.left = Math.max(8, Math.min(rect.right - actionMenu.offsetWidth, window.innerWidth - actionMenu.offsetWidth - 8)) + 'px';
      actionMenu.style.top = Math.max(8, rect.bottom + height + 8 > window.innerHeight ? rect.top - height - 6 : rect.bottom + 6) + 'px';
      actionMenu.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
      return;
    }
    closeActionMenu();
    if (action === 'change-role') {
      roleTarget = { id, username, role: btn.dataset.role };
      document.getElementById('roleDialogDescription').textContent = 'Chọn vai trò cho tài khoản “' + username + '”.';
      roleSelect.value = roleTarget.role; roleFeedback.hidden = true;
      roleDialog.showModal(); roleSelect.focus();
      return;
    }

    if (action === 'edit-name') {
      const nextName = window.prompt(`Nhập tên hiển thị mới cho "${username}":`, btn.dataset.name || '');
      if (nextName === null) return;
      const trimmed = nextName.trim();
      if (!trimmed || trimmed.length > 64) {
        showBanner(listFeedback, 'Tên hiển thị phải từ 1 đến 64 ký tự.', 'error');
        return;
      }
      const res = await fetch(`/api/admin/staff/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrfToken },
        body: JSON.stringify({ displayName: trimmed })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        showBanner(listFeedback, data.message || 'Không thể sửa tên hiển thị.', 'error');
        return;
      }
      showBanner(listFeedback, data.message, 'success');
      await Promise.all([loadStaffList(), loadAuditLogs()]);
    }

    if (action === 'toggle-status') {
      const nextStatus = btn.dataset.next;
      const confirmMsg = nextStatus === 'disabled'
        ? `Xác nhận KHÓA tài khoản "${username}" và thu hồi toàn bộ phiên đang đăng nhập?`
        : `Xác nhận MỞ KHÓA tài khoản "${username}"?`;
      if (!window.confirm(confirmMsg)) return;

      const res = await fetch(`/api/admin/staff/${encodeURIComponent(id)}/status`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrfToken },
        body: JSON.stringify({ status: nextStatus })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        showBanner(listFeedback, data.message || 'Không thể đổi trạng thái.', 'error');
        return;
      }
      showBanner(listFeedback, data.message, 'success');
      await Promise.all([loadStaffList(), loadAuditLogs()]);
    }

    if (action === 'reset-pw') {
      if (!window.confirm(`Xác nhận RESET MẬT KHẨU cho tài khoản "${username}"? Mọi phiên cũ của nhân viên này sẽ bị đăng xuất ngay.`)) {
        return;
      }
      const tempPw = window.prompt(`Nhập mật khẩu tạm mới cho "${username}" (tối thiểu 6 ký tự):`);
      if (tempPw === null) return;
      if (tempPw.length < 6 || tempPw.length > 128) {
        showBanner(listFeedback, 'Mật khẩu tạm phải từ 6 đến 128 ký tự.', 'error');
        return;
      }

      const res = await fetch(`/api/admin/staff/${encodeURIComponent(id)}/reset-password`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrfToken },
        body: JSON.stringify({ temporaryPassword: tempPw })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        showBanner(listFeedback, data.message || 'Không thể reset mật khẩu.', 'error');
        return;
      }
      showBanner(listFeedback, data.message, 'success');
      await Promise.all([loadStaffList(), loadAuditLogs()]);
    }
  }
  staffTableBody.addEventListener('click', handleAccountAction);
  actionMenu.addEventListener('click', handleAccountAction);

  staffSearchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      currentPage = 1;
      loadStaffList();
    }, 250);
  });

  staffStatusFilter.addEventListener('change', () => {
    currentPage = 1;
    loadStaffList();
  });

  btnRefreshStaffList.addEventListener('click', loadStaffList);
  btnRefreshAudit.addEventListener('click', loadAuditLogs);

  btnPrevPage.addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage--;
      loadStaffList();
    }
  });
  btnNextPage.addEventListener('click', () => {
    if (currentPage < totalPages) {
      currentPage++;
      loadStaffList();
    }
  });

  btnAdminLogout.addEventListener('click', async () => {
    await fetch('/api/staff-auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrfToken },
      body: '{}'
    }).catch(() => {});
    window.location.href = '/';
  });

  (async () => {
    const ok = await verifyAdminSession();
    if (ok) {
      await Promise.all([loadStaffList(), loadAuditLogs()]);
    }
  })();
});
