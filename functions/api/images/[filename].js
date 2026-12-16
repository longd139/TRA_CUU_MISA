export async function onRequestGet(context) {
  const { params, env, request } = context;
  const filename = params.filename || '';
  const picId = filename.replace(/\.(jpg|jpeg|png|webp)$/i, '');
  const cleanPicId = picId.replace(/[^a-zA-Z0-9_-]/g, '_');

  const reqUrl = new URL(request.url);
  const rawVersion = (reqUrl.searchParams.get('v') || '').trim();
  const safeVersion = /^[a-zA-Z0-9_-]{1,32}$/.test(rawVersion) ? rawVersion : '';

  const cloudName = env.CLOUDINARY_CLOUD_NAME || 'pv0t9rx7';
  const versionQuery = safeVersion ? `?v=${encodeURIComponent(safeVersion)}` : '';
  const cloudUrl = `https://res.cloudinary.com/${cloudName}/image/upload/f_auto,q_auto/cobe-inventory/${cleanPicId}.jpg${versionQuery}`;
  const cacheControl = safeVersion
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=300, must-revalidate';

  return new Response(null, {
    status: 302,
    headers: {
      'Location': cloudUrl,
      'Cache-Control': cacheControl
    }
  });
}
