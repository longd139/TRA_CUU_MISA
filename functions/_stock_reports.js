import { sha256Hex } from './_staff_auth.js';

export const REPORT_TYPES = new Set(['available_sizes', 'size_quantities', 'total_quantity']);
export const REPORT_STATUSES = new Set(['pending', 'needs_recheck', 'rejected', 'awaiting_misa_check']);
export const REVIEW_ACTIONS = new Set(['needs_recheck', 'rejected', 'awaiting_misa_check']);
export const MAX_QTY = 100000;
export const MAX_VARIANTS_PER_REPORT = 100;
export const MAX_NOTE_LEN = 500;
export const MAX_SCOPE_LEN = 80;
export const MAX_REASON_LEN = 500;

export function getBranchId(context) {
  return String((context && context.env && context.env.MSHOPKEEPER_BRANCH_ID) || '68d5c6a7-2ad8-44c8-b36c-58e095dd6ceb').trim();
}

export function containsHtmlOrScript(value) {
  const s = String(value || '');
  return /<[^>]*>/.test(s) || /javascript\s*:/i.test(s) || /on\w+\s*=/i.test(s);
}

export function sanitizePlainText(value, maxLen) {
  if (value === null || value === undefined) return { ok: true, value: null };
  const s = String(value).trim();
  if (!s) return { ok: true, value: null };
  if (s.length > maxLen) {
    return { ok: false, message: `Nội dung vượt quá giới hạn ${maxLen} ký tự.` };
  }
  if (containsHtmlOrScript(s)) {
    return { ok: false, message: 'Không được phép nhập mã HTML hoặc script vào nội dung.' };
  }
  return { ok: true, value: s };
}

export function parseStrictNonNegativeInt(val) {
  if (typeof val !== 'number' || !Number.isFinite(val) || !Number.isInteger(val)) {
    return null;
  }
  if (val < 0 || val > MAX_QTY) {
    return null;
  }
  return val;
}

export function validateCountedAt(raw) {
  if (!raw) {
    return { ok: true, value: new Date().toISOString() };
  }
  const d = new Date(String(raw));
  const ms = d.getTime();
  if (!Number.isFinite(ms)) {
    return { ok: false, message: 'Thời điểm kiểm đếm không hợp lệ.' };
  }
  const now = Date.now();
  if (ms > now + 5 * 60 * 1000) {
    return { ok: false, message: 'Thời điểm kiểm đếm không được ở tương lai.' };
  }
  if (ms < now - 90 * 24 * 3600 * 1000) {
    return { ok: false, message: 'Thời điểm kiểm đếm quá xa trong quá khứ (tối đa 90 ngày).' };
  }
  return { ok: true, value: d.toISOString() };
}

export function resolveCatalogProduct(products, { productId, productSku }) {
  const idStr = String(productId || '').trim();
  const skuStr = String(productSku || '').trim().toUpperCase();
  if (!idStr && !skuStr) {
    return { ok: false, status: 400, message: 'Thiếu định danh sản phẩm (productId hoặc productSku).' };
  }

  let byId = null;
  let bySku = null;
  if (idStr) {
    const matches = products.filter(p => String(p.id || '') === idStr);
    if (!skuStr && matches.length > 1) {
      return { ok: false, status: 400, message: 'Mã nội bộ bị trùng. Vui lòng chọn sản phẩm theo SKU.' };
    }
    byId = matches[0] || null;
  }
  if (skuStr) {
    bySku = products.find(p => String(p.sku || '').trim().toUpperCase() === skuStr) || null;
  }

  if (idStr && skuStr && byId && bySku && String(bySku.id) !== idStr) {
    return { ok: false, status: 400, message: 'Định danh productId và productSku không khớp cùng một sản phẩm/màu.' };
  }

  const product = skuStr ? bySku : byId;
  if (!product) {
    return { ok: false, status: 404, message: 'Không tìm thấy sản phẩm/màu trong danh mục hiện tại.' };
  }

  return { ok: true, product };
}

