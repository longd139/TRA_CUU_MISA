import { jsonResponse } from '../../_utils.js';
import { authenticateStaffRequest, buildClearSessionCookieHeader } from '../../_staff_auth.js';

export async function onRequestPost(context) {
  const auth = await authenticateStaffRequest(context, {
    allowMustChangePassword: true,
    checkCsrf: true
  });

  if (!auth.ok) {
    return auth.response;
  }

  await auth.db
    .prepare(`UPDATE staff_sessions SET revoked_at = ? WHERE id = ?`)
    .bind(new Date().toISOString(), auth.session.id)
    .run();

  return jsonResponse(
    {
      success: true,
      message: 'Đã đăng xuất khỏi phiên hiện tại.'
    },
    200,
    { 'Set-Cookie': buildClearSessionCookieHeader(context.request) }
  );
}
