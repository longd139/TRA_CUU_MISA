import { jsonResponse } from '../../_utils.js';
import {
  authenticateStaffRequest,
  validatePasswordStrength,
  verifyPassword,
  hashPassword,
  revokeAllUserSessions,
  createStaffSession,
  buildSessionCookieHeader,
  writeAuditLog
} from '../../_staff_auth.js';

export async function onRequestPost(context) {
  const auth = await authenticateStaffRequest(context, {
    allowMustChangePassword: true,
    checkCsrf: true
  });

  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body = await context.request.json().catch(() => ({}));
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    const confirmPassword = String(body.confirmPassword || '');

    if (!currentPassword || !newPassword || !confirmPassword) {
      return jsonResponse({
        success: false,
        message: 'Vui lòng nhập đầy đủ mật khẩu hiện tại, mật khẩu mới và xác nhận.'
      }, 400);
    }

    if (!validatePasswordStrength(newPassword)) {
      return jsonResponse({
        success: false,
        message: 'Mật khẩu mới phải có từ 6 đến 128 ký tự.'
      }, 400);
    }

    if (newPassword !== confirmPassword) {
      return jsonResponse({
        success: false,
        message: 'Xác nhận mật khẩu mới không khớp.'
      }, 400);
    }

    if (newPassword === currentPassword) {
      return jsonResponse({
        success: false,
        message: 'Mật khẩu mới phải khác mật khẩu hiện tại.'
      }, 400);
    }

    const currentValid = await verifyPassword(currentPassword, auth.passwordHash);
    if (!currentValid) {
      return jsonResponse({
        success: false,
        message: 'Mật khẩu hiện tại không đúng.'
      }, 400);
    }

    const newHash = await hashPassword(newPassword);
    const nowIso = new Date().toISOString();
    const nextTokenVersion = Number(auth.tokenVersion || 1) + 1;

    await auth.db
      .prepare(
        `UPDATE staff_users
         SET password_hash = ?, must_change_password = 0, token_version = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(newHash, nextTokenVersion, nowIso, auth.user.id)
      .run();

    // Revoke all old sessions, then issue a fresh session for current request
    await revokeAllUserSessions(auth.db, auth.user.id);

    const newSession = await createStaffSession(
      auth.db,
      { id: auth.user.id, token_version: nextTokenVersion },
      context.request
    );

    await writeAuditLog(auth.db, {
      actorId: auth.user.id,
      actorUsername: auth.user.username,
      targetUserId: auth.user.id,
      targetUsername: auth.user.username,
      action: 'change_password',
      details: { firstLoginCompleted: auth.user.mustChangePassword }
    });

    return jsonResponse(
      {
        success: true,
        message: 'Đổi mật khẩu thành công!',
        user: {
          ...auth.user,
          mustChangePassword: false,
          updatedAt: nowIso
        },
        csrfToken: newSession.csrfToken
      },
      200,
      { 'Set-Cookie': buildSessionCookieHeader(context.request, newSession.rawToken) }
    );
  } catch (err) {
    return jsonResponse({
      success: false,
      message: 'Không thể đổi mật khẩu lúc này.'
    }, 500);
  }
}
