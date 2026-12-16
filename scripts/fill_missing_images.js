const cloudinary = require('cloudinary').v2;
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { selectProductByIdentity } = require('../shared/product-identity.cjs');

const DATA_DIR = path.join(__dirname, '..', 'data');
const PRODUCTS_FILE = path.join(DATA_DIR, 'products.json');
const PUBLIC_PRODUCTS_FILE = path.join(__dirname, '..', 'public', 'data', 'products.json');
const CLOUDINARY_CONFIG_FILE = path.join(DATA_DIR, 'cloudinary-config.json');
const CONFIG_FILE = path.join(DATA_DIR, 'sync-config.json');
const VARIANTS_CACHE_FILE = path.join(DATA_DIR, 'variants_cache.json');
const PLACEHOLDER_HASHES_FILE = path.join(DATA_DIR, 'placeholder-hashes.json');

const ZERO_GUID = '00000000-0000-0000-0000-000000000000';

// Verified SHA-256 fingerprints of MISA default placeholder images (loaded dynamically + optional file)
const KNOWN_MISA_PLACEHOLDER_HASHES = new Set();
let placeholderFingerprintsLoaded = false;

// Serialize product file merges so long-running image jobs never clobber concurrent inventory syncs
let productWriteLock = Promise.resolve();
// Track in-flight single-product refreshes to prevent duplicate clicks/requests
const activeSingleRefreshes = new Map();

let globalFillState = {
  running: false,
  reason: 'idle',
  total: 0,
  processed: 0,
  alreadyReady: 0,
  filled: 0,
  updated: 0,
  missingOnMisa: 0,
  errors: 0,
  skipped: 0,
  percent: 0,
  currentSku: '',
  elapsedSec: 0,
  message: 'Sẵn sàng',
  startedAt: null,
  finishedAt: null
};

function getFillProgress() {
  return { ...globalFillState };
}

function isValidPictureId(pictureId) {
  if (!pictureId) return false;
  const s = String(pictureId).trim();
  return Boolean(s) && s !== ZERO_GUID && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'undefined';
}

function isPlaceholderUrl(imageUrl) {
  const s = String(imageUrl || '').trim().toLowerCase();
  if (!s) return true;
  return (
    s.startsWith('/images/placeholder') ||
    s.includes('placeholder.svg') ||
    s.startsWith('data:image/svg') ||
    s.includes('images.unsplash.com')
  );
}

function normalizeProductImageMetadata(product) {
  const hasPicId = isValidPictureId(product.pictureId);
  const placeholder = isPlaceholderUrl(product.imageUrl);
  const validStatuses = new Set(['ready', 'missing', 'placeholder', 'error', 'unverified']);

  let imageStatus = validStatuses.has(product.imageStatus) ? product.imageStatus : null;
  if (!imageStatus) {
    if (!hasPicId) {
      imageStatus = 'missing';
    } else if (placeholder) {
      imageStatus = 'placeholder';
    } else {
      imageStatus = 'unverified';
    }
  }

  return {
    ...product,
    imageStatus,
    imageUpdatedAt: product.imageUpdatedAt || null,
    sourcePictureId: product.sourcePictureId || (imageStatus === 'ready' && hasPicId ? product.pictureId : null),
    imageVersion: product.imageVersion || null
  };
}

function buildVersionedImageUrl(pictureId, version) {
  const base = `/api/images/${pictureId}.jpg`;
  return version ? `${base}?v=${encodeURIComponent(String(version))}` : base;
}

function detectImageFormat(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  // GIF: GIF8
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) {
    return 'gif';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'webp';
  }

  return null;
}

function getBufferSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function loadCustomPlaceholderHashes(hashesFile = PLACEHOLDER_HASHES_FILE) {
  try {
    if (fs.existsSync(hashesFile)) {
      const list = JSON.parse(fs.readFileSync(hashesFile, 'utf-8'));
      if (Array.isArray(list)) {
        list.forEach(h => {
          if (typeof h === 'string' && h.trim()) {
            KNOWN_MISA_PLACEHOLDER_HASHES.add(h.trim().toLowerCase());
          }
        });
      }
    }
  } catch (e) {}
}

async function ensureMisaPlaceholderFingerprints(fetchFn = fetch, targetHashes = KNOWN_MISA_PLACEHOLDER_HASHES) {
  loadCustomPlaceholderHashes();
  if (placeholderFingerprintsLoaded && targetHashes === KNOWN_MISA_PLACEHOLDER_HASHES) return;
  if (targetHashes === KNOWN_MISA_PLACEHOLDER_HASHES) {
    placeholderFingerprintsLoaded = true;
  }

  for (const ext of ['.png', '.jpg']) {
    const url = `https://cobedenim.mshopkeeper.vn/backendg2/api/Image?id=${ZERO_GUID}${ext}&type=1&mode=pad&CompanyCode=cobedenim`;
    try {
      const res = await fetchFn(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(3000)
      });
      if (res && res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (detectImageFormat(buf)) {
          targetHashes.add(getBufferSha256(buf));
        }
      }
    } catch (e) {}
  }
}

