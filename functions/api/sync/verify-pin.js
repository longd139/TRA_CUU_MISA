import { jsonResponse, checkRateLimit } from '../../_utils.js';

export async function onRequestPost(context) {
  const clientIp = context.request.headers.get('cf-connecting-ip') || 'unknown';
  const rate = checkRateLimit(`pin_${clientIp}`, 15, 60000); // 15 attempts / min
  if (!rate.allowed) {
    return jsonResponse({
      success: false,
      message: 'Quá nhiều lần thử mã PIN. Vui lòng thử lại sau 1 phút.'
    }, 429);
  }

  try {
    const body = await context.request.json().catch(() => ({}));
    const pin = String(body.pin || '').trim();
    const validPin = String((context.env && context.env.ADMIN_PIN) || '1234').trim();

    if (!pin || pin !== validPin) {
      return jsonResponse({
        success: false,
        message: 'Mã PIN Admin không đúng.'
      }, 401);
    }

    const secret = String((context.env && context.env.ADMIN_SESSION_SECRET) || validPin);
    const exp = Date.now() + 12 * 3600 * 1000;
    const payload = `admin:${exp}`;
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
    const sigHex = Array.from(new Uint8Array(sigBuf)).map(b => b.toString(16).padStart(2, '0')).join('');

    return jsonResponse({
      success: true,
      message: 'Xác thực Quản trị thành công!',
      edgeMode: true,
      adminToken: `${payload}.${sigHex}`
    });
  } catch (err) {
    return jsonResponse({
      success: false,
      message: 'Dữ liệu xác thực không hợp lệ.'
    }, 400);
  }
}
