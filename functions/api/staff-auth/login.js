import { jsonResponse, checkRateLimit } from '../../_utils.js';
import {
  getStaffDb,
  dbUnavailableResponse,
  normalizeUsername,
  isValidUsername,
  verifyPassword,
  createStaffSession,
  buildSessionCookieHeader,
  sanitizeUser,
  ACCOUNT_LOCK_THRESHOLD,
  ACCOUNT_LOCK_MS
} from '../../_staff_auth.js';

const INVALID_CREDENTIALS_MSG = 'Tên đăng nhập hoặc mật khẩu không đúng.';

export async function onRequestPost(context) {
  const clientIp = context.request.headers.get('cf-connecting-ip') || context.request.headers.get('x-forwarded-for') || 'unknown';
  const ipRate = checkRateLimit(`staff_login_ip_${clientIp}`, 20, 60000);
  if (!ipRate.allowed) {
    return jsonResponse({
      success: false,
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Quá nhiều lần đăng nhập từ địa chỉ này. Vui lòng thử lại sau 1 phút.'
    }, 429);
  }

  const db = getStaffDb(context);
  if (!db) return dbUnavailableResponse();

  try {
    const body = await context.request.json().catch(() => ({}));
    const username = normalizeUsername(body.username);
    const password = String(body.password || '');

    if (!isValidUsername(username) || !password || password.length > 128) {
      return jsonResponse({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: INVALID_CREDENTIALS_MSG
      }, 401);
    }

    const user = await db
      .prepare(
        `SELECT id, username, display_name, password_hash, role, status, must_change_password,
                token_version, failed_login_count, locked_until, created_at, updated_at, created_by, last_login_at
         FROM staff_users
         WHERE username = ?
         LIMIT 1`
      )
      .bind(username)
      .first();

    if (!user) {
      return jsonResponse({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: INVALID_CREDENTIALS_MSG
      }, 401);
    }

    // Per-account temporary cooldown (prevents permanent lockout DOS)
    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      return jsonResponse({
        success: false,
        code: 'LOGIN_COOLDOWN',
        message: 'Tài khoản tạm thời thử sai quá nhiều lần. Vui lòng thử lại sau vài phút.'
      }, 429);
    }

    const passwordOk = await verifyPassword(password, user.password_hash);
    const nowIso = new Date().toISOString();

    if (!passwordOk) {
      const nextCount = Number(user.failed_login_count || 0) + 1;
      const lockedUntil = nextCount >= ACCOUNT_LOCK_THRESHOLD
        ? new Date(Date.now() + ACCOUNT_LOCK_MS).toISOString()
        : null;

      await db
        .prepare(
          `UPDATE staff_users
           SET failed_login_count = ?, last_failed_login_at = ?, locked_until = ?
           WHERE id = ?`
        )
        .bind(lockedUntil ? 0 : nextCount, nowIso, lockedUntil, user.id)
        .run();

      return jsonResponse({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: INVALID_CREDENTIALS_MSG
      }, 401);
    }

    // Do not leak account status before password check; reject disabled accounts with unified message
    if (user.status !== 'active') {
      return jsonResponse({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: INVALID_CREDENTIALS_MSG
      }, 401);
    }

    await db
      .prepare(
        `UPDATE staff_users
         SET failed_login_count = 0, last_failed_login_at = NULL, locked_until = NULL, last_login_at = ?
         WHERE id = ?`
      )
      .bind(nowIso, user.id)
      .run();

    const session = await createStaffSession(db, user, context.request);
    const cookieHeader = buildSessionCookieHeader(context.request, session.rawToken);

    return jsonResponse(
      {
        success: true,
        message: 'Đăng nhập thành công!',
        user: sanitizeUser({ ...user, last_login_at: nowIso }),
        csrfToken: session.csrfToken
      },
      200,
      { 'Set-Cookie': cookieHeader }
    );
  } catch (err) {
    return jsonResponse({
      success: false,
      message: 'Lỗi xử lý đăng nhập.'
    }, 500);
  }
}