export function validateAndBuildReportData(product, body, { branchId }) {
  // Backend enforces allowed branch ID; reject unauthorized branch override from client
  if (body.branchId && String(body.branchId).trim() !== branchId) {
    return { ok: false, status: 403, message: 'Không được phép gửi báo cáo cho chi nhánh khác.' };
  }

  const reportType = String(body.reportType || '').trim();
  if (!REPORT_TYPES.has(reportType)) {
    return { ok: false, status: 400, message: 'Kiểu báo tồn không hợp lệ.' };
  }

  const countedCheck = validateCountedAt(body.countedAt);
  if (!countedCheck.ok) {
    return { ok: false, status: 400, message: countedCheck.message };
  }

  const scopeCheck = sanitizePlainText(body.scope, MAX_SCOPE_LEN);
  if (!scopeCheck.ok) {
    return { ok: false, status: 400, message: scopeCheck.message };
  }

  const noteCheck = sanitizePlainText(body.note, MAX_NOTE_LEN);
  if (!noteCheck.ok) {
    return { ok: false, status: 400, message: noteCheck.message };
  }

  const productColorNorm = String(product.color || 'Tiêu chuẩn').trim().toLowerCase();
  const catalogVariants = Array.isArray(product.variants) ? product.variants : [];
  if (catalogVariants.length === 0) {
    return { ok: false, status: 400, message: 'Sản phẩm chưa có cấu trúc biến thể để lập báo cáo.' };
  }

  const variantBySku = new Map();
  for (const v of catalogVariants) {
    const vSku = String(v.skuVariant || '').trim().toUpperCase();
    if (!vSku) continue;
    variantBySku.set(vSku, v);
  }

  let payload = null;

  if (reportType === 'available_sizes') {
    const rawList = Array.isArray(body.availableVariantSkus) ? body.availableVariantSkus : null;
    if (!rawList || rawList.length === 0) {
      return { ok: false, status: 400, message: 'Vui lòng chọn ít nhất một size thực tế còn hàng.' };
    }
    if (rawList.length > MAX_VARIANTS_PER_REPORT) {
      return { ok: false, status: 400, message: `Số lượng biến thể vượt quá giới hạn (${MAX_VARIANTS_PER_REPORT}).` };
    }

    const seen = new Set();
    const availableVariants = [];
    for (const rawSku of rawList) {
      const vSku = String(rawSku || '').trim().toUpperCase();
      if (!vSku || seen.has(vSku)) {
        return { ok: false, status: 400, message: 'Danh sách biến thể chứa mã trùng hoặc rỗng.' };
      }
      const matched = variantBySku.get(vSku);
      if (!matched) {
        return { ok: false, status: 400, message: `Biến thể "${vSku}" không thuộc sản phẩm/màu này.` };
      }
      const vColorNorm = String(matched.color || product.color || 'Tiêu chuẩn').trim().toLowerCase();
      if (vColorNorm !== productColorNorm) {
        return { ok: false, status: 400, message: `Biến thể "${vSku}" sai màu so với sản phẩm đang chọn.` };
      }
      seen.add(vSku);
      availableVariants.push({
        skuVariant: matched.skuVariant,
        size: String(matched.size || '').trim(),
        color: String(matched.color || product.color || 'Tiêu chuẩn').trim()
      });
    }
    payload = { availableVariants };
  } else if (reportType === 'size_quantities') {
    const rawItems = Array.isArray(body.items) ? body.items : null;
    if (!rawItems || rawItems.length === 0) {
      return { ok: false, status: 400, message: 'Vui lòng nhập số lượng cho ít nhất một biến thể.' };
    }
    if (rawItems.length > MAX_VARIANTS_PER_REPORT) {
      return { ok: false, status: 400, message: `Số lượng biến thể vượt quá giới hạn (${MAX_VARIANTS_PER_REPORT}).` };
    }

    const seen = new Set();
    const items = [];
    for (const row of rawItems) {
      const vSku = String((row && row.skuVariant) || '').trim().toUpperCase();
      if (!vSku || seen.has(vSku)) {
        return { ok: false, status: 400, message: 'Danh sách biến thể chứa mã trùng hoặc rỗng.' };
      }
      const matched = variantBySku.get(vSku);
      if (!matched) {
        return { ok: false, status: 400, message: `Biến thể "${vSku}" không thuộc sản phẩm/màu này.` };
      }
      const vColorNorm = String(matched.color || product.color || 'Tiêu chuẩn').trim().toLowerCase();
      if (vColorNorm !== productColorNorm) {
        return { ok: false, status: 400, message: `Biến thể "${vSku}" sai màu so với sản phẩm đang chọn.` };
      }
      const qty = parseStrictNonNegativeInt(row.countedQty);
      if (qty === null) {
        return { ok: false, status: 400, message: `Số lượng biến thể "${vSku}" phải là số nguyên từ 0 đến ${MAX_QTY}.` };
      }
      seen.add(vSku);
      items.push({
        skuVariant: matched.skuVariant,
        size: String(matched.size || '').trim(),
        color: String(matched.color || product.color || 'Tiêu chuẩn').trim(),
        countedQty: qty
      });
    }
    payload = { items };
  } else if (reportType === 'total_quantity') {
    const totalQty = parseStrictNonNegativeInt(body.totalQty);
    if (totalQty === null) {
      return { ok: false, status: 400, message: `Tổng số lượng phải là số nguyên từ 0 đến ${MAX_QTY}.` };
    }
    payload = { totalQty };
  }

  const totalSystemStock = catalogVariants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
  const snapshot = {
    productId: String(product.id || product.sku),
    sku: String(product.sku),
    parentSku: String(product.parentSku || product.sku),
    name: String(product.name || product.sku),
    color: String(product.color || 'Tiêu chuẩn'),
    imageUrl: product.imageUrl || '/images/placeholder.svg',
    totalSystemStock,
    systemUpdatedAt: product.updatedAt || null,
    variants: catalogVariants.map(v => ({
      skuVariant: String(v.skuVariant || ''),
      size: String(v.size || ''),
      color: String(v.color || product.color || 'Tiêu chuẩn'),
      systemStock: Number(v.stock) || 0
    }))
  };

  return {
    ok: true,
    data: {
      branchId,
      reportType,
      countedAt: countedCheck.value,
      scope: scopeCheck.value,
      note: noteCheck.value,
      payload,
      snapshot
    }
  };
}

