import { jsonResponse } from '../../../_utils.js';
import {
  authenticateStaffRequest,
  normalizeUsername,
  isValidUsername,
  validateDisplayName,
  validatePasswordStrength,
  hashPassword,
  sanitizeUser,
  writeAuditLog
} from '../../../_staff_auth.js';

export async function onRequestGet(context) {
  const auth = await authenticateStaffRequest(context, {
    requireRole: 'admin',
    checkCsrf: false
  });
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const q = String(url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 64);
  const status = String(url.searchParams.get('status') || 'all').trim().toLowerCase();
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const rawLimit = parseInt(url.searchParams.get('limit') || '20', 10) || 20;
  const limit = Math.min(50, Math.max(1, rawLimit));
  const offset = (page - 1) * limit;

  const whereClauses = [];
  const params = [];

  if (status === 'active' || status === 'disabled') {
    whereClauses.push('status = ?');
    params.push(status);
  }

  if (q) {
    whereClauses.push('(LOWER(username) LIKE ? OR LOWER(display_name) LIKE ?)');
    const likePattern = `%${q}%`;
    params.push(likePattern, likePattern);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const countRow = await auth.db
    .prepare(`SELECT COUNT(*) AS total FROM staff_users ${whereSql}`)
    .bind(...params)
    .first();

  const total = Number((countRow && countRow.total) || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const listResult = await auth.db
    .prepare(
      `SELECT id, username, display_name, role, status, must_change_password,
              created_at, updated_at, created_by, last_login_at
       FROM staff_users
       ${whereSql}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...params, limit, offset)
    .all();

  const items = (listResult.results || []).map(sanitizeUser);

  return jsonResponse({
    success: true,
    items,
    total,
    page,
    limit,
    totalPages
  });
}

export async function onRequestPost(context) {
  const auth = await authenticateStaffRequest(context, {
    requireRole: 'admin',
    checkCsrf: true
  });
  if (!auth.ok) return auth.response;

  try {
    const body = await context.request.json().catch(() => ({}));
    const username = normalizeUsername(body.username);
    const displayName = validateDisplayName(body.displayName);
    const temporaryPassword = String(body.temporaryPassword || '');

    if (!isValidUsername(username)) {
      return jsonResponse({
        success: false,
        message: 'Tên đăng nhập phải dài 3-32 ký tự (chỉ gồm chữ thường, số, ., _, -).'
      }, 400);
    }

    if (!displayName) {
      return jsonResponse({
        success: false,
        message: 'Tên hiển thị phải từ 1 đến 64 ký tự.'
      }, 400);
    }

    if (!validatePasswordStrength(temporaryPassword)) {
      return jsonResponse({
        success: false,
        message: 'Mật khẩu tạm phải có từ 6 đến 128 ký tự.'
      }, 400);
    }

    const passwordHash = await hashPassword(temporaryPassword);
    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    try {
      await auth.db
        .prepare(
          `INSERT INTO staff_users (
             id, username, display_name, password_hash, role, status,
             must_change_password, token_version, created_at, updated_at, created_by
           ) VALUES (?, ?, ?, ?, 'staff', 'active', 1, 1, ?, ?, ?)`
        )
        .bind(id, username, displayName, passwordHash, nowIso, nowIso, auth.user.username)
        .run();
    } catch (dbErr) {
      const msg = String(dbErr && dbErr.message || '').toLowerCase();
      if (msg.includes('unique') || msg.includes('constraint')) {
        return jsonResponse({
          success: false,
          code: 'USERNAME_EXISTS',
          message: 'Tên đăng nhập đã tồn tại trên hệ thống.'
        }, 409);
      }
      throw dbErr;
    }

    await writeAuditLog(auth.db, {
      actorId: auth.user.id,
      actorUsername: auth.user.username,
      targetUserId: id,
      targetUsername: username,
      action: 'create_staff',
      details: { displayName, role: 'staff' }
    });

    return jsonResponse({
      success: true,
      message: `Đã tạo tài khoản nhân viên "${username}".`,
      user: {
        id,
        username,
        displayName,
        role: 'staff',
        status: 'active',
        mustChangePassword: true,
        createdAt: nowIso,
        updatedAt: nowIso,
        createdBy: auth.user.username,
        lastLoginAt: null
      }
    }, 201);
  } catch (err) {
    return jsonResponse({
      success: false,
      message: 'Không thể tạo tài khoản nhân viên.'
    }, 500);
  }
}
