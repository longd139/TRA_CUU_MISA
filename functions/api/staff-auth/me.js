import { jsonResponse } from '../../_utils.js';
import { authenticateStaffRequest } from '../../_staff_auth.js';

export async function onRequestGet(context) {
  const auth = await authenticateStaffRequest(context, {
    allowMustChangePassword: true,
    checkCsrf: false
  });

  if (!auth.ok) {
    return auth.response;
  }

  return jsonResponse({
    success: true,
    authenticated: true,
    user: auth.user,
    csrfToken: auth.session.csrfToken
  });
}
