import { jsonResponse } from '../../../_utils.js';
import {
  authenticateStaffRequest,
  validateDisplayName,
  sanitizeUser,
  writeAuditLog
} from '../../../_staff_auth.js';

export async function onRequestPatch(context) {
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
    const displayName = validateDisplayName(body.displayName);
    if (!displayName) {
      return jsonResponse({
        success: false,
        message: 'Tên hiển thị phải từ 1 đến 64 ký tự.'
      }, 400);
    }

    const existing = await auth.db
      .prepare(`SELECT id, username, display_name, role, status, must_change_password, created_at, updated_at, created_by, last_login_at FROM staff_users WHERE id = ? LIMIT 1`)
      .bind(targetId)
      .first();

    if (!existing) {
      return jsonResponse({ success: false, message: 'Không tìm thấy tài khoản.' }, 404);
    }

    if (existing.role !== 'staff') {
      return jsonResponse({
        success: false,
        message: 'Chỉ được chỉnh sửa tài khoản nhân viên (staff) tại đây.'
      }, 403);
    }

    const nowIso = new Date().toISOString();
    await auth.db
      .prepare(`UPDATE staff_users SET display_name = ?, updated_at = ? WHERE id = ?`)
      .bind(displayName, nowIso, targetId)
      .run();

    await writeAuditLog(auth.db, {
      actorId: auth.user.id,
      actorUsername: auth.user.username,
      targetUserId: existing.id,
      targetUsername: existing.username,
      action: 'update_display_name',
      details: { oldDisplayName: existing.display_name, newDisplayName: displayName }
    });

    return jsonResponse({
      success: true,
      message: `Đã cập nhật tên hiển thị cho "${existing.username}".`,
      user: sanitizeUser({ ...existing, display_name: displayName, updated_at: nowIso })
    });
  } catch (err) {
    return jsonResponse({ success: false, message: 'Không thể cập nhật tài khoản.' }, 500);
  }
}
