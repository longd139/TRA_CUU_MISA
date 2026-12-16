import { jsonResponse, checkRateLimit, getProductsData } from '../../_utils.js';
import { authenticateStaffRequest } from '../../_staff_auth.js';
import {
  REPORT_STATUSES,
  getBranchId,
  resolveCatalogProduct,
  validateAndBuildReportData,
  computeRequestHash,
  generateReportCode,
  formatReportSummary,
  writeStockReportAuditLog
} from '../../_stock_reports.js';

export async function onRequestGet(context) {
  const auth = await authenticateStaffRequest(context, { checkCsrf: false });
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const status = String(url.searchParams.get('status') || 'all').trim();
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const rawLimit = parseInt(url.searchParams.get('limit') || '15', 10) || 15;
  const limit = Math.min(50, Math.max(1, rawLimit));
  const offset = (page - 1) * limit;

  const where = ['reporter_id = ?'];
  const params = [auth.user.id];

  if (status !== 'all' && REPORT_STATUSES.has(status)) {
    where.push('status = ?');
    params.push(status);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;

  const countRow = await auth.db
    .prepare(`SELECT COUNT(*) AS total FROM stock_reports ${whereSql}`)
    .bind(...params)
    .first();
  const unreadRow = await auth.db
    .prepare(`SELECT COUNT(*) AS unread FROM stock_reports WHERE reporter_id = ? AND staff_notified_unread = 1`)
    .bind(auth.user.id)
    .first();

  const total = Number((countRow && countRow.total) || 0);
  const unreadCount = Number((unreadRow && unreadRow.unread) || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const rows = await auth.db
    .prepare(
      `SELECT * FROM stock_reports
       ${whereSql}
       ORDER BY submitted_at DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...params, limit, offset)
    .all();

  return jsonResponse({
    success: true,
    items: (rows.results || []).map(formatReportSummary),
    unreadCount,
    total,
    page,
    limit,
    totalPages
  });
}

export async function onRequestPost(context) {
  const auth = await authenticateStaffRequest(context, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`stock_report_write_${auth.user.id}`, 30, 60000);
  if (!rate.allowed) {
    return jsonResponse({
      success: false,
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Thao tác gửi báo cáo quá nhanh. Vui lòng thử lại sau 1 phút.'
    }, 429);
  }

  const rawBodyText = await context.request.text().catch(() => '');
  if (rawBodyText.length > 65536) {
    return jsonResponse({ success: false, message: 'Dữ liệu gửi lên vượt quá giới hạn cho phép.' }, 413);
  }

  let body;
  try {
    body = JSON.parse(rawBodyText || '{}');
  } catch (e) {
    return jsonResponse({ success: false, message: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const idempotencyKey = String(
    context.request.headers.get('x-idempotency-key') || body.idempotencyKey || ''
  ).trim();
  if (!idempotencyKey || idempotencyKey.length > 100) {
    return jsonResponse({
      success: false,
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Thiếu mã chống gửi trùng (idempotencyKey).'
    }, 400);
  }

  const products = await getProductsData(context);
  const resolved = resolveCatalogProduct(products, {
    productId: body.productId,
    productSku: body.productSku
  });
  if (!resolved.ok) {
    return jsonResponse({ success: false, message: resolved.message }, resolved.status);
  }

  const branchId = getBranchId(context);
  const validated = validateAndBuildReportData(resolved.product, body, { branchId });
  if (!validated.ok) {
    return jsonResponse({ success: false, message: validated.message }, validated.status);
  }

  const { reportType, countedAt, scope, note, payload, snapshot } = validated.data;
  const requestHash = await computeRequestHash({
    reportType,
    productId: resolved.product.id || resolved.product.sku,
    productSku: resolved.product.sku,
    countedAt,
    scope,
    note,
    payload
  });

  // Check existing idempotency key
  const existingIdem = await auth.db
    .prepare(
      `SELECT request_hash, response_status, response_body
       FROM stock_report_idempotency
       WHERE user_id = ? AND action_scope = 'create' AND idempotency_key = ?
       LIMIT 1`
    )
    .bind(auth.user.id, idempotencyKey)
    .first();

  if (existingIdem) {
    if (existingIdem.request_hash !== requestHash) {
      return jsonResponse({
        success: false,
        code: 'IDEMPOTENCY_CONFLICT',
        message: 'Mã gửi trùng đã được dùng cho một nội dung báo cáo khác.'
      }, 409);
    }
    return new Response(existingIdem.response_body, {
      status: Number(existingIdem.response_status) || 201,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  const reportId = crypto.randomUUID();
  const reportCode = generateReportCode();
  const nowIso = new Date().toISOString();
  const payloadJson = JSON.stringify(payload);
  const snapshotJson = JSON.stringify(snapshot);

  const responseObj = {
    success: true,
    message: `Đã gửi báo cáo tồn thực tế ${reportCode} thành công!`,
    report: {
      id: reportId,
      reportCode,
      reporterId: auth.user.id,
      reporterUsername: auth.user.username,
      reporterDisplayName: auth.user.displayName,
      branchId,
      productId: snapshot.productId,
      productSku: snapshot.sku,
      parentSku: snapshot.parentSku,
      productName: snapshot.name,
      productColor: snapshot.color,
      productImageUrl: snapshot.imageUrl,
      reportType,
      status: 'pending',
      currentRevision: 1,
      countedAt,
      submittedAt: nowIso,
      scope,
      note,
      payload,
      snapshot,
      createdAt: nowIso,
      updatedAt: nowIso
    }
  };
  const responseBodyStr = JSON.stringify(responseObj);

  try {
    await auth.db.batch([
      auth.db
        .prepare(
          `INSERT INTO stock_reports (
             id, report_code, reporter_id, reporter_username, reporter_display_name, branch_id,
             product_id, product_sku, parent_sku, product_name, product_color, product_image_url,
             report_type, status, current_revision, counted_at, submitted_at, scope, note,
             payload_json, snapshot_json, staff_notified_unread, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
        )
        .bind(
          reportId,
          reportCode,
          auth.user.id,
          auth.user.username,
          auth.user.displayName,
          branchId,
          snapshot.productId,
          snapshot.sku,
          snapshot.parentSku,
          snapshot.name,
          snapshot.color,
          snapshot.imageUrl,
          reportType,
          countedAt,
          nowIso,
          scope,
          note,
          payloadJson,
          snapshotJson,
          nowIso,
          nowIso
        ),
      auth.db
        .prepare(
          `INSERT INTO stock_report_revisions (
             id, report_id, revision, report_type, counted_at, scope, note,
             payload_json, snapshot_json, submitted_by_id, submitted_by_username, submitted_at
           ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          crypto.randomUUID(),
          reportId,
          reportType,
          countedAt,
          scope,
          note,
          payloadJson,
          snapshotJson,
          auth.user.id,
          auth.user.username,
          nowIso
        ),
      auth.db
        .prepare(
          `INSERT INTO stock_report_idempotency (
             user_id, action_scope, idempotency_key, request_hash, report_id, response_status, response_body, created_at
           ) VALUES (?, 'create', ?, ?, ?, 201, ?, ?)`
        )
        .bind(auth.user.id, idempotencyKey, requestHash, reportId, responseBodyStr, nowIso)
    ]);
  } catch (dbErr) {
    // Handle concurrent duplicate idempotency key race cleanly
    const raceIdem = await auth.db
      .prepare(
        `SELECT request_hash, response_status, response_body
         FROM stock_report_idempotency
         WHERE user_id = ? AND action_scope = 'create' AND idempotency_key = ?
         LIMIT 1`
      )
      .bind(auth.user.id, idempotencyKey)
      .first();

    if (raceIdem) {
      if (raceIdem.request_hash !== requestHash) {
        return jsonResponse({
          success: false,
          code: 'IDEMPOTENCY_CONFLICT',
          message: 'Mã gửi trùng đã được dùng cho một nội dung báo cáo khác.'
        }, 409);
      }
      return new Response(raceIdem.response_body, {
        status: Number(raceIdem.response_status) || 201,
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      });
    }
    throw dbErr;
  }

  await writeStockReportAuditLog(auth.db, {
    reportId,
    reportCode,
    actorId: auth.user.id,
    actorUsername: auth.user.username,
    actorRole: auth.user.role,
    action: 'create_report',
    previousStatus: null,
    newStatus: 'pending',
    revision: 1,
    details: { reportType, productSku: snapshot.sku, branchId }
  });

  return new Response(responseBodyStr, {
    status: 201,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}
