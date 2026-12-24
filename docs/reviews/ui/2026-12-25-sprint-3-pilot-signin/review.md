# Đăng nhập pilot gia sư 1:1

**Chờ xác minh UI bởi gia sư.** Kiểm nội bộ ngày 25/12/2026 trên Chromium, viewport 1440 × 900, chế độ sáng, cùng tình huống Google trả hủy với mã và trạng thái tổng hợp. [Ảnh trước](before-pilot-sign-in.png) · [Ảnh sau](after-pilot-sign-in.png)

Ở staging, trang dành cho gia sư đã được mời dùng một nút **Đăng nhập bằng Google**. Sau khi hủy, giao diện hướng dẫn thử lại và xóa tham số phản hồi OAuth khỏi thanh địa chỉ. API trả Google chưa cấu hình thì giao diện hiện lỗi. Tính năng demo dùng riêng cấu hình local hoặc test do API công bố.

Kịch bản Chromium chặn mạng OAuth và dùng phản hồi giả lập cho capability cùng lỗi của nhà cung cấp. Kết quả kiểm thông điệp hủy, tham số URL và số lần gọi đăng nhập demo. Bước nghiệm thu của gia sư sẽ dùng tài khoản được mời và dịch vụ Google thật khi đã có cấu hình. [Kịch bản](../../../../tests/browser/product/sprint3-pilot-signin.cjs)
