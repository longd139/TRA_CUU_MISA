# Ảnh theo SKU/màu

Mã thẻ màu trước đây lấy 8 ký tự đầu của chuỗi hex tên màu. Các màu có cùng tiền tố vì vậy có thể trùng ID. Không dùng ID cũ để chọn màu khi SKU đã có.

- Server tạo thẻ màu mới bằng mã cha và SKU đầy đủ, không cắt tên màu.
- Refresh ảnh chọn đúng SKU, khóa theo SKU và từ chối ID không xác định duy nhất nếu thiếu SKU.
- Merge ảnh theo SKU. Patch chỉ có ID chỉ hợp lệ khi ID đó thuộc đúng một thẻ trong danh mục; patch có SKU không được lan sang thẻ khác cùng ID.
- Metadata ảnh cũ được giữ theo SKU trong đồng bộ toàn kho. Giao diện cập nhật đúng SKU khi nhận phản hồi, báo tồn cũng chọn SKU để hỗ trợ dữ liệu legacy.
- Lookup MISA đọc đủ các trang biến thể, đồng thời hỗ trợ ByParentID trả toàn bộ dữ liệu và bỏ qua tham số phân trang. Màu có tên riêng không được tự lấy ảnh chung của cha khi không tìm thấy ảnh chính xác.
- ID cũ vẫn được chấp nhận khi đi kèm SKU để giữ tương thích các báo cáo. Đợt đồng bộ danh mục tiếp theo tạo ID mới không trùng; không sửa số lượng/giá để đổi ảnh.

`node scripts/repair_image_identity.js` kiểm tra các nhóm ID trùng bằng metadata mới từ MISA. Thêm `--apply` để khôi phục ảnh và công bố thay đổi ảnh sang Cloudflare. Script lưu bản sao trước sửa trong thư mục `data/cloudflare-backups/` được Git bỏ qua, báo cáo tại `output/image-identity-repair.json`. Nếu MISA không cung cấp ảnh riêng thì giữ nguyên và báo lỗi cần kiểm tra, không thay bằng ảnh màu khác.

Kiểm thử hồi quy: `node --test tests/product-image-identity.test.mjs`.
