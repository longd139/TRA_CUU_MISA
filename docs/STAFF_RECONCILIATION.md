# Đăng nhập, báo tồn và đối soát MISA

Khách/CTV tra cứu công khai. Nhân viên báo tồn; admin duyệt và thao tác kiểm kê
trực tiếp trên MISA. Worker chỉ gọi GET đọc tồn MISA, không tạo phiếu hay sửa tồn MISA.

## Cấu hình trước khi đưa lên Cloudflare

1. Đăng nhập Wrangler hoặc cấp `CLOUDFLARE_API_TOKEN` qua môi trường tin cậy.
2. Chạy `npx wrangler d1 list`; dùng database nhân viên đã có. Nếu chưa có, tạo
   `npx wrangler d1 create cobe-staff-db` và điền UUID thật cho `STAFF_DB` trong
   `wrangler.toml`. UUID toàn số 0 chỉ dùng local, không phải cấu hình production.
3. Chạy `npm run check:cloudflare`.
4. Sao lưu D1 trước khi nâng cấp. Chạy
   `npx wrangler d1 migrations apply STAFF_DB --remote` trong đợt triển khai được
   cho phép. Migration 0004 hủy các job đang hoạt động bị trùng, giữ kết quả/lịch sử
   cũ, thêm CAS và ràng buộc một job đang chạy cho mỗi báo cáo/revision.
5. Bảo đảm Pages có cả `STAFF_DB` và `INVENTORY_KV`; bootstrap admin bằng
   `npm run bootstrap-admin -- --remote` nếu chưa có admin.
6. Cấp worker riêng qua `npm run manage-worker -- create shop-worker "Shop" --remote`.
   Lưu token được cấp trong `RECONCILIATION_WORKER_TOKEN` hoặc `workerToken` của
   `data/sync-config.json`. Không lưu vào Git, trình duyệt hay database báo cáo.
7. Cấu hình `STAFF_AUTH_SERVICE_URL` (hoặc `authServiceUrl`/`cloudflareUrl`) của
   máy shop trỏ tới HTTPS Pages thật. Máy shop phải có phiên MISA hợp lệ.
8. Nâng cấp Edge và Node worker cùng đợt: giao thức hoàn tất mới gồm prepare/finalize.

D1 production đã được tạo ngày 16/12/2026: `cobe-staff-db`, UUID
`fe449b21-08e8-478c-8ee1-e825f5ef8845`, binding `STAFF_DB`, khu vực APAC.
Cả 4 migration đã được áp dụng. Thông tin đăng nhập admin ban đầu nằm trong
`data/staff-admin-credentials.json` (được Git bỏ qua); phải đổi mật khẩu lần đầu.
Worker `shop-main-01` đã được cấp credential và cấu hình trong file local
`data/sync-config.json`. Không chia sẻ credential qua chat hoặc commit vào Git.

## Bản triển khai production ngày 16/12/2026

- Website: https://tra-cuu-misa.pages.dev
- Deployment: `8b4dcc5b`, nhánh production `main`, deploy trực tiếp bằng Wrangler.
- Bản production trước đó để rollback: `94cced71-e150-4f2b-99ef-19654ac64b79`.
- Sao lưu trước nâng cấp: `data/cloudflare-backups/inventory-before-d1-20261216.json`
  (1.270 sản phẩm) và bản SQL D1 sau bootstrap trong cùng thư mục được Git bỏ qua.
- Đã xác minh trên preview rồi production: API tra cứu 200, API nội bộ 401 khi
  chưa đăng nhập, admin đăng nhập 200, bắt đổi mật khẩu và logout thu hồi phiên.
- Server Node tại shop cần chạy (`npm start`) để worker nhận job và đọc MISA.
  Khi máy shop tắt, báo cáo/yêu cầu vẫn lưu trên cloud và chờ máy shop xử lý.
- Source hiện tại chưa commit/push Git. Pages project dùng direct upload;
  deployment không phụ thuộc việc push nhánh main trên GitHub.

## Cơ chế bảo toàn dữ liệu

- D1 `inventory_products` là bản ghi kho có version theo SKU. Ghi đồng thời dùng
  CAS trong transaction; timestamp bắt đầu đọc nguồn ngăn snapshot cũ ghi đè tồn mới.
