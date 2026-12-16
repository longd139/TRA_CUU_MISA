// Normalize the URL path before deciding whether it targets internal data assets.
// This module is shared by Express and the Cloudflare Edge bundle; no Node APIs.
function isPublicDataPath(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return true; }
  const segments = [];
  for (const segment of decoded.replace(/\\/g, '/').split('/')) {
    if (segment === '..') segments.pop();
    else if (segment && segment !== '.') segments.push(segment);
  }
  const normalized = ('/' + segments.join('/')).toLowerCase();
  return normalized === '/data' || normalized.startsWith('/data/');
}

module.exports = { isPublicDataPath };