export async function computeRequestHash({ reportType, productId, productSku, countedAt, scope, note, payload }) {
  return sha256Hex(JSON.stringify({
    reportType,
    productId: String(productId || ''),
    productSku: String(productSku || '').toUpperCase(),
    countedAt,
    scope: scope || null,
    note: note || null,
    payload
  }));
}

export function generateReportCode() {
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
  return `BC-${yy}${mm}${dd}-${rand}`;
}

export function computeLiveComparison(reportRow, latestProduct) {
  const snapshot = JSON.parse(reportRow.snapshot_json);
  const payload = JSON.parse(reportRow.payload_json);

  if (!latestProduct) {
    return {
      comparisonStatus: 'insufficient_data',
      comparisonNote: 'Chưa đủ dữ liệu đối chiếu (sản phẩm không còn trong danh mục hiện tại).',
      latestSystemStock: null,
      latestSystemUpdatedAt: null,
      stockChangedSinceSubmit: null,
      variantDiffs: [],
      totalDiff: null
    };
  }

  const latestVariants = Array.isArray(latestProduct.variants) ? latestProduct.variants : [];
  const latestTotalStock = latestVariants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
  const latestUpdatedAt = latestProduct.updatedAt || null;

  const updatedAfterSubmit = Boolean(
    latestUpdatedAt &&
    reportRow.submitted_at &&
    new Date(latestUpdatedAt).getTime() > new Date(reportRow.submitted_at).getTime()
  );
  const qtyDiffFromSnapshot = latestTotalStock !== Number(snapshot.totalSystemStock);
  const stockChangedSinceSubmit = updatedAfterSubmit || qtyDiffFromSnapshot;

  if (reportRow.report_type === 'available_sizes') {
    return {
      comparisonStatus: 'not_applicable',
      comparisonNote: 'Báo cáo chỉ nêu size còn hàng (tham khảo), không tính chênh lệch số lượng.',
      latestSystemStock: latestTotalStock,
      latestSystemUpdatedAt: latestUpdatedAt,
      stockChangedSinceSubmit,
      variantDiffs: [],
      totalDiff: null
    };
  }

  if (reportRow.report_type === 'total_quantity') {
    // Compare ONLY against this exact product/color totalStock, never parent SKU
    const sameSku = String(latestProduct.sku || '').trim().toUpperCase() === String(reportRow.product_sku || '').trim().toUpperCase();
    if (!sameSku) {
      return {
        comparisonStatus: 'insufficient_data',
        comparisonNote: 'Chưa đủ dữ liệu đối chiếu (cấu trúc mã màu thay đổi).',
        latestSystemStock: null,
        latestSystemUpdatedAt: latestUpdatedAt,
        stockChangedSinceSubmit: true,
        variantDiffs: [],
        totalDiff: null
      };
    }

    const totalDiff = Number(payload.totalQty) - latestTotalStock;
    return {
      comparisonStatus: 'total_compared',
      comparisonNote: 'Đối chiếu tổng theo đúng sản phẩm/màu (chưa phân bổ xuống từng size).',
      latestSystemStock: latestTotalStock,
      latestSystemUpdatedAt: latestUpdatedAt,
      stockChangedSinceSubmit,
      variantDiffs: [],
      totalDiff
    };
  }

  // size_quantities: compare each reported variant by exact skuVariant
  const latestByVariant = new Map();
  for (const v of latestVariants) {
    if (v.skuVariant) {
      latestByVariant.set(String(v.skuVariant).trim().toUpperCase(), v);
    }
  }

  let hasMissingVariant = false;
  const variantDiffs = (payload.items || []).map(item => {
    const key = String(item.skuVariant || '').trim().toUpperCase();
    const latestVar = latestByVariant.get(key);
    if (!latestVar) {
      hasMissingVariant = true;
      return {
        skuVariant: item.skuVariant,
        size: item.size,
        countedQty: item.countedQty,
        latestSystemStock: null,
        diff: null,
        status: 'insufficient_data'
      };
    }
    const sysQty = Number(latestVar.stock) || 0;
    return {
      skuVariant: item.skuVariant,
      size: item.size,
      countedQty: item.countedQty,
      latestSystemStock: sysQty,
      diff: Number(item.countedQty) - sysQty,
      status: 'compared'
    };
  });

  return {
    comparisonStatus: hasMissingVariant ? 'partial_insufficient_data' : 'variants_compared',
    comparisonNote: hasMissingVariant
      ? 'Một số biến thể đã thay đổi trong danh mục, chỉ đối chiếu được các biến thể còn khớp.'
      : 'Đối chiếu chính xác theo từng biến thể được báo.',
    latestSystemStock: latestTotalStock,
    latestSystemUpdatedAt: latestUpdatedAt,
    stockChangedSinceSubmit,
    variantDiffs,
    totalDiff: null
  };
}