- Ảnh có timestamp riêng. Cập nhật ảnh không ghi tồn; sync tồn không thay ảnh mới hơn.
- KV là bản chiếu để tương thích hệ thống cũ. API đọc kho luôn chồng bản ghi D1
  lên baseline/KV, nên bản chiếu KV đến trễ không làm số tồn lùi về snapshot cũ.
  Điều này thêm một lượt đọc D1 cho mỗi lần API tải danh mục.
- Worker gửi prepare với kết quả đọc MISA mới. Edge kiểm tra lease, worker,
  revision, báo cáo, nguồn và CAS trước khi lưu. Edge tự ghi nhận kết quả publish
  KV; không tin cờ `publishStatus` do client tự khai.
- Sau prepare được chấp nhận, worker ghi file local rồi gửi finalize. Chỉ finalize
  mới ghi kết quả, cập nhật trạng thái báo cáo và audit trong cùng transaction.
  Mất phản hồi finalize có thể retry mà không tạo kết quả thứ hai.
- Nếu publish/local/lease lỗi: chưa hoàn tất, phải retry đọc mới MISA. Có thể đã
  lưu một phần kho mới; lần đọc sau tiếp tục từ nguồn thật, không rollback tồn về cũ.
- Kết quả khớp là kết luận tại thời điểm đọc, theo phạm vi báo cáo. Báo chỉ size
  chỉ xác minh còn hàng; báo tổng không xác minh phân bổ theo size.

## Kiểm tra local, không dùng tồn thật

Yêu cầu Node có `node:sqlite` (Node 22.13+; đã kiểm tra với Node 26).

```powershell
npm run test:staff
npx wrangler d1 migrations apply STAFF_DB --local
npx wrangler pages dev public
```

Để tránh dùng database local đang làm việc, thêm cùng một `--persist-to` trỏ tới
thư mục test riêng cho cả lệnh migration và `pages dev`. Không thêm `--remote`.
Không chạy `npm start` với token MISA thật để test: scheduler và worker sẽ hoạt động.

Kiểm tra đăng nhập/đổi mật khẩu, báo ba kiểu, duyệt, recheck/resubmit, hai admin
gửi đồng thời, lease hết hạn, KV lỗi, nguồn rỗng/trùng, snapshot cũ, cập nhật ảnh
đồng thời, retry finalize và rollback khi không ghi được lịch sử. Test dùng
SQLite tạm và mock MISA; không gọi dịch vụ MISA/Cloudinary thật.

## Kết quả xác minh ngày 16/12/2026

### Nhóm báo cáo trong trang quản trị

- Mặc định mở tab **Chờ duyệt & xử lý**: báo cáo chưa từ chối và chưa đối soát khớp, gồm cả báo cáo đã duyệt còn chờ MISA, chênh lệch và chưa đủ dữ liệu.
- Tab **Hoàn thành** chỉ chứa báo cáo có `reconciliation_status=reconciled`; tab **Từ chối** chứa trạng thái `rejected`. Lịch sử báo cáo được giữ nguyên, không xóa theo sản phẩm/SKU và không ẩn báo cáo mới phát sinh về sau.
- API danh sách nhận `view=open|completed|rejected|all`, lọc trên D1 trước khi đếm và phân trang. Mặc định API vẫn `all` để tương thích; giao diện gửi `open` mặc định.
- Chi tiết báo cáo hoàn thành giữ lịch sử, ẩn nút tạo đối soát mới. API từ chối tạo job mới cho báo cáo đã khớp, vẫn giữ phản hồi idempotency của yêu cầu cũ.

- `npm run test:staff`: 18 test pass, gồm race tạo job, race finalize, rollback
  lịch sử/revision, dữ liệu nguồn rỗng/trùng, KV lỗi, worker đủ hai pha và batch
  catalog 501 sản phẩm dùng chung quy tắc bảo vệ tồn/ảnh.
- Workerd + D1 local: đăng nhập admin/staff, đổi mật khẩu bắt buộc, tạo báo cáo,
  duyệt, hai yêu cầu tạo job đồng thời (202/409), claim, prepare, finalize và retry.
  Chỉ có một kết quả đối soát; snapshot cũ không ghi đè số tồn mới.
- API công khai tiếp tục trả 200 khi không đăng nhập. API nội bộ từ chối phiên
  không hợp lệ; finalize không có receipt prepare trả 409.
- Chưa tạo báo cáo giả hoặc gọi kiểm kê/ghi MISA thật để test production.
  `npm run check:cloudflare` đã pass với UUID D1 thật; migration remote và deploy
  đã hoàn tất sau khi người dùng đăng nhập Wrangler.
