import { jsonResponse } from '../../../../_utils.js';
import { authenticateStaffRequest, sanitizeUser } from '../../../../_staff_auth.js';
import { assertion, clearAssertion, isGuardConflict } from '../../../../_transactions.js';

export async function onRequestPost(context) {
  const auth = await authenticateStaffRequest(context, { requireRole: 'admin', checkCsrf: true });
  if (!auth.ok) return auth.response;
  const targetId = String(context.params?.id || '').trim();
  if (!targetId) return jsonResponse({ success: false, message: 'Thiếu mã tài khoản.' }, 400);
  try {
    const body = await context.request.json().catch(() => ({}));
    const role = body.role;
    if (!['admin', 'staff'].includes(role)) {
      return jsonResponse({ success: false, message: 'Vai trò chỉ nhận admin hoặc staff.' }, 400);
    }
    if (targetId === auth.user.id) {
      return jsonResponse({ success: false, message: 'Không thể tự thay đổi vai trò. Hãy nhờ quản trị viên khác thực hiện.' }, 400);
    }
    const existing = await auth.db.prepare('SELECT * FROM staff_users WHERE id = ?').bind(targetId).first();
    if (!existing) return jsonResponse({ success: false, message: 'Không tìm thấy tài khoản.' }, 404);
    if (existing.role === role) return jsonResponse({ success: true, message: 'Vai trò không thay đổi.', user: sanitizeUser(existing) });
    const now = new Date().toISOString();
    const guardId = crypto.randomUUID();
    // Recheck the actor and target inside the atomic batch: simultaneous role
    // changes must not use privileges read before another request revoked them.
    await auth.db.batch([
      assertion(auth.db, guardId, `EXISTS (
        SELECT 1 FROM staff_users WHERE id = ? AND role = 'admin' AND status = 'active'
        AND must_change_password = 0 AND token_version = ?)
        AND EXISTS (SELECT 1 FROM staff_users WHERE id = ? AND role = ? AND token_version = ?)
        AND (? = 'admin' OR EXISTS (SELECT 1 FROM staff_users WHERE id != ?
          AND role = 'admin' AND status = 'active' AND must_change_password = 0))`,
      [auth.user.id, auth.tokenVersion, targetId, existing.role, existing.token_version, role, targetId]),
      auth.db.prepare('UPDATE staff_users SET role = ?, token_version = token_version + 1, updated_at = ? WHERE id = ?')
        .bind(role, now, targetId),
      auth.db.prepare('UPDATE staff_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(now, targetId),
      auth.db.prepare(`INSERT INTO staff_audit_logs
        (id, actor_id, actor_username, target_user_id, target_username, action, details, created_at)
        VALUES (?, ?, ?, ?, ?, 'change_role', ?, ?)`)
        .bind(crypto.randomUUID(), auth.user.id, auth.user.username, targetId, existing.username,
          JSON.stringify({ previousRole: existing.role, newRole: role }), now),
      clearAssertion(auth.db, guardId)
    ]);
    return jsonResponse({ success: true,
      message: `Đã đổi vai trò của "${existing.username}" thành ${role.toUpperCase()}. Tài khoản cần đăng nhập lại.`,
      user: sanitizeUser({ ...existing, role, updated_at: now }) });
  } catch (error) {
    if (isGuardConflict(error)) return jsonResponse({ success: false,
      message: 'Quyền hoặc tài khoản đã thay đổi. Hệ thống phải còn quản trị viên hoạt động; hãy tải lại danh sách.' }, 409);
    return jsonResponse({ success: false, message: 'Không thể thay đổi vai trò tài khoản.' }, 500);
  }
}
