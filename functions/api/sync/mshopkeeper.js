import { persistProducts, projectInventory } from '../../_inventory.js';
import { jsonResponse, getProductsData, setCachedProducts } from '../../_utils.js';
import pagination from '../../../shared/misa-pagination.cjs';
import catalog from '../../../shared/misa-catalog.cjs';
const { fetchMisaData, fetchMisaPages } = pagination;
const { buildMisaCards } = catalog;
const ZERO = '00000000-0000-0000-0000-000000000000';
const BASE = 'https://cobedenim.mshopkeeper.vn/backendg2/api/';

function misaUrl(endpoint, params) {
  const url = new URL(endpoint, BASE);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url;
}

export async function onRequestPost(context) {
  if (!context.env.STAFF_DB || !context.env.INVENTORY_KV) {
    return jsonResponse({ success: false, message: 'Thiếu D1 hoặc KV.' }, 503);
  }
  try {
    const body = await context.request.json().catch(() => ({}));
    if (body.syncVersion !== 2) return jsonResponse({ success: false,
      message: 'Vui lòng tải lại trang (Ctrl + F5) để dùng đồng bộ đầy đủ mã và size mới.' }, 426);
    const stockReadStartedAt = new Date().toISOString();
    const token = String(body.token || '').replace(/[\r\n]+/g, '').replace(/^["']|["']$/g, '').replace(/^Bearer\s+/i, '').trim();
    if (!token) return jsonResponse({ success: false, message: 'Vui lòng cung cấp Access Token MShopKeeper.' }, 400);
    const cursor = body.cursor ?? 0;
    if (!Number.isSafeInteger(cursor) || cursor < 0) return jsonResponse({ success: false, message: 'Vị trí đồng bộ không hợp lệ.' }, 400);
    const branchId = body.branchId || '68d5c6a7-2ad8-44c8-b36c-58e095dd6ceb';
    const headers = { accept: 'application/json', authorization: `Bearer ${token}`, companycode: 'cobedenim',
      'x-misa-branchid': branchId, 'x-misa-language': 'vi-VN' };
    const masters = await fetchMisaPages(misaUrl('InventoryItem', {
      inventoryItemCategoryID: ZERO, branchID: branchId, isOutStock: 0, _dc: Date.now()
    }), { headers });
    if (!masters.length) throw new Error('MISA trả danh mục trống. Giữ nguyên dữ liệu kho hiện tại.');
    masters.sort((a, b) => String(a.InventoryItemID).localeCompare(String(b.InventoryItemID)));
    const identity = JSON.stringify(masters.map(m => [m.InventoryItemID, m.SKUCode]));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
    const catalogVersion = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    if (cursor > masters.length || (cursor > 0 && body.catalogVersion !== catalogVersion)) {
      return jsonResponse({ success: false, message: 'Danh mục MISA đã thay đổi. Vui lòng đồng bộ lại từ đầu.' }, 409);
    }
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    const stockParams = { _dc: Date.now(), fromDate: `${today}T00:00:00`, toDate: `${today}T23:59:59`,
      branchID: branchId, stockID: ZERO, showOrderedQuantity: false, UnitID: ZERO };
    const rawStock = await fetchMisaPages(misaUrl('instocks', { ...stockParams, inventoryItemCategoryID: ZERO,
      inventoryItem: '', instockType: 0, instockStatusID: 0, trancationStatusID: 0, quantityStatusID: 0, BrandID: ZERO
    }), { headers });
    if (!rawStock.length) throw new Error('MISA trả bảng tồn kho trống. Giữ nguyên số lượng hiện tại.');
    const stocks = new Map(rawStock.filter(s => s.SKUCode).map(s => [String(s.SKUCode).trim().toUpperCase(), Number(s.InstockQuantity) || 0]));
    const current = await getProductsData(context);
    // Keep each request small. The UI advances the cursor only after this batch
    // is published; old clients cannot mistake a partial batch for completion.
    const batch = masters.slice(cursor, cursor + 8);
    const results = await Promise.all(batch.map(async master => {
      const [children, detail] = await Promise.all([
        fetchMisaData(misaUrl('InventoryItem/ByParentID', { parentId: master.InventoryItemID }), { headers }),
        fetchMisaData(misaUrl('instocks/detail', { ...stockParams, inventoryItemID: master.InventoryItemID,
          lotID: '', expiryDate: '', isShowAllDetail: true }), { headers })
      ]);
      const exactStocks = new Map(stocks);
      for (const row of detail.Data) if (row.SKUCode) exactStocks.set(String(row.SKUCode).trim().toUpperCase(), Number(row.InstockQuantity) || 0);
      return buildMisaCards(master, children.Data, exactStocks, current, stockReadStartedAt);
    }));
    const updated = results.flat();
    await persistProducts(context, updated, current);
    const published = await projectInventory(context, current);
    setCachedProducts(published);
    const nextCursor = cursor + batch.length;
    const hasMore = nextCursor < masters.length;
    return jsonResponse({ success: true, hasMore, nextCursor, catalogVersion,
      processed: nextCursor, totalMasters: masters.length, totalProducts: published.length,
      message: hasMore ? `Đang đồng bộ ${nextCursor}/${masters.length} mẫu gốc...`
        : `Đồng bộ đầy đủ danh mục, size/màu và tồn kho MISA: ${published.length} mẫu hàng.`,
      lastSyncTime: new Date().toISOString() });
  } catch (error) {
    return jsonResponse({ success: false, expired: error.status === 401,
      message: `Chưa hoàn tất đồng bộ MISA: ${error.message} Các đợt đã lưu được giữ lại; hãy thử đồng bộ lại.`
    }, error.status === 401 ? 401 : 502);
  }
}
