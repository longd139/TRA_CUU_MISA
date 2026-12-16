import { jsonResponse } from '../../../../_utils.js';
import {
  authenticateStaffRequest,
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
    const nextStatus = String(body.status || '').trim().toLowerCase();
    if (nextStatus !== 'active' && nextStatus !== 'disabled') {
      return jsonResponse({
        success: false,
        message: 'Trạng thái không hợp lệ (chỉ nhận active hoặc disabled).'
      }, 400);
    }

    if (targetId === auth.user.id) {
      return jsonResponse({
        success: false,
        message: 'Không thể tự khóa tài khoản đang đăng nhập.'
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
        message: 'Chỉ được khóa/mở khóa tài khoản nhân viên (staff).'
      }, 403);
    }

    const nowIso = new Date().toISOString();
    const nextVersion = nextStatus === 'disabled'
      ? Number(existing.token_version || 1) + 1
      : Number(existing.token_version || 1);

    await auth.db
      .prepare(`UPDATE staff_users SET status = ?, token_version = ?, updated_at = ? WHERE id = ?`)
      .bind(nextStatus, nextVersion, nowIso, targetId)
      .run();

    if (nextStatus === 'disabled') {
      await revokeAllUserSessions(auth.db, targetId);
    }

    await writeAuditLog(auth.db, {
      actorId: auth.user.id,
      actorUsername: auth.user.username,
      targetUserId: existing.id,
      targetUsername: existing.username,
      action: nextStatus === 'disabled' ? 'disable_staff' : 'enable_staff',
      details: { previousStatus: existing.status, newStatus: nextStatus }
    });

    return jsonResponse({
      success: true,
      message: nextStatus === 'disabled'
        ? `Đã khóa tài khoản "${existing.username}" và thu hồi toàn bộ phiên.`
        : `Đã mở khóa tài khoản "${existing.username}".`,
      user: sanitizeUser({ ...existing, status: nextStatus, updated_at: nowIso })
    });
  } catch (err) {
    return jsonResponse({ success: false, message: 'Không thể thay đổi trạng thái tài khoản.' }, 500);
  }
}
