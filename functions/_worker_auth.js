import { jsonResponse } from './_utils.js';
import { getStaffDb, dbUnavailableResponse, sha256Hex } from './_staff_auth.js';

export async function authenticateWorkerRequest(context) {
  const db = getStaffDb(context);
  if (!db) {
    return { ok: false, response: dbUnavailableResponse() };
  }

  const req = context.request;
  const authHeader = req.headers.get('authorization') || '';
  const rawToken = String(
    req.headers.get('x-worker-token') ||
    (authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '')
  ).trim();

  if (!rawToken) {
    return {
      ok: false,
      response: jsonResponse({
        success: false,
        code: 'WORKER_AUTH_REQUIRED',
        message: 'Thiếu thông tin xác thực worker.'
      }, 401)
    };
  }

  const tokenHash = await sha256Hex(rawToken);
  const worker = await db
    .prepare(`SELECT id, name, status FROM reconciliation_workers WHERE token_hash = ? LIMIT 1`)
    .bind(tokenHash)
    .first();

  if (!worker || worker.status !== 'active') {
    return {
      ok: false,
      response: jsonResponse({
        success: false,
        code: 'WORKER_AUTH_INVALID',
        message: 'Worker credential không hợp lệ hoặc đã bị thu hồi.'
      }, 401)
    };
  }

  await db
    .prepare(`UPDATE reconciliation_workers SET last_seen_at = ? WHERE id = ?`)
    .bind(new Date().toISOString(), worker.id)
    .run()
    .catch(() => {});

  return { ok: true, db, worker };
}
