import { jsonResponse } from './_utils.js';

export const STAFF_COOKIE_NAME = 'cobe_staff_session';
export const PBKDF2_ITERATIONS = 100000;
export const SESSION_TTL_SECONDS = 12 * 3600;
export const ACCOUNT_LOCK_THRESHOLD = 5;
export const ACCOUNT_LOCK_MS = 5 * 60 * 1000;

export function getStaffDb(context) {
  return context && context.env && context.env.STAFF_DB ? context.env.STAFF_DB : null;
}

export function dbUnavailableResponse() {
  return jsonResponse({
    success: false,
    code: 'STAFF_DB_NOT_CONFIGURED',
    message: 'Cơ sở dữ liệu nhân viên (STAFF_DB) chưa được cấu hình.'
  }, 503);
}

export function normalizeUsername(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function isValidUsername(username) {
  return /^[a-z0-9._-]{3,32}$/.test(username);
}

export function validateDisplayName(name) {
  const s = String(name || '').trim();
  return s.length >= 1 && s.length <= 64 ? s : null;
}

export function validatePasswordStrength(password) {
  const s = String(password || '');
  return s.length >= 6 && s.length <= 128;
}

function bytesToHex(bytes) {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function generateRandomHex(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function sha256Hex(input) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(input)));
  return bytesToHex(new Uint8Array(digest));
}

export async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256'
    },
    keyMaterial,
    256
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derived))}`;
}

export async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 10000 || iterations > 100000) return false;
  const salt = hexToBytes(parts[2]);
  const expectedHex = parts[3];
  if (!salt || !expectedHex) return false;

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    256
  );
  const actualHex = bytesToHex(new Uint8Array(derived));
  return constantTimeEqualStr(actualHex, expectedHex.toLowerCase());
}

export function parseCookies(request) {
  const raw = request.headers.get('cookie') || '';
  const result = {};
  raw.split(';').forEach(part => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch (e) {
        result[key] = val;
      }
    }
  });
  return result;
}

function isHttpsRequest(request) {
  try {
    const url = new URL(request.url);
    if (url.protocol === 'https:') return true;
  } catch (e) {}
  return request.headers.get('x-forwarded-proto') === 'https';
}

export function buildSessionCookieHeader(request, token, maxAgeSeconds = SESSION_TTL_SECONDS) {
  const parts = [
    `${STAFF_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`
  ];
  if (isHttpsRequest(request)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function buildClearSessionCookieHeader(request) {
  return buildSessionCookieHeader(request, '', 0);
}

export function sanitizeUser(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    mustChangePassword: Boolean(row.must_change_password),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by || null,
    lastLoginAt: row.last_login_at || null
  };
}

export async function writeAuditLog(db, { actorId, actorUsername, targetUserId, targetUsername, action, details = null }) {
  try {
    await db
      .prepare(
        `INSERT INTO staff_audit_logs (id, actor_id, actor_username, target_user_id, target_username, action, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        actorId || null,
        actorUsername || null,
        targetUserId || null,
        targetUsername || null,
        action,
        details ? JSON.stringify(details) : null,
        new Date().toISOString()
      )
      .run();
  } catch (e) {
    console.warn('[AUDIT] Failed to write staff audit log:', e.message);
  }
}

