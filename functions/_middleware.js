import dataGuard from '../shared/public-data-guard.cjs';

export function onRequest(context) {
  if (dataGuard.isPublicDataPath(new URL(context.request.url).pathname)) {
    return new Response(JSON.stringify({ success: false, message: 'Không tìm thấy tài nguyên.' }), {
      status: 404,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  }
  // ASSETS.fetch() inside the API bypasses public routing, keeping the internal
  // baseline fallback available when INVENTORY_KV is temporarily unavailable.
  return context.next();
}