function validateImageBuffer(buffer, contentType = '', placeholderHashes = KNOWN_MISA_PLACEHOLDER_HASHES) {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength < 100) {
    return { valid: false, isPlaceholder: false, reason: 'empty_or_too_small' };
  }

  const ct = String(contentType || '').toLowerCase().trim();
  if (ct && !ct.startsWith('image/') && !ct.includes('application/octet-stream')) {
    return { valid: false, isPlaceholder: false, reason: 'non_image_content_type' };
  }

  const format = detectImageFormat(buffer);
  if (!format) {
    return { valid: false, isPlaceholder: false, reason: 'invalid_image_signature' };
  }

  const sha256 = getBufferSha256(buffer);
  if (placeholderHashes && placeholderHashes.has(sha256)) {
    return { valid: false, isPlaceholder: true, reason: 'misa_placeholder_fingerprint', format, sha256 };
  }

  return { valid: true, isPlaceholder: false, format, sha256, bytes: buffer.byteLength };
}

function initCloudinary(configPath = CLOUDINARY_CONFIG_FILE) {
  if (!fs.existsSync(configPath)) return null;
  try {
    const cfg = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    if (!cfg.cloudName || !cfg.apiKey || !cfg.apiSecret) return null;
    cloudinary.config({
      cloud_name: cfg.cloudName,
      api_key: cfg.apiKey,
      api_secret: cfg.apiSecret,
      secure: true
    });
    return cfg;
  } catch (e) {
    return null;
  }
}

function readSyncConfig(configPath = CONFIG_FILE) {
  try {
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    }
  } catch (e) {}
  return {};
}

// Fetch real image buffer with polite sequential check (.png first, then .jpg)
async function fetchRealImageBuffer(pictureId, options = {}) {
  if (!isValidPictureId(pictureId)) {
    return { ok: false, status: 'missing_picture_id', reason: 'missing_picture_id' };
  }

  const fetchFn = options.fetchFn || fetch;
  const placeholderHashes = options.placeholderHashes || KNOWN_MISA_PLACEHOLDER_HASHES;
  if (!options.skipFingerprintDiscovery) {
    await ensureMisaPlaceholderFingerprints(fetchFn, placeholderHashes);
  }

  const extensions = ['.png', '.jpg'];
  let sawPlaceholder = false;
  let lastErrorReason = 'fetch_failed';

  for (const ext of extensions) {
    const url = `https://cobedenim.mshopkeeper.vn/backendg2/api/Image?id=${pictureId}${ext}&type=1&mode=pad&CompanyCode=cobedenim`;
    try {
      const res = await fetchFn(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(options.timeoutMs || 6000)
      });

      if (!res) {
        lastErrorReason = 'empty_response';
        continue;
      }
      if (res.status === 401) {
        return { ok: false, status: 'error', expired: true, reason: 'token_expired' };
      }
      if (!res.ok) {
        lastErrorReason = `http_${res.status}`;
        continue;
      }

      const contentType = res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-type') : '';
      const buf = Buffer.from(await res.arrayBuffer());
      const check = validateImageBuffer(buf, contentType, placeholderHashes);

      if (check.valid) {
        return {
          ok: true,
          ext,
          buffer: buf,
          size: buf.byteLength,
          format: check.format,
          sha256: check.sha256
        };
      }

      if (check.isPlaceholder) {
        sawPlaceholder = true;
      } else {
        lastErrorReason = check.reason;
      }
    } catch (e) {
      lastErrorReason = e && e.name === 'TimeoutError' ? 'timeout' : 'network_error';
    }
  }

  if (sawPlaceholder) {
    return { ok: false, status: 'placeholder', reason: 'misa_placeholder' };
  }

  return { ok: false, status: 'error', reason: lastErrorReason };
}

// Upload buffer directly to Cloudinary overwriting any old/placeholder image
async function uploadToCloudinary(pictureId, buffer) {
  const cleanId = String(pictureId).replace(/[^a-zA-Z0-9_-]/g, '_');
  return new Promise((resolve) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: 'cobe-inventory',
        public_id: cleanId,
        overwrite: true,
        invalidate: true,
        resource_type: 'image',
        format: 'jpg'
      },
      (err, result) => {
        if (err) {
          resolve({ success: false, error: err.message });
        } else {
          resolve({
            success: true,
            url: result.secure_url,
            bytes: result.bytes,
            version: result.version ? String(result.version) : String(Date.now())
          });
        }
      }
    );
    uploadStream.end(buffer);
  });
}