export async function createStaffSession(db, user, request) {
  const rawToken = generateRandomHex(32);
  const tokenHash = await sha256Hex(rawToken);
  const csrfToken = generateRandomHex(24);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000).toISOString();
  const sessionId = crypto.randomUUID();
  const ua = String(request.headers.get('user-agent') || '').slice(0, 255);
  const ip = String(request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '').slice(0, 64);

  await db
    .prepare(
      `INSERT INTO staff_sessions (id, user_id, token_hash, csrf_token, token_version, user_agent, ip_address, expires_at, revoked_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
    )
    .bind(sessionId, user.id, tokenHash, csrfToken, user.token_version || 1, ua, ip, expiresAt, now.toISOString())
    .run();

  return { sessionId, rawToken, csrfToken, expiresAt };
}

export async function revokeAllUserSessions(db, userId) {
  const nowIso = new Date().toISOString();
  await db
    .prepare(`UPDATE staff_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`)
    .bind(nowIso, userId)
    .run();
}

export function validateCsrfOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const reqOrigin = new URL(request.url).origin;
    return origin === reqOrigin;
  } catch (e) {
    return false;
  }
}

export async function authenticateStaffRequest(context, options = {}) {
  const { allowMustChangePassword = false, requireRole = null, checkCsrf = false } = options;
  const db = getStaffDb(context);
  if (!db) {
    return { ok: false, response: dbUnavailableResponse() };
  }

  const cookies = parseCookies(context.request);
  const rawToken = cookies[STAFF_COOKIE_NAME];
  if (!rawToken) {
    return {
      ok: false,
      response: jsonResponse({
        success: false,
        code: 'STAFF_AUTH_REQUIRED',
        message: 'Vui lòng đăng nhập tài khoản nhân viên.'
      }, 401)
    };
  }

  const tokenHash = await sha256Hex(rawToken);
  const row = await db
    .prepare(
      `SELECT
         s.id AS session_id,
         s.csrf_token AS session_csrf_token,
         s.token_version AS session_token_version,
         s.expires_at AS session_expires_at,
         s.revoked_at AS session_revoked_at,
         u.id, u.username, u.display_name, u.password_hash, u.role, u.status,
         u.must_change_password, u.token_version, u.created_at, u.updated_at, u.created_by, u.last_login_at
       FROM staff_sessions s
       JOIN staff_users u ON u.id = s.user_id
       WHERE s.token_hash = ?
       LIMIT 1`
    )
    .bind(tokenHash)
    .first();

  if (!row || row.session_revoked_at) {
    return {
      ok: false,
      response: jsonResponse({
        success: false,
        code: 'STAFF_SESSION_INVALID',
        message: 'Phiên đăng nhập không hợp lệ hoặc đã bị thu hồi.'
      }, 401, { 'Set-Cookie': buildClearSessionCookieHeader(context.request) })
    };
  }

  if (new Date(row.session_expires_at).getTime() <= Date.now()) {
    return {
      ok: false,
      response: jsonResponse({
        success: false,
        code: 'STAFF_SESSION_EXPIRED',
        message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
      }, 401, { 'Set-Cookie': buildClearSessionCookieHeader(context.request) })
    };
  }

  if (row.status !== 'active' || Number(row.session_token_version) !== Number(row.token_version)) {
    return {
      ok: false,
      response: jsonResponse({
        success: false,
        code: 'STAFF_ACCOUNT_REVOKED',
        message: 'Tài khoản đã bị khóa hoặc phiên đã hết hiệu lực.'
      }, 401, { 'Set-Cookie': buildClearSessionCookieHeader(context.request) })
    };
  }

  if (checkCsrf) {
    if (!validateCsrfOrigin(context.request)) {
      return {
        ok: false,
        response: jsonResponse({
          success: false,
          code: 'CSRF_ORIGIN_MISMATCH',
          message: 'Yêu cầu bị từ chối do nguồn gửi không hợp lệ.'
        }, 403)
      };
    }
    const headerCsrf = String(context.request.headers.get('x-csrf-token') || '').trim();
    if (!headerCsrf || !constantTimeEqualStr(headerCsrf, row.session_csrf_token)) {
      return {
        ok: false,
        response: jsonResponse({
          success: false,
          code: 'CSRF_TOKEN_INVALID',
          message: 'Thiếu hoặc sai mã bảo vệ CSRF.'
        }, 403)
      };
    }
  }

  if (!allowMustChangePassword && Boolean(row.must_change_password)) {
    return {
      ok: false,
      response: jsonResponse({
        success: false,
        code: 'MUST_CHANGE_PASSWORD',
        message: 'Bạn phải đổi mật khẩu tạm trước khi sử dụng chức năng này.'
      }, 403)
    };
  }

  if (requireRole && row.role !== requireRole) {
    return {
      ok: false,
      response: jsonResponse({
        success: false,
        code: 'FORBIDDEN',
        message: 'Bạn không có quyền thực hiện thao tác này.'
      }, 403)
    };
  }

  return {
    ok: true,
    db,
    user: sanitizeUser(row),
    passwordHash: row.password_hash,
    tokenVersion: row.token_version,
    session: {
      id: row.session_id,
      csrfToken: row.session_csrf_token,
      expiresAt: row.session_expires_at
    }
  };
}