export function formatReportSummary(row) {
  return {
    id: row.id,
    reportCode: row.report_code,
    reporterId: row.reporter_id,
    reporterUsername: row.reporter_username,
    reporterDisplayName: row.reporter_display_name,
    branchId: row.branch_id,
    productId: row.product_id,
    productSku: row.product_sku,
    parentSku: row.parent_sku,
    productName: row.product_name,
    productColor: row.product_color,
    productImageUrl: row.product_image_url,
    reportType: row.report_type,
    status: row.status,
    currentRevision: Number(row.current_revision),
    countedAt: row.counted_at,
    submittedAt: row.submitted_at,
    scope: row.scope || null,
    note: row.note || null,
    payload: JSON.parse(row.payload_json),
    snapshot: JSON.parse(row.snapshot_json),
    lastReviewerUsername: row.last_reviewer_username || null,
    lastReviewAction: row.last_review_action || null,
    lastReviewReason: row.last_review_reason || null,
    lastReviewedAt: row.last_reviewed_at || null,
    reconciliationStatus: row.reconciliation_status || 'none',
    reconciliationOutcome: row.reconciliation_outcome || null,
    reconciliationScope: row.reconciliation_scope || null,
    lastReconciledAt: row.last_reconciled_at || null,
    latestJobId: row.latest_job_id || null,
    staffNotifiedUnread: Boolean(row.staff_notified_unread),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export async function writeStockReportAuditLog(db, {
  reportId,
  reportCode,
  actorId,
  actorUsername,
  actorRole,
  action,
  previousStatus = null,
  newStatus = null,
  revision = null,
  details = null
}) {
  try {
    await db
      .prepare(
        `INSERT INTO stock_report_audit_logs
         (id, report_id, report_code, actor_id, actor_username, actor_role, action, previous_status, new_status, revision, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        reportId,
        reportCode,
        actorId,
        actorUsername,
        actorRole,
        action,
        previousStatus,
        newStatus,
        revision,
        details ? JSON.stringify(details) : null,
        new Date().toISOString()
      )
      .run();
  } catch (e) {
    console.warn('[STOCK-AUDIT] Failed to write audit log:', e.message);
  }
}
