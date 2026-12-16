# Cobe Denim - Hệ Thống Tra Cứu Tồn Kho CTV (Kết Nối MShopKeeper)

Ứng dụng web chuyên biệt dành cho Cộng tác viên (CTV) và Đại lý của **Cobe Denim** tra cứu tồn kho sản phẩm (theo mã, màu sắc, size) tức thì trên điện thoại và máy tính mà **không cần tài khoản MShopKeeper**.

---

## 🌟 Tính Năng Nổi Bật

1. **Tra cứu tức thì & Không cần đăng nhập**:
   - Tìm kiếm theo mã SP (`QJ-101`, `AK-201`), tên sản phẩm, danh mục, màu sắc, size.
   - Hỗ trợ tìm kiếm **tiếng Việt không dấu** (ví dụ: gõ `quan jean` tìm ra ngay `Quần Jean`).
2. **Hình ảnh sản phẩm sắc nét**:
   - Hiển thị ảnh thực tế cho từng mẫu.
   - Bấm vào ảnh để **phóng to (Lightbox)** xem chi tiết chất vải, form dáng và **tải ảnh về máy** để gửi cho khách hàng.
3. **Ma trận tồn kho theo Màu & Size**:
   - Hiển thị trực quan từng phân loại:
     - 🟢 **Còn hàng**: Số lượng sẵn sàng.
     - 🟡 **Sắp hết**: Cảnh báo khi còn dưới 3 chiếc.
     - 🔴 **Hết hàng**: Đánh dấu rõ ràng tránh tư vấn nhầm.
4. **Công cụ hỗ trợ chốt đơn cho CTV**:
   - **Sao chép mã SP** bằng 1 chạm.
   - **Sao chép báo tồn tự động**: Bấm nút "💬 Sao chép báo khách" để tạo ngay đoạn tin nhắn mẫu format đẹp gửi Zalo/Messenger:
     ```text
     👖 Cobe Denim - Quần Jean Suông Rách Gối Cá Tính Cobe Denim (Mã: QJ-102)
     💵 Giá bán: 420.000đ
     📦 Báo tồn kho chi tiết:
     • Xanh Nhạt Wash: [S: còn 6, M: còn 11, L: Hết]
     • Đen Khói: [S: còn 3, M: còn 7, L: còn 2]
     ```
   - **Ẩn/Hiện giá CTV**: Nút 👁️ trên thanh tiêu đề giúp ẩn giá sỉ/CTV khi bạn đang mở web trước mặt khách hàng.
5. **Cơ chế đồng bộ dữ liệu MShopKeeper**:
   - Hỗ trợ gọi API trực tiếp với Access Token / Cookie từ `cobedenim.mshopkeeper.vn`.
   - Nút **"Đồng bộ tức thì"** trên web giúp cập nhật kho mới nhất chỉ sau 1 giây.
   - Hỗ trợ nhập trực tiếp dữ liệu tồn kho bằng JSON.

---

## 🚀 Hướng Dẫn Chạy Tại Máy Tính (Local)

Hệ thống hiện đang chạy trên máy tính của bạn tại cổng 3000:

1. Mở trình duyệt web (Chrome, Cốc Cốc, Safari, Edge...).
2. Truy cập vào đường dẫn:
   ```text
   http://localhost:3000
   ```
3. Nếu bạn muốn khởi động lại hệ thống sau này:
   ```bash
   npm start
   ```

---

## Chạy trên Cloudflare Pages

Website chính: https://tra-cuu-misa.pages.dev

- `server.js`: server Node.js local, đọc phiên MISA và đồng bộ kho/ảnh.
- `public/`: giao diện tra cứu, PWA và trang quản trị.
- `functions/`: API Cloudflare Pages dùng Web APIs; tài khoản/báo cáo lưu trong D1, danh mục xuất bản qua KV.
- `shared/`: quy tắc dùng chung giữa local và Cloudflare.
- `migrations/`, `tests/`, `scripts/`: schema D1, kiểm thử và công cụ vận hành.

Trước khi deploy, chạy:

```bash
node --test tests/*.test.mjs
npx wrangler pages dev public
```

Kiểm tra trang tra cứu và API trong môi trường Edge. Với database local riêng, dùng cùng `--persist-to <thư-mục-test>` cho lệnh migration và Pages dev để tránh ảnh hưởng database đang làm việc.

Sau khi kiểm tra đạt, commit/push rồi deploy production:

```bash
npx wrangler pages deploy public --project-name tra-cuu-misa --branch main
```

Project hiện deploy bằng Wrangler; việc push GitHub không tự kích hoạt deploy khi chưa kết nối Git Provider. Binding D1/KV nằm trong `wrangler.toml`. Xem [hướng dẫn tài khoản, báo tồn và đối soát](docs/STAFF_RECONCILIATION.md), [PWA](docs/PWA.md) và [định danh ảnh theo SKU](docs/IMAGE_IDENTITY.md).

## Extension được phát hành riêng

Source extension nằm ở [extension_Misa_CTV](https://github.com/longd139/extension_Misa_CTV), không đặt bản sao trong repo website. Bản đang phát triển trên máy: `D:/FPT/project/support_cobodenim/toolCalcCTV`.

Website luôn tải [toolCalcCTV.zip mới nhất](https://github.com/longd139/extension_Misa_CTV/releases/latest/download/toolCalcCTV.zip) từ GitHub Releases. Khi phát hành extension, giữ nguyên tên asset `toolCalcCTV.zip` để không phải sửa link website. Server local không đóng gói extension khi khởi động. Đường tải cũ `/downloads/toolCalcCTV.zip` chuyển hướng tới GitHub để các liên kết đã lưu vẫn dùng được.

## Cấu hình riêng của máy

Các file chứa token, khóa Cloudinary, API key, tài khoản và bản sao lưu trong `data/` được Git bỏ qua. Cấu hình theo các file `*.example.json`; không commit cấu hình thật. Giữ dữ liệu kho đang dùng và dữ liệu D1/KV khi dọn source. Output báo cáo, cache Wrangler và cấu hình editor không thuộc source triển khai.