function extractParentIdFromProductId(productId) {
  const m = String(productId || '').match(/^cobe-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:-|$)/i);
  return m ? m[1] : null;
}

function findMatchingColorPictureId(children, targetColor, fallbackMasterPicId) {
  const normTargetColor = String(targetColor || '').trim().toLowerCase();
  const list = Array.isArray(children) ? children : [];

  // 1. Exact color group match first
  if (normTargetColor && normTargetColor !== 'tiêu chuẩn') {
    const colorMatches = list.filter(c => String(c.Color || '').trim().toLowerCase() === normTargetColor);
    const withPic = colorMatches.find(c => isValidPictureId(c.PictureID));
    if (withPic) return withPic.PictureID;
    // Never replace a named color with its parent's generic photo.
    return null;
  }

  // 2. If single color / Tiêu chuẩn or no color-specific match found
  if (!normTargetColor || normTargetColor === 'tiêu chuẩn') {
    const withPic = list.find(c => isValidPictureId(c.PictureID));
    if (withPic) return withPic.PictureID;
  }

  // 3. Fallback to master PictureID only when master has a valid PictureID
  return isValidPictureId(fallbackMasterPicId) ? fallbackMasterPicId : null;
}

/**
 * Query MISA fresh for a product's latest PictureID (by parent item + exact color)
 */
async function lookupLatestMisaPictureForProduct(product, options = {}) {
  const fetchFn = options.fetchFn || fetch;
  const syncCfg = readSyncConfig(options.configFile || CONFIG_FILE);
  const token = options.token || syncCfg.cachedToken || process.env.MSHOPKEEPER_TOKEN;
  const branchId = options.branchId || syncCfg.branchId || '68d5c6a7-2ad8-44c8-b36c-58e095dd6ceb';

  if (!token) {
    return { success: false, reason: 'missing_token', message: 'Thiếu Access Token MShopKeeper để tra cứu ảnh mới.' };
  }

  const reqHeaders = {
    'accept': 'application/json',
    'authorization': `Bearer ${token}`,
    'companycode': 'cobedenim',
    'x-misa-branchid': branchId,
    'x-misa-language': 'vi-VN'
  };

  let parentId = extractParentIdFromProductId(product.id);
  let masterItem = options.masterItem || null;
  let children = [];

  async function fetchChildrenByParent(pid) {
    const list = [];
    let previousPage = null;
    for (let page = 1; page <= 100; page++) {
      const byParentUrl = `https://cobedenim.mshopkeeper.vn/backendg2/api/InventoryItem/ByParentID?parentId=${pid}&page=${page}&start=${(page - 1) * 100}&limit=100`;
      const childRes = await fetchFn(byParentUrl, { method: 'GET', headers: reqHeaders, signal: AbortSignal.timeout(8000) });
      if (childRes.status === 401) return { expired: true };
      if (!childRes.ok) throw new Error(`MISA HTTP ${childRes.status}`);
      const childData = await childRes.json();
      if (childData.Success === false || (childData.Code && Number(childData.Code) !== 200)) throw new Error('MISA không trả được danh sách biến thể.');
      const part = Array.isArray(childData.Data) ? childData.Data : [];
      const signature = JSON.stringify(part.map(item => item.InventoryItemID || item.SKUCode || [item.Color, item.Size, item.PictureID]));
      // Some MISA ByParentID responses are unpaged and ignore start/page.
      if (signature === previousPage) break;
      previousPage = signature;
      list.push(...part);
      if (part.length !== 100) break;
      if (page === 100) throw new Error('Danh sách biến thể vượt giới hạn tra cứu.');
    }
      const cachePath = options.variantsCacheFile || VARIANTS_CACHE_FILE;
      if (list.length > 0 && cachePath) {
        try {
          let cacheObj = {};
          if (fs.existsSync(cachePath)) {
            cacheObj = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
          }
          cacheObj[pid] = list;
          fs.writeFileSync(cachePath, JSON.stringify(cacheObj, null, 2), 'utf-8');
        } catch (e) {}
      }
      return { list };
  }

  // Fast path: if parentId is already known, query ByParentID directly first
  if (parentId) {
    try {
      const childOutcome = await fetchChildrenByParent(parentId);
      if (childOutcome.expired) {
        return { success: false, expired: true, reason: 'token_expired', message: 'Token MShopKeeper đã hết hạn.' };
      }
      children = childOutcome.list;
    } catch (e) {
      return { success: false, reason: 'network_error', message: `Lỗi truy vấn biến thể MShopKeeper: ${e.message}` };
    }
  }

  const colorMatchedPic = findMatchingColorPictureId(children, product.color, masterItem ? masterItem.PictureID : null);
  if (isValidPictureId(colorMatchedPic)) {
    return { success: true, pictureId: colorMatchedPic, parentId };
  }

  // Fallback: query InventoryItem catalog if parentId wasn't known or master PictureID is needed
  if (!masterItem) {
    try {
      const invUrl = `https://cobedenim.mshopkeeper.vn/backendg2/api/InventoryItem?_dc=${Date.now()}&inventoryItemCategoryID=00000000-0000-0000-0000-000000000000&branchID=${branchId}&isOutStock=0&page=1&start=0&limit=1000`;
      const invRes = await fetchFn(invUrl, { method: 'GET', headers: reqHeaders, signal: AbortSignal.timeout(10000) });
      if (invRes.status === 401) {
        return { success: false, expired: true, reason: 'token_expired', message: 'Token MShopKeeper đã hết hạn.' };
      }
      if (!invRes.ok) {
        return { success: false, reason: `http_${invRes.status}`, message: `MShopKeeper trả về HTTP ${invRes.status}.` };
      }
      const invData = await invRes.json();
      const masterItems = invData.Data || [];
      const targetParentSku = String(product.parentSku || product.sku || '').toUpperCase().trim();
      const targetSku = String(product.sku || '').toUpperCase().trim();
      const targetName = String(product.name || '').toLowerCase().trim();

      masterItem =
        (parentId && masterItems.find(m => m.InventoryItemID === parentId)) ||
        masterItems.find(m => String(m.SKUCode || '').toUpperCase().trim() === targetParentSku) ||
        masterItems.find(m => String(m.SKUCode || '').toUpperCase().trim() === targetSku) ||
        masterItems.find(m => String(m.InventoryItemName || '').toLowerCase().trim() === targetName) ||
        null;

      if (masterItem && !parentId) {
        parentId = masterItem.InventoryItemID;
        const childOutcome = await fetchChildrenByParent(parentId);
        if (childOutcome.expired) {
          return { success: false, expired: true, reason: 'token_expired', message: 'Token MShopKeeper đã hết hạn.' };
        }
        children = childOutcome.list;
      }
    } catch (e) {
      return { success: false, reason: 'network_error', message: `Lỗi kết nối MShopKeeper: ${e.message}` };
    }
  }

  const matchedPicId = findMatchingColorPictureId(
    children,
    product.color,
    masterItem ? masterItem.PictureID : null
  );

  if (!isValidPictureId(matchedPicId)) {
    return { success: false, reason: 'no_picture_on_misa', message: 'Sản phẩm/màu này chưa có ảnh trên MShopKeeper.' };
  }

  return { success: true, pictureId: matchedPicId, parentId };
}

