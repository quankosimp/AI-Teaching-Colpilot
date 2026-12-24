# Sprint 1 — Bàn giao nộp bài ngoài phòng

Ứng viên local xuất phát từ `dev` tại `a8c1482` cùng các thay đổi đang có. Phạm vi nghiệm thu là chức năng có thể chạy local với dữ liệu tổng hợp. Các mốc nghiệm thu production trong [ma trận SRS](srs-traceability.csv) tiếp tục theo quy trình phát hành hiện hành.

## Hành vi

- Gia sư giao một bài theo buổi và học sinh. Link mặc định mở bảy ngày, giới hạn ba mươi ngày nếu chọn hạn riêng và có thể đóng. Học sinh dùng link để gửi một ảnh JPG/PNG hoặc PDF tối đa 10 MiB mà không cần đăng nhập hay mở phòng. Bài đi vào hàng chờ theo học sinh được chọn.
- Gia sư mở tệp gốc, nhập và duyệt nhận định thủ công. Thao tác lưu đồng thời cập nhật bài nộp, minh chứng, nhận định và audit. Nhận định có nguồn hợp lệ xuất hiện trong hồ sơ của đúng học sinh. Có thể mở trang nộp bài ở tab riêng để nộp hộ cho em đã chọn.
- Tham gia lớp và đồng ý dùng AI là hai hành vi riêng. Gia sư ghi nhận quyền AI đã được học sinh hoặc phụ huynh đồng ý trong hồ sơ. Việc thu hồi chặn tác vụ AI mới và chặn lưu kết quả đang chạy nếu quyền đã thay đổi.
- Tổng kết AI sử dụng đúng học sinh và các nhận định nguồn còn hiệu lực. Dữ liệu được lưu theo buổi, học sinh và trạng thái nháp/đã duyệt. Tổng kết chung cũ ở cấp buổi không được gán tự động vào hồ sơ cá nhân. Gia sư có thể tạo lại tổng kết theo nguồn hiện tại.
- Nạp học liệu mẫu chỉ thêm học liệu. Seed mẫu dùng định danh dành riêng cho fixture; tên hiển thị trùng không làm gộp hoặc xóa học sinh. Minh chứng trong fixture mang phiên bản nguồn để có thể duyệt.

## Demo

1. Mở [bản chạy local](http://127.0.0.1:3000/) và chọn **Demo Hoàng Nam**.
2. Vào **Lớp → Toán 9 · Ôn thi vào 10 → Soạn giáo án AI**. Trong **Thu bài ngoài phòng học**, chọn học sinh, nhập tên bài và bấm **Tạo link nộp bài**. Giữ phòng dạy chưa mở.
3. Chọn **Mở trang nộp bài** hoặc mở link ở một cửa sổ riêng. Chọn ảnh và bấm **Nộp bài**. Tải lại trang để thấy biên nhận.
4. Trở lại tab gia sư, bấm **Làm mới bài nộp → Xem bài và duyệt**. Đối chiếu ảnh, nhập nhận định và bấm **Duyệt nhận định**. Bấm **Mở hồ sơ học sinh** để xem nhận định tại **Tổng quan → Nhận định đã duyệt**.
5. Để xem trường hợp quyền AI tắt, giữ trạng thái AI chưa ghi nhận hoặc thu hồi trước khi nộp. Chức năng thu bài và duyệt thủ công vẫn dùng được.

## Bằng chứng

- Chạy local cùng các bước của workflow CI. Cài dependency từ lockfile, Prisma validate/generate, áp dụng 26 migration, kiểm tra ma trận kế hoạch, typecheck frontend/server, build frontend/server và các test tích hợp đều qua.
- Suite Node có 104 ca, 98 qua, 0 lỗi và 6 bỏ qua thuộc phạm vi nghiệm thu cũ. Ba ca mới kiểm nộp ngoài phòng với hai hồ sơ trùng tên, tham gia phòng không tự cấp quyền AI, và tạo/duyệt tổng kết theo đúng học sinh với nguồn hợp lệ.
- Kiểm thử Chromium từ điện thoại giả lập đến gia sư đạt, bao gồm phục hồi lỗi tải, biên nhận sau reload, hiển thị file gốc và xác nhận đúng hồ sơ. [Tài liệu và ảnh trước/sau](/home/quanan/AI-Teaching-Colpilot/docs/reviews/ui/2026-12-22-sprint-1-intake/review.md)
- Môi trường QA gồm PostgreSQL và MinIO cô lập. Demo sử dụng bộ dữ liệu riêng trên loopback. GitHub Actions đã được cấu hình chạy QA có DB/HTTP/Chromium khi code được đưa lên repo.

## Giới hạn đợt này

Mỗi bài giao nhận một tệp. Nếu học sinh tải lại trang trước khi hoàn tất, có thể phải chọn lại tệp. Giấy phép học liệu, môi trường HTTPS public, Google OAuth và provider thật, thiết bị vật lý và xác nhận UI bởi người dùng chưa nằm trong nghiệm thu local này.
