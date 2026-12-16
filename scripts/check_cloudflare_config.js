const fs = require('fs');
const path = require('path');
const config = fs.readFileSync(path.join(__dirname, '..', 'wrangler.toml'), 'utf8');
const binding = config.split('[[d1_databases]]').slice(1)
  .find(block => /binding\s*=\s*"STAFF_DB"/.test(block));
const id = binding?.match(/database_id\s*=\s*"([^"]+)"/)?.[1];
if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  || id === '00000000-0000-0000-0000-000000000000') {
  console.error('STAFF_DB chưa có D1 database_id production hợp lệ. Xem docs/STAFF_RECONCILIATION.md.');
  process.exitCode = 1;
} else {
  console.log('Cấu hình D1 hợp lệ về định dạng; cần kiểm tra binding và migrations trên tài khoản Cloudflare trước khi deploy.');
}
