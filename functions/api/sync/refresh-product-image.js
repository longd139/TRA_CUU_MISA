import { jsonResponse, checkRateLimit } from '../../_utils.js';
import { authenticateStaffRequest } from '../../_staff_auth.js';

async function verifyAdminRequest(request, env) {
  const validPin = String((env && env.ADMIN_PIN) || '1234').trim();
  const headerPin = String(request.headers.get('x-admin-pin') || '').trim();
  if (headerPin && headerPin === validPin) {
    return true;
  }

  const adminToken = String(request.headers.get('x-admin-token') || '').trim();
  if (!adminToken || !adminToken.includes('.')) {
    return false;
  }

  const [payload, sigHex] = adminToken.split('.');
  if (!payload || !sigHex || !payload.startsWith('admin:')) {
    return false;
  }

  const exp = Number(payload.split(':')[1] || 0);
  if (!Number.isFinite(exp) || exp < Date.now()) {
    return false;
  }

  const secret = String((env && env.ADMIN_SESSION_SECRET) || validPin);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const expectedHex = Array.from(new Uint8Array(sigBuf)).map(b => b.toString(16).padStart(2, '0')).join('');

  if (sigHex.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < sigHex.length; i++) {
    diff |= sigHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return diff === 0;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const clientIp = request.headers.get('cf-connecting-ip') || 'unknown';
  const rate = checkRateLimit(`refresh_img_${clientIp}`, 20, 60000);
  if (!rate.allowed) {
    return jsonResponse({
      success: false,
      message: 'Quá nhiều yêu cầu cập nhật ảnh. Vui lòng thử lại sau 1 phút.'
    }, 429);
  }

  // 1. Check new Staff Auth Admin Session first (if cobe_staff_session cookie is present)
  const hasStaffCookie = (request.headers.get('cookie') || '').includes('cobe_staff_session=');
  if (hasStaffCookie) {
    const staffAuth = await authenticateStaffRequest(context, {
      requireRole: 'admin',
      checkCsrf: true
    });
    if (staffAuth.ok) {
      // Authorized as Admin via D1 staff session
    } else {
      // If a staff member (non-admin) or invalid CSRF/mustChangePassword tries, reject immediately
      // unless they also explicitly provided legacy x-admin-token / x-admin-pin
      const hasLegacyCred = Boolean(request.headers.get('x-admin-token') || request.headers.get('x-admin-pin'));
      if (!hasLegacyCred) {
        return staffAuth.response;
      }
      const isAuthorized = await verifyAdminRequest(request, env);
      if (!isAuthorized) {
        return staffAuth.response;
      }
    }
  } else {
    const isAuthorized = await verifyAdminRequest(request, env);
    if (!isAuthorized) {
      return jsonResponse({
        success: false,
        code: 'ADMIN_AUTH_REQUIRED',
        message: 'Yêu cầu xác thực Admin trước khi thực hiện thao tác cập nhật ảnh.'
      }, 401);
    }
  }

  const configuredShopUrl = String((env && env.LOCAL_SHOP_SERVER_URL) || '').trim().replace(/\/+$/, '');
  if (!configuredShopUrl) {
    return jsonResponse({
      success: false,
      requiresLocalServer: true,
      message: 'Thao tác cập nhật ảnh mới từ MISA và tải lên Cloudinary cần thực hiện tại máy tính cửa hàng (Local Server).'
    }, 503);
  }

  try {
    const body = await request.json().catch(() => ({}));
    const upstreamRes = await fetch(`${configuredShopUrl}/api/sync/refresh-product-image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-pin': String((env && env.ADMIN_PIN) || '1234')
      },
      body: JSON.stringify({ sku: body.sku, productId: body.productId }),
      signal: AbortSignal.timeout(15000)
    });
    const upstreamJson = await upstreamRes.json().catch(() => ({
      success: false,
      message: 'Máy chủ cửa hàng không phản hồi hợp lệ.'
    }));
    return jsonResponse(upstreamJson, upstreamRes.status);
  } catch (err) {
    return jsonResponse({
      success: false,
      requiresLocalServer: true,
      message: `Không thể kết nối máy chủ cửa hàng để cập nhật ảnh: ${err.message}`
    }, 502);
  }
}
