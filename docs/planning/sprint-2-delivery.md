# Sprint 2 — Từ bài nộp đến buổi riêng tiếp theo

**Phạm vi giao.** S2-01 đến S2-04 khép vòng hai buổi với AI tắt trên dữ liệu tổng hợp. Gia sư mở bài cần duyệt từ Trang chủ, đối chiếu bản gốc rồi lưu đúng hồ sơ. Sau đó gia sư chọn nhận định còn hiệu lực khi tạo buổi riêng và đánh dấu hoạt động đã thực hiện khi dạy qua công cụ gọi ngoài. [Backlog Sprint 2](sprint-2-backlog.md)

## Dùng thử luồng hai buổi

1. Mở bản demo local bằng tài khoản **Demo Hoàng Nam**. Từ **Lớp**, chọn buổi nháp để **Thu bài ngoài phòng học** và giao riêng cho một em.
2. Mở link bằng trình duyệt học sinh, chọn ảnh hoặc PDF rồi nộp. Học sinh thấy biên nhận sau khi bài đã chốt. Thử lại sau lỗi mạng dùng lại lần tải nếu server đã nhận. Khi link hết hiệu lực, học sinh xin link mới từ gia sư.
3. Ở **Trang chủ → Việc cần làm**, chọn **Xem bài và duyệt** để mở đúng em, bài và bản gốc. Nếu nguồn đổi, bài trở về hàng chờ. Khi nguồn đổi trong lúc đang nhập, dùng **Tải phiên bản mới**. Nội dung đã nhập được giữ để gia sư đối chiếu và xác nhận lại.
4. Chọn **Mở hồ sơ học sinh → Tạo buổi riêng**, chọn nhận định đã duyệt và lưu. Màn kế hoạch có hoạt động truy về phiên bản nhận định đã chọn. Gia sư có thể thêm hoạt động soạn tay khi thiếu nguồn.
5. Sau buổi dạy ngoài phòng, chọn **Đánh dấu đã thực hiện**. Một hoạt động được tính một lần. Nếu nguồn đổi, kế hoạch hiển thị trạng thái cần kiểm tra lại.

Buổi riêng mặc định là bản nháp sau bảy ngày, lúc 18:00 và dài 60 phút. Lệnh hoàn tất riêng áp dụng cho buổi một học sinh ngoài trạng thái `live`.

## Kiểm thử và cổng nghiệm thu

- Lần chạy trên checkout cô lập dùng Node 22 và cơ sở dữ liệu QA mới. Cài lockfile ở chế độ strict, Prisma validate/generate, 26 migration, kiểm ma trận, typecheck frontend/server và build đều đạt. Suite Node có **106 qua, 0 lỗi, 6 bỏ qua** trên 112 ca. Chromium Sprint 1 và Sprint 2 đều qua. [Ảnh trước/sau và kết quả xác minh UI](../reviews/ui/2026-12-24-sprint-2/review.md)
- Workflow chạy các bước kiểm kiểu, ma trận, tích hợp, bản dựng và Chromium. Kịch bản hai buổi xác nhận cấu hình máy chủ `ENABLE_AI=false`. Kịch bản dùng hai học sinh trùng tên, mô phỏng server đã chốt bài nhưng mất phản hồi, sửa nguồn liên tiếp khi đang duyệt, và kiểm lại phiên bản sau khi hoạt động đã hoàn tất. [Workflow](../../.github/workflows/test.yml) · [Kịch bản Chromium](../../tests/browser/product/sprint2-two-sessions.cjs) · [Ca HTTP](../../tests/integration/sprint2-two-sessions.test.ts)
- Các ca quy định consent gồm từ chối hoặc thu hồi khi tác vụ AI đang chạy. Quy trình xuất/xóa dữ liệu thật cần người phụ trách xác nhận danh tính người yêu cầu, thời hạn lưu và SLA trước khi diễn tập. [Kiểm consent trong tác vụ](../../tests/unit/product/ai.test.ts) · [DATA 001](srs-pilot-v0.2.json)
- Khôi phục tổng hợp kiểm một bài với PostgreSQL và kho đối tượng riêng. Cổng staging còn cần OAuth thật, TLS, thiết bị vật lý, đo tải theo hồ sơ pilot, diễn tập quyền dữ liệu, restore cùng tệp và người xác minh UI. Bản xem trước phụ huynh vẫn theo ưu tiên Should của backlog. [Pilot-1to1](gates.json)
