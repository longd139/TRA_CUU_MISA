import { jsonResponse } from '../../../../_utils.js';
import {
  authenticateStaffRequest,
  validatePasswordStrength,
  hashPassword,
  revokeAllUserSessions,
  sanitizeUser,
  writeAuditLog
} from '../../../../_staff_auth.js';

export async function onRequestPost(context) {
  const auth = await authenticateStaffRequest(context, {
    requireRole: 'admin',
    checkCsrf: true
  });
  if (!auth.ok) return auth.response;

  const targetId = String((context.params && context.params.id) || '').trim();
  if (!targetId) {
    return jsonResponse({ success: false, message: 'Thiếu mã tài khoản.' }, 400);
  }

  try {
    const body = await context.request.json().catch(() => ({}));
    const temporaryPassword = String(body.temporaryPassword || '');

    if (!validatePasswordStrength(temporaryPassword)) {
      return jsonResponse({
        success: false,
        message: 'Mật khẩu tạm mới phải có từ 6 đến 128 ký tự.'
      }, 400);
    }

    const existing = await auth.db
      .prepare(`SELECT id, username, display_name, role, status, must_change_password, token_version, created_at, updated_at, created_by, last_login_at FROM staff_users WHERE id = ? LIMIT 1`)
      .bind(targetId)
      .first();

    if (!existing) {
      return jsonResponse({ success: false, message: 'Không tìm thấy tài khoản.' }, 404);
    }

    if (existing.role !== 'staff') {
      return jsonResponse({
        success: false,
        message: 'Chỉ được reset mật khẩu cho tài khoản nhân viên (staff).'
      }, 403);
    }

    const newHash = await hashPassword(temporaryPassword);
    const nowIso = new Date().toISOString();
    const nextVersion = Number(existing.token_version || 1) + 1;

    await auth.db
      .prepare(
        `UPDATE staff_users
         SET password_hash = ?, must_change_password = 1, token_version = ?,
             failed_login_count = 0, locked_until = NULL, updated_at = ?
         WHERE id = ?`
      )
      .bind(newHash, nextVersion, nowIso, targetId)
      .run();

    await revokeAllUserSessions(auth.db, targetId);

    await writeAuditLog(auth.db, {
      actorId: auth.user.id,
      actorUsername: auth.user.username,
      targetUserId: existing.id,
      targetUsername: existing.username,
      action: 'reset_password',
      details: { mustChangePassword: true }
    });

    return jsonResponse({
      success: true,
      message: `Đã đặt lại mật khẩu tạm cho "${existing.username}" và thu hồi các phiên cũ.`,
      user: sanitizeUser({ ...existing, must_change_password: 1, updated_at: nowIso })
    });
  } catch (err) {
    return jsonResponse({ success: false, message: 'Không thể đặt lại mật khẩu.' }, 500);
  }
}
