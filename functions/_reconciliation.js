/**
 * Pure Reconciliation Evaluator (Edge & Node compatible)
 * Rules:
 * - Preserves negative MISA quantities (never coerces negative to 0).
 * - Distinguishes missing/null SKU in MISA response from explicit 0.
 * - Never extrapolates quantities for available_sizes or per-variant splits for total_quantity.
 */

export function evaluateReconciliation(reportRow, misaReadResult) {
  const payload = typeof reportRow.payload_json === 'string'
    ? JSON.parse(reportRow.payload_json)
    : reportRow.payload;
  const snapshot = typeof reportRow.snapshot_json === 'string'
    ? JSON.parse(reportRow.snapshot_json)
    : reportRow.snapshot;

  const reportType = reportRow.report_type || reportRow.reportType;
  const reportBranch = String(reportRow.branch_id || reportRow.branchId || '').trim();

  const scopeMap = {
    size_quantities: 'per_variant_quantity',
    available_sizes: 'reported_size_presence',
    total_quantity: 'color_total_quantity'
  };
  const conclusionScope = scopeMap[reportType] || 'per_variant_quantity';

  if (!misaReadResult || !misaReadResult.ok) {
    return {
      outcome: 'insufficient_data',
      conclusionScope,
      summaryMessage: 'Chưa đủ dữ liệu đối chiếu do không đọc được dữ liệu hợp lệ từ MISA.',
      details: {
        reason: (misaReadResult && misaReadResult.errorCode) || 'misa_read_failed',
        missingSkus: [],
        rows: []
      }
    };
  }

  if (misaReadResult.branchId && reportBranch && String(misaReadResult.branchId).trim() !== reportBranch) {
    return {
      outcome: 'insufficient_data',
      conclusionScope,
      summaryMessage: 'Chưa đủ dữ liệu đối chiếu do sai lệch chi nhánh giữa báo cáo và dữ liệu MISA.',
      details: {
        reason: 'branch_mismatch',
        expectedBranchId: reportBranch,
        actualBranchId: misaReadResult.branchId,
        rows: []
      }
    };
  }

  const skuQuantities = misaReadResult.skuQuantities || {};
  const duplicateSkus = Array.isArray(misaReadResult.duplicateSkus) ? misaReadResult.duplicateSkus : [];

  function getMisaQty(skuVariant) {
    const key = String(skuVariant || '').trim().toUpperCase();
    if (!key || !Object.prototype.hasOwnProperty.call(skuQuantities, key)) {
      return null;
    }
    const raw = skuQuantities[key];
    if (raw === null || raw === undefined || typeof raw !== 'number' || !Number.isFinite(raw)) {
      return null;
    }
    return raw; // Preserves negative numbers!
  }

  if (reportType === 'size_quantities') {
    const items = Array.isArray(payload.items) ? payload.items : [];
    if (items.length === 0) {
      return {
        outcome: 'insufficient_data',
        conclusionScope,
        summaryMessage: 'Chưa đủ dữ liệu đối chiếu (báo cáo không có dòng biến thể).',
        details: { reason: 'empty_report_items', rows: [] }
      };
    }

    let hasMissing = false;
    let hasMismatch = false;
    const rows = items.map(item => {
      const key = String(item.skuVariant || '').trim().toUpperCase();
      if (duplicateSkus.includes(key)) {
        hasMissing = true;
        return {
          skuVariant: item.skuVariant,
          size: item.size,
          reportedQty: item.countedQty,
          misaQty: null,
          diff: null,
          status: 'duplicate_sku_in_misa'
        };
      }
      const misaQty = duplicateSkus.includes(key) ? null : getMisaQty(key);
      if (misaQty === null) {
        hasMissing = true;
        return {
          skuVariant: item.skuVariant,
          size: item.size,
          reportedQty: item.countedQty,
          misaQty: null,
          diff: null,
          status: 'missing_in_misa'
        };
      }
      const diff = misaQty - Number(item.countedQty);
      if (diff !== 0) hasMismatch = true;
      return {
        skuVariant: item.skuVariant,
        size: item.size,
        reportedQty: Number(item.countedQty),
        misaQty,
        diff,
        status: diff === 0 ? 'matched' : 'mismatched'
      };
    });

    if (hasMissing) {
      return {
        outcome: 'insufficient_data',
        conclusionScope,
        summaryMessage: 'Chưa đủ dữ liệu đối chiếu (một số SKU biến thể không có hoặc bị trùng trong dữ liệu MISA).',
        details: { rows, missingSkus: rows.filter(r => r.misaQty === null).map(r => r.skuVariant) }
      };
    }

    return {
      outcome: hasMismatch ? 'mismatched' : 'matched',
      conclusionScope,
      summaryMessage: hasMismatch
        ? 'Còn chênh lệch giữa tồn MISA mới đọc và số lượng theo size đã báo.'
        : 'Khớp số lượng từng biến thể đã báo tại thời điểm đọc MISA.',
      details: { rows, missingSkus: [] }
    };
  }

  if (reportType === 'available_sizes') {
    const reported = Array.isArray(payload.availableVariants) ? payload.availableVariants : [];
    if (reported.length === 0) {
      return {
        outcome: 'insufficient_data',
        conclusionScope,
        summaryMessage: 'Chưa đủ dữ liệu đối chiếu (không có size được báo).',
        details: { rows: [] }
      };
    }

    let hasMissing = false;
    let hasNotPresent = false;
    const rows = reported.map(v => {
      const key = String(v.skuVariant || '').trim().toUpperCase();
      const misaQty = duplicateSkus.includes(key) ? null : getMisaQty(key);
      if (misaQty === null) {
        hasMissing = true;
        return {
          skuVariant: v.skuVariant,
          size: v.size,
          reportedAvailable: true,
          misaQty: null,
          misaAvailable: null,
          status: 'missing_in_misa'
        };
      }
      const misaAvailable = misaQty > 0;
      if (!misaAvailable) hasNotPresent = true;
      return {
        skuVariant: v.skuVariant,
        size: v.size,
        reportedAvailable: true,
        misaQty,
        misaAvailable,
        status: misaAvailable ? 'present' : 'not_available'
      };
    });

    if (hasMissing) {
      return {
        outcome: 'insufficient_data',
        conclusionScope,
        summaryMessage: 'Chưa đủ dữ liệu đối chiếu (thiếu SKU trong dữ liệu MISA đọc được).',
        details: { rows, missingSkus: rows.filter(r => r.misaQty === null).map(r => r.skuVariant) }
      };
    }

    return {
      outcome: hasNotPresent ? 'mismatched' : 'matched',
      conclusionScope,
      summaryMessage: hasNotPresent
        ? 'Tình trạng size còn lệch (chưa xác minh số lượng chính xác).'
        : 'Khớp tình trạng size đã báo (chưa xác minh số lượng chính xác).',
      details: { rows, missingSkus: [] }
    };
  }

  if (reportType === 'total_quantity') {
    const variants = Array.isArray(snapshot.variants) ? snapshot.variants : [];
    if (variants.length === 0) {
      return {
        outcome: 'insufficient_data',
        conclusionScope,
        summaryMessage: 'Chưa đủ dữ liệu đối chiếu (không có danh sách biến thể thuộc sản phẩm/màu).',
        details: { rows: [] }
      };
    }

    if (Array.isArray(misaReadResult.currentVariantSkus)) {
      const normalize = list => [...new Set(list.map(v => String(v).trim().toUpperCase()))].sort().join('|');
      if (normalize(misaReadResult.currentVariantSkus) !== normalize(variants.map(v => v.skuVariant))) {
        return {outcome:'insufficient_data',conclusionScope,
          summaryMessage:'Danh sách biến thể đã thay đổi; cần kiểm đếm lại trước khi đối chiếu tổng.',
          details:{reason:'catalog_variants_changed',rows:[]}};
      }
    }
    let hasMissing = false;
    let misaColorTotal = 0;
    const seenSkus = new Set();
    const rows = [];

    for (const v of variants) {
      const key = String(v.skuVariant || '').trim().toUpperCase();
      if (!key || seenSkus.has(key) || duplicateSkus.includes(key)) {
        hasMissing = true;
        rows.push({ skuVariant: v.skuVariant, size: v.size, misaQty: null, status: 'duplicate_or_invalid_sku' });
        continue;
      }
      seenSkus.add(key);
      const misaQty = duplicateSkus.includes(key) ? null : getMisaQty(key);
      if (misaQty === null) {
        hasMissing = true;
        rows.push({ skuVariant: v.skuVariant, size: v.size, misaQty: null, status: 'missing_in_misa' });
        continue;
      }
      misaColorTotal += misaQty;
      rows.push({ skuVariant: v.skuVariant, size: v.size, misaQty, status: 'included' });
    }

    if (hasMissing) {
      return {
        outcome: 'insufficient_data',
        conclusionScope,
        summaryMessage: 'Chưa đủ dữ liệu đối chiếu tổng màu (thiếu hoặc trùng SKU biến thể từ MISA).',
        details: { rows, reportedTotalQty: Number(payload.totalQty), misaColorTotal: null }
      };
    }

    const reportedTotalQty = Number(payload.totalQty);
    const diff = misaColorTotal - reportedTotalQty;

    return {
      outcome: diff === 0 ? 'matched' : 'mismatched',
      conclusionScope,
      summaryMessage: diff === 0
        ? 'Khớp tổng số lượng của sản phẩm/màu (chưa xác minh phân bổ từng size).'
        : 'Tổng số lượng của sản phẩm/màu còn chênh lệch (chưa xác minh phân bổ từng size).',
      details: {
        rows,
        reportedTotalQty,
        misaColorTotal,
        diff
      }
    };
  }

  return {
    outcome: 'insufficient_data',
    conclusionScope,
    summaryMessage: 'Chưa đủ dữ liệu đối chiếu.',
    details: { rows: [] }
  };
}
