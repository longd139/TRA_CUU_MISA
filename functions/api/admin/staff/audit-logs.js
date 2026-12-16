import { jsonResponse } from '../../../_utils.js';
import { authenticateStaffRequest } from '../../../_staff_auth.js';

export async function onRequestGet(context) {
  const auth = await authenticateStaffRequest(context, {
    requireRole: 'admin',
    checkCsrf: false
  });
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const rawLimit = parseInt(url.searchParams.get('limit') || '20', 10) || 20;
  const limit = Math.min(50, Math.max(1, rawLimit));
  const offset = (page - 1) * limit;

  const countRow = await auth.db
    .prepare(`SELECT COUNT(*) AS total FROM staff_audit_logs`)
    .first();
  const total = Number((countRow && countRow.total) || 0);

  const rows = await auth.db
    .prepare(
      `SELECT id, actor_id, actor_username, target_user_id, target_username, action, details, created_at
       FROM staff_audit_logs
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`
    )
    .bind(limit, offset)
    .all();

  return jsonResponse({
    success: true,
    items: (rows.results || []).map(r => ({
      id: r.id,
      actorId: r.actor_id,
      actorUsername: r.actor_username,
      targetUserId: r.target_user_id,
      targetUsername: r.target_username,
      action: r.action,
      details: r.details ? JSON.parse(r.details) : null,
      createdAt: r.created_at
    })),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit))
  });
}