function saveProductsPair(products, productsFile = PRODUCTS_FILE, publicProductsFile = PUBLIC_PRODUCTS_FILE) {
  const serialized = JSON.stringify(products, null, 2);
  fs.writeFileSync(productsFile, serialized, 'utf-8');
  if (publicProductsFile) {
    try {
      const dir = path.dirname(publicProductsFile);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(publicProductsFile, serialized, 'utf-8');
    } catch (e) {}
  }
}

/**
 * Safely merge only image-related fields into the latest products.json on disk.
 * Never overwrites stock, price, variants, or other inventory fields.
 */
async function mergeProductImageUpdates(updatesList, options = {}) {
  if (!Array.isArray(updatesList) || updatesList.length === 0) return [];

  const productsFile = options.productsFile || PRODUCTS_FILE;
  const publicProductsFile = options.publicProductsFile !== undefined ? options.publicProductsFile : PUBLIC_PRODUCTS_FILE;
  const onProductsUpdated = options.onProductsUpdated;

  const runMerge = async () => {
    if (!fs.existsSync(productsFile)) return [];
    const latestProducts = JSON.parse(fs.readFileSync(productsFile, 'utf-8'));

    const byId = new Map();
    const bySku = new Map();
    const idCounts = new Map();
    for (const p of latestProducts) if (p.id) idCounts.set(String(p.id), (idCounts.get(String(p.id)) || 0) + 1);
    for (const u of updatesList) {
      if (u.sku) bySku.set(String(u.sku).toUpperCase().trim(), u);
      else if (u.id && idCounts.get(String(u.id)) === 1) byId.set(String(u.id), u);
    }

    const changedProducts = [];
    const mergedProducts = latestProducts.map(prod => {
      const skuKey = String(prod.sku || '').toUpperCase().trim();
      const patch = (skuKey && bySku.get(skuKey)) || (prod.id && byId.get(String(prod.id)));
      if (!patch) return prod;

      const updated = {
        ...prod,
        pictureId: patch.pictureId !== undefined ? patch.pictureId : prod.pictureId,
        imageUrl: patch.imageUrl !== undefined ? patch.imageUrl : prod.imageUrl,
        imageStatus: patch.imageStatus !== undefined ? patch.imageStatus : prod.imageStatus,
        imageUpdatedAt: patch.imageUpdatedAt !== undefined ? patch.imageUpdatedAt : prod.imageUpdatedAt,
        sourcePictureId: patch.sourcePictureId !== undefined ? patch.sourcePictureId : prod.sourcePictureId,
        imageVersion: patch.imageVersion !== undefined ? patch.imageVersion : prod.imageVersion
      };

      const changed =
        updated.pictureId !== prod.pictureId ||
        updated.imageUrl !== prod.imageUrl ||
        updated.imageStatus !== prod.imageStatus ||
        updated.sourcePictureId !== prod.sourcePictureId ||
        updated.imageVersion !== prod.imageVersion;

      if (changed) {
        changedProducts.push(updated);
      }
      return updated;
    });

    if (changedProducts.length > 0) {
      saveProductsPair(mergedProducts, productsFile, publicProductsFile);
      if (typeof onProductsUpdated === 'function') {
        try {
          await onProductsUpdated(changedProducts);
        } catch (e) {}
      }
    }

    return changedProducts;
  };

  const next = productWriteLock.then(runMerge, runMerge);
  productWriteLock = next.catch(() => {});
  return next;
}

