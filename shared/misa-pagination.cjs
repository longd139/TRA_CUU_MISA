// Web APIs only: shared by Node and Cloudflare's Edge runtime.
async function fetchMisaData(url, { headers, fetchFn = fetch, timeoutMs = 15000, retries = 2 } = {}) {
  let response;
  for (let attempt = 0; ; attempt++) {
    try {
      response = await fetchFn(String(url), { headers, signal: AbortSignal.timeout(timeoutMs) });
      if (attempt >= retries || (response.status !== 429 && response.status < 500)) break;
      await response.arrayBuffer();
    } catch (error) {
      if (attempt >= retries) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
  }
  if (!response.ok) {
    const error = new Error(`MISA HTTP ${response.status}. Không ghi đè kho khi dữ liệu chưa đầy đủ.`);
    error.status = response.status;
    throw error;
  }
  const body = await response.json();
  if (body.Success === false || (body.Code != null && Number(body.Code) !== 200) || !Array.isArray(body.Data)) {
    throw new Error('MISA trả dữ liệu không hợp lệ. Giữ nguyên dữ liệu kho hiện tại.');
  }
  return body;
}

// Only use for paginated catalog/instocks endpoints. ByParentID and
// instocks/detail return all rows and ignore page/start (Total is always 0).
async function fetchMisaPages(url, options = {}) {
  const rows = [];
  const seen = new Set();
  let expected = 0;
  for (let page = 1; page <= (options.maxPages || 200); page++) {
    const next = new URL(url);
    next.searchParams.set('page', page);
    next.searchParams.set('start', rows.length);
    next.searchParams.set('limit', options.pageSize || 1000);
    const body = await fetchMisaData(next, options);
    const items = body.Data;
    expected = Math.max(expected, Number(body.Total) || 0);
    if (!items.length) {
      if (rows.length < expected) throw new Error(`MISA trả thiếu trang: ${rows.length}/${expected} dòng. Chưa lưu đồng bộ.`);
      return rows;
    }
    const fingerprint = JSON.stringify(items);
    if (seen.has(fingerprint)) throw new Error('MISA trả lặp trang. Chưa lưu đồng bộ để tránh thiếu mã.');
    seen.add(fingerprint);
    rows.push(...items);
    if (expected > 0 && rows.length >= expected) return rows;
  }
  throw new Error('Vượt giới hạn trang MISA. Chưa lưu đồng bộ để tránh thiếu mã.');
}

module.exports = { fetchMisaData, fetchMisaPages };
