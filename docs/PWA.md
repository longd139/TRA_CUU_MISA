# Giao diện ứng dụng trên điện thoại

Trang chính tự chuyển sang giao diện ứng dụng khi chiều rộng màn hình không quá 768px. Desktop giữ bố cục hiện có. Khách/CTV dùng Tra cứu và Tài khoản mà không cần đăng nhập; tab Nhân viên mở đăng nhập. Sau đăng nhập, tab này chuyển thành Báo cáo để theo dõi báo tồn và phản hồi. Quyền quản trị vẫn được API kiểm tra.

Trong Tài khoản, chọn Thêm vào màn hình chính. Android có thể hiện hộp cài đặt hoặc dùng menu Chrome/Edge. iPhone/iPad mở bằng Safari, chọn Chia sẻ → Thêm vào Màn hình chính. Khi đã cài, ứng dụng dùng chế độ standalone.

Service worker chỉ lưu tài nguyên giao diện công khai nằm trong danh sách cho phép. Không lưu trang đăng nhập, phản hồi API, tồn kho, dữ liệu báo cáo hoặc phiên đăng nhập vào Cache Storage. Mất mạng sẽ hiện thông báo, ẩn danh sách tồn và không gửi báo cáo. Không có hàng đợi gửi ngầm. Khi mở lại ứng dụng mà không có mạng, trang ngoại tuyến riêng sẽ xuất hiện.

Phiên bản mới được tải ở nền và chỉ kích hoạt khi người dùng chọn Tải lại. Nếu đang mở form báo tồn, phải gửi hoặc đóng form trước. Khi đổi tài nguyên đã cache, tăng query phiên bản ở index.html và danh sách PUBLIC_ASSETS, đồng thời tăng CACHE_NAME trong service-worker.js.

Kiểm tra tự động: `npm run test:pwa` và `npm run test:staff`. Trước deploy chạy `npx wrangler pages dev public`, kiểm tra các API và tài nguyên. Kiểm thử trình duyệt ở 390×844 cho khách/nhân viên, đăng nhập, báo cáo, tài khoản, đăng xuất; kiểm tra desktop không hiện thanh điều hướng mobile. Cài đặt thực tế trên thiết bị iOS/Android cần kiểm tra thêm trên máy thật.