/**
 * Check if Cloudinary already has a valid image for unverified legacy records (one-time check)
 */
async function checkCloudinaryExistingImage(pictureId, cloudName, fetchFn = fetch) {
  if (!isValidPictureId(pictureId) || !cloudName) return false;
  const cleanId = String(pictureId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const checkUrl = `https://res.cloudinary.com/${cloudName}/image/upload/cobe-inventory/${cleanId}.jpg`;
  try {
    const headRes = await fetchFn(checkUrl, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
    if (!headRes || !headRes.ok) return false;
    const ct = headRes.headers && typeof headRes.headers.get === 'function' ? headRes.headers.get('content-type') : '';
    if (ct && !ct.toLowerCase().startsWith('image/')) return false;
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Execute smart background image fill for missing/placeholder/error/unverified products
 */
async function startFillMissingImages(options = {}) {
  if (globalFillState.running) {
    return { success: false, alreadyRunning: true, message: 'Tiến trình fill hình đang chạy!', state: getFillProgress() };
  }

  const cloudinaryConfigFile = options.cloudinaryConfigFile || CLOUDINARY_CONFIG_FILE;
  const cfg = options.cloudinaryConfig || initCloudinary(cloudinaryConfigFile);
  if (!cfg || !cfg.cloudName) {
    throw new Error('Chưa cấu hình Cloudinary trong data/cloudinary-config.json');
  }

  const productsFile = options.productsFile || PRODUCTS_FILE;
  const rawProducts = fs.existsSync(productsFile) ? JSON.parse(fs.readFileSync(productsFile, 'utf-8')) : [];
  const normalizedProducts = rawProducts.map(normalizeProductImageMetadata);

  const fetchFn = options.fetchFn || fetch;
  const uploadFn = options.uploadFn || uploadToCloudinary;
  const targetSkuSet = Array.isArray(options.targetSkus) && options.targetSkus.length > 0
    ? new Set(options.targetSkus.map(s => String(s).toUpperCase().trim()))
    : null;
  const targetPicSet = Array.isArray(options.targetPictureIds) && options.targetPictureIds.length > 0
    ? new Set(options.targetPictureIds)
    : null;

  let alreadyReadyCount = 0;
  const candidateProducts = [];

  for (const p of normalizedProducts) {
    if (targetSkuSet && !targetSkuSet.has(String(p.sku || '').toUpperCase().trim())) {
      continue;
    }
    if (targetPicSet && !targetPicSet.has(p.pictureId)) {
      continue;
    }

    const needsWork =
      p.imageStatus !== 'ready' ||
      !isValidPictureId(p.pictureId) ||
      isPlaceholderUrl(p.imageUrl) ||
      p.sourcePictureId !== p.pictureId;

    if (!needsWork && !options.forceRefresh) {
      alreadyReadyCount++;
    } else {
      candidateProducts.push(p);
    }
  }

  // Group candidates by shared pictureId (when valid) or individual product key (when missing pictureId)
  const taskGroups = new Map();
  for (const p of candidateProducts) {
    const groupKey = isValidPictureId(p.pictureId)
      ? `pic:${p.pictureId}`
      : `sku:${String(p.sku || p.id).toUpperCase().trim()}`;

    if (!taskGroups.has(groupKey)) {
      taskGroups.set(groupKey, {
        groupKey,
        pictureId: isValidPictureId(p.pictureId) ? p.pictureId : null,
        products: []
      });
    }
    taskGroups.get(groupKey).products.push(p);
  }

  const items = Array.from(taskGroups.values());
  const total = items.length;

  globalFillState = {
    running: true,
    reason: options.reason || 'manual',
    total,
    processed: 0,
    alreadyReady: alreadyReadyCount,
    filled: 0,
    updated: 0,
    missingOnMisa: 0,
    errors: 0,
    skipped: 0,
    percent: total === 0 ? 100 : 0,
    currentSku: '',
    elapsedSec: 0,
    message: total === 0
      ? `Tất cả ${alreadyReadyCount} sản phẩm đã có ảnh hợp lệ.`
      : `Đang chuẩn bị quét ${total} nhóm ảnh thiếu/chưa xác minh...`,
    startedAt: new Date().toISOString(),
    finishedAt: null
  };

  const runJob = async () => {
    const startTime = Date.now();
    const BATCH_SIZE = options.batchSize || 6;
    const pendingPatches = [];
    const placeholderHashes = options.placeholderHashes || KNOWN_MISA_PLACEHOLDER_HASHES;

    try {
      if (total > 0 && !options.skipFingerprintDiscovery) {
        await ensureMisaPlaceholderFingerprints(fetchFn, placeholderHashes);
      }

      for (let i = 0; i < total; i += BATCH_SIZE) {
        if (!globalFillState.running) break;

        const batch = items.slice(i, i + BATCH_SIZE);
        await Promise.all(batch.map(async (group) => {
          if (!globalFillState.running) return;
          const representative = group.products[0];
          globalFillState.currentSku = representative.sku || '';

          let targetPicId = group.pictureId;
          const allUnverified = group.products.every(p => p.imageStatus === 'unverified') && isValidPictureId(targetPicId);

          // One-time verification for legacy 'unverified' items
          if (allUnverified && !options.forceRefresh) {
            const existsOnCloud = await checkCloudinaryExistingImage(targetPicId, cfg.cloudName, fetchFn);
            if (existsOnCloud) {
              globalFillState.alreadyReady++;
              const nowIso = new Date().toISOString();
              for (const prod of group.products) {
                pendingPatches.push({
                  id: prod.id,
                  sku: prod.sku,
                  pictureId: targetPicId,
                  imageUrl: prod.imageUrl && !isPlaceholderUrl(prod.imageUrl)
                    ? prod.imageUrl
                    : buildVersionedImageUrl(targetPicId, prod.imageVersion),
                  imageStatus: 'ready',
                  imageUpdatedAt: prod.imageUpdatedAt || nowIso,
                  sourcePictureId: targetPicId,
                  imageVersion: prod.imageVersion || null
                });
              }
              return;
            }
          }

          // If pictureId is missing/zero GUID, look up latest metadata from MISA
          if (!isValidPictureId(targetPicId)) {
            const lookup = await lookupLatestMisaPictureForProduct(representative, {
              token: options.token,
              branchId: options.branchId,
              fetchFn,
              configFile: options.configFile,
              variantsCacheFile: options.variantsCacheFile
            });
            if (!lookup.success) {
              if (lookup.reason === 'no_picture_on_misa') {
                globalFillState.missingOnMisa++;
                globalFillState.skipped++;
                for (const prod of group.products) {
                  pendingPatches.push({
                    id: prod.id,
                    sku: prod.sku,
                    imageStatus: 'missing'
                  });
                }
              } else {
                globalFillState.errors++;
                globalFillState.skipped++;
              }
              return;
            }
            targetPicId = lookup.pictureId;
          }

          // Fetch real image from MISA (with placeholder fingerprint & signature check)
          const imgRes = await fetchRealImageBuffer(targetPicId, {
            fetchFn,
            placeholderHashes,
            skipFingerprintDiscovery: true
          });

          if (!imgRes.ok) {
            if (imgRes.status === 'placeholder') {
              globalFillState.missingOnMisa++;
              globalFillState.skipped++;
              for (const prod of group.products) {
                const hadValidImage = prod.imageStatus === 'ready' && !isPlaceholderUrl(prod.imageUrl);
                if (!hadValidImage) {
                  pendingPatches.push({
                    id: prod.id,
                    sku: prod.sku,
                    imageStatus: 'placeholder'
                  });
                }
              }
            } else {
              globalFillState.errors++;
              globalFillState.skipped++;
              for (const prod of group.products) {
                const hadValidImage = prod.imageStatus === 'ready' && !isPlaceholderUrl(prod.imageUrl);
                if (!hadValidImage) {
                  pendingPatches.push({
                    id: prod.id,
                    sku: prod.sku,
                    imageStatus: 'error'
                  });
                }
              }
            }
            return;
          }

          // Upload real image to Cloudinary
          const up = await uploadFn(targetPicId, imgRes.buffer);
          if (up && up.success) {
            const version = up.version || String(Date.now());
            const nowIso = new Date().toISOString();
            globalFillState.filled++;
            for (const prod of group.products) {
              pendingPatches.push({
                id: prod.id,
                sku: prod.sku,
                pictureId: targetPicId,
                imageUrl: buildVersionedImageUrl(targetPicId, version),
                imageStatus: 'ready',
                imageUpdatedAt: nowIso,
                sourcePictureId: targetPicId,
                imageVersion: version
              });
            }
          } else {
            globalFillState.errors++;
            globalFillState.skipped++;
          }
        }));

        globalFillState.processed = Math.min(i + batch.length, total);
        globalFillState.percent = total > 0 ? Math.round((globalFillState.processed / total) * 100) : 100;
        globalFillState.elapsedSec = Math.round((Date.now() - startTime) / 1000);
        globalFillState.message = `Đang quét ${globalFillState.processed}/${total} — Nạp mới: ${globalFillState.filled}, Đã có: ${globalFillState.alreadyReady}, Chưa có/Lỗi: ${globalFillState.skipped}`;

        if (typeof options.onProgress === 'function') {
          options.onProgress({ ...globalFillState });
        }

        if (i + BATCH_SIZE < total && globalFillState.running && options.batchDelayMs !== 0) {
          await new Promise(r => setTimeout(r, options.batchDelayMs || 350));
        }
      }

      if (pendingPatches.length > 0) {
        await mergeProductImageUpdates(pendingPatches, {
          productsFile,
          publicProductsFile: options.publicProductsFile,
          onProductsUpdated: options.onProductsUpdated
        });
      }

      if (globalFillState.running) {
        globalFillState.running = false;
        globalFillState.percent = 100;
        globalFillState.finishedAt = new Date().toISOString();
        globalFillState.message = total === 0
          ? `Hoàn tất! ${alreadyReadyCount} sản phẩm đã có ảnh hợp lệ.`
          : `Hoàn tất! Nạp mới ${globalFillState.filled}, Đã có ${globalFillState.alreadyReady}, Chưa có tại MISA ${globalFillState.missingOnMisa}, Lỗi ${globalFillState.errors}.`;
      }
    } catch (err) {
      globalFillState.running = false;
      globalFillState.finishedAt = new Date().toISOString();
      globalFillState.message = `Lỗi tiến trình: ${err.message}`;
    }

    return getFillProgress();
  };

  const jobPromise = runJob();
  if (options.awaitCompletion) {
    const finalState = await jobPromise;
    return { success: true, message: finalState.message, state: finalState };
  }

  return { success: true, message: 'Đã khởi chạy tiến trình quét và bổ sung ảnh!', state: getFillProgress(), promise: jobPromise };
}

/**
 * Actively refresh a single product/color's image from MISA -> Cloudinary -> products.json -> Cloudflare
 */
async function refreshSingleProductImage({ sku, productId, token, branchId }, options = {}) {
  const productsFile = options.productsFile || PRODUCTS_FILE;
  if (!fs.existsSync(productsFile)) {
    return { success: false, statusCode: 404, message: 'Không tìm thấy dữ liệu sản phẩm.' };
  }

  const products = JSON.parse(fs.readFileSync(productsFile, 'utf-8'));
  const targetSku = String(sku || '').toUpperCase().trim();
  const product = selectProductByIdentity(products, { sku: targetSku, productId });

  if (!product) {
    return { success: false, statusCode: 400, message: 'Không xác định được đúng SKU sản phẩm cần cập nhật ảnh. Vui lòng tải lại trang và chọn lại.' };
  }

  const lockKey = String(product.sku).toUpperCase().trim();
  if (activeSingleRefreshes.has(lockKey)) {
    return { success: false, statusCode: 409, inProgress: true, message: 'Sản phẩm này đang được cập nhật ảnh, vui lòng đợi.' };
  }

  const cfg = options.cloudinaryConfig || initCloudinary(options.cloudinaryConfigFile || CLOUDINARY_CONFIG_FILE);
  if (!cfg || !cfg.cloudName) {
    return { success: false, statusCode: 500, message: 'Chưa cấu hình Cloudinary trên máy chủ.' };
  }

  const fetchFn = options.fetchFn || fetch;
  const uploadFn = options.uploadFn || uploadToCloudinary;
  const placeholderHashes = options.placeholderHashes || KNOWN_MISA_PLACEHOLDER_HASHES;

  const task = (async () => {
    // 1. Always look up latest MISA metadata (bypassing variants_cache)
    const lookup = await lookupLatestMisaPictureForProduct(product, {
      token,
      branchId,
      fetchFn,
      masterItem: options.masterItem,
      configFile: options.configFile,
      variantsCacheFile: options.variantsCacheFile
    });

    if (!lookup.success) {
      return {
        success: false,
        statusCode: lookup.expired ? 401 : 400,
        expired: Boolean(lookup.expired),
        message: lookup.message || 'Không lấy được thông tin ảnh từ MShopKeeper.',
        product
      };
    }

    const latestPicId = lookup.pictureId;

    // 2. Always fetch fresh image buffer from MISA (skipping Cloudinary HEAD check)
    const imgRes = await fetchRealImageBuffer(latestPicId, {
      fetchFn,
      placeholderHashes,
      skipFingerprintDiscovery: options.skipFingerprintDiscovery
    });

    if (!imgRes.ok) {
      const msg = imgRes.status === 'placeholder'
        ? 'MShopKeeper hiện chỉ trả về ảnh mặc định (túi xách), giữ nguyên ảnh cũ.'
        : 'Không tải được ảnh thật từ MShopKeeper (lỗi mạng hoặc hết phiên), giữ nguyên ảnh cũ.';
      return {
        success: false,
        statusCode: imgRes.expired ? 401 : 400,
        expired: Boolean(imgRes.expired),
        message: msg,
        product
      };
    }

    // 3. Upload overwriting Cloudinary & busting CDN with new version
    const up = await uploadFn(latestPicId, imgRes.buffer);
    if (!up || !up.success) {
      return {
        success: false,
        statusCode: 502,
        message: `Lỗi tải ảnh lên Cloudinary: ${(up && up.error) || 'Không xác định'}. Giữ nguyên ảnh cũ.`,
        product
      };
    }

    const version = up.version || String(Date.now());
    const nowIso = new Date().toISOString();
    const newImageUrl = buildVersionedImageUrl(latestPicId, version);

    // 4. Safe merge only image fields into latest products.json
    const updatedProducts = await mergeProductImageUpdates(
      [
        {
          id: product.id,
          sku: product.sku,
          pictureId: latestPicId,
          imageUrl: newImageUrl,
          imageStatus: 'ready',
          imageUpdatedAt: nowIso,
          sourcePictureId: latestPicId,
          imageVersion: version
        }
      ],
      {
        productsFile,
        publicProductsFile: options.publicProductsFile,
        onProductsUpdated: options.onProductsUpdated
      }
    );

    const updatedProduct = updatedProducts[0] || {
      ...product,
      pictureId: latestPicId,
      imageUrl: newImageUrl,
      imageStatus: 'ready',
      imageUpdatedAt: nowIso,
      sourcePictureId: latestPicId,
      imageVersion: version
    };

    return {
      success: true,
      statusCode: 200,
      message: `Đã cập nhật ảnh mới cho ${updatedProduct.sku}!`,
      product: updatedProduct
    };
  })();

  activeSingleRefreshes.set(lockKey, task);
  try {
    return await task;
  } finally {
    activeSingleRefreshes.delete(lockKey);
  }
}

function stopFillMissingImages() {
  if (globalFillState.running) {
    globalFillState.running = false;
    globalFillState.finishedAt = new Date().toISOString();
    globalFillState.message = 'Đã dừng tiến trình quét ảnh theo yêu cầu.';
    return { success: true, message: 'Đã dừng tiến trình quét ảnh.' };
  }
  return { success: false, message: 'Không có tiến trình nào đang chạy.' };
}

module.exports = {
  ZERO_GUID,
  KNOWN_MISA_PLACEHOLDER_HASHES,
  isValidPictureId,
  isPlaceholderUrl,
  normalizeProductImageMetadata,
  buildVersionedImageUrl,
  detectImageFormat,
  getBufferSha256,
  validateImageBuffer,
  ensureMisaPlaceholderFingerprints,
  lookupLatestMisaPictureForProduct,
  mergeProductImageUpdates,
  startFillMissingImages,
  refreshSingleProductImage,
  stopFillMissingImages,
  getFillProgress,
  fetchRealImageBuffer,
  uploadToCloudinary
};
