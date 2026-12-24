# Backlog Sprint 2 — Khép vòng hai buổi cho gia sư 1:1

**Mục tiêu sprint.** Gia sư nhận, duyệt và dùng lại một nhận định có nguồn trong buổi riêng tiếp theo. Demo chạy với dữ liệu tổng hợp, AI tắt và công cụ gọi ngoài. Phạm vi được xếp theo [PRD](../PRD_AI_Teaching_Copilot_Pilot_1to1_v0.1.md) và [SRS v0.2](../SRS_AI_Teaching_Copilot_Pilot_1to1_v0.2.docx).

| Thứ tự | Ticket và người chủ trì | Phụ thuộc | Giao cuối ticket |
|---|---|---|---|
| 1 | **S2-01 · Cố định đường nộp ngoài phòng** · Tech Lead + QA · INTAKE 001 | Bằng chứng local Sprint 1 | Khóa hành vi hết hạn, thu hồi trước chốt, retry sau mất phản hồi và gửi đồng thời. Chạy happy path điện thoại trên ứng viên Sprint 2, kiểm hồi quy ghi trong phòng đã kết thúc. |
| 2 | **S2-02 · Việc cần làm theo nguồn còn hiệu lực** · Product Engineering + UI/UX · WORK 001 | S2-01 | Trang chủ đọc bài buổi nháp, có đủ bốn trạng thái và lý do Cần duyệt lại. Mở đúng bài/em. Queue đọc trạng thái nghiệp vụ từ Submission và Claim đủ điều kiện. |
| 3 | **S2-03 · Duyệt lại đúng phiên bản** · Backend + QA · REV 007 | S2-01, hợp đồng trạng thái S2-02 | Từ chối bản cũ, giữ nội dung gia sư đã nhập, hỗ trợ duyệt lại cùng Claim và chống ghi lặp. Chặn gán lại bài từ link cá nhân. Chạy ca cạnh tranh hai tab và sửa nguồn. |
| 4 | **S2-04 · Tạo buổi riêng cho đúng em** · Product Engineering + UI/UX · PLAN 006 | S2-03 | Cho chọn Claim đúng revision, kể cả từ bài đã duyệt trong buổi nháp. Có soạn tay, báo nguồn lỗi thời và đánh dấu hoạt động đã làm khi học ngoài phòng. |
| Song song | **S2-05 · Chốt và diễn tập quyền dữ liệu** · BA + người phụ trách dữ liệu + Backend · DATA 001 | S2-01 cho ca hồi quy | Chốt người xử lý, xác minh, SLA và thời hạn lưu cho từng loại dữ liệu. Chuẩn bị ca thu hồi consent giữa tác vụ, xuất/xóa hồ sơ tổng hợp và kiểm quyền đọc sau xử lý. |
| Song song | **S2-06 · Chuẩn bị ứng viên staging** · Tech Lead/Ops + QA · OPS 006 | Có thể dựng môi trường từ đầu sprint. Nghiệm thu sau S2-04, S2-05 và S2-QA | Chuẩn bị HTTPS, OAuth thật và kho tệp, đo API và diễn tập restore DB cùng tệp. Khóa SHA và môi trường thử. Nếu thiếu cấu hình hoặc bằng chứng thật, ghi rõ điều kiện chặn Pilot-1to1. |
| Xuyên suốt | **S2-UI · Thiết kế và xác minh luồng** · UI/UX | Chốt hợp đồng và trạng thái cùng các ticket liên quan | Làm rõ tên em, bài, việc kế tiếp và phiên bản nguồn. Mở được flow bằng bàn phím. Ghi ảnh trước/sau cùng điều kiện và chỉ định người xác minh theo AGENT.md. |
| Cuối sprint | **S2-QA · Demo và gói bằng chứng** · QA + PO | S2-01 đến S2-04, S2-UI | Chạy demo hai buổi, 8 kịch bản POS/NEG của bốn yêu cầu lõi và hồi quy bắt buộc. Ghi SHA, môi trường, ca lỗi, các ca chưa chạy và người xác minh. |
| Khi còn sức chứa | **S2-07 · Bản xem trước phụ huynh** · Product Engineering + QA · SHARE 001 | S2-03, S2-05 | Xem trước/sao chép nội dung một em. Kiểm riêng dữ liệu chưa duyệt, em khác, URL ký và nguồn vừa đổi. Giữ cờ tắt nếu chưa đạt. |

## Bàn giao demo

1. Tạo hai hồ sơ cùng tên khác ID, một buổi nháp và một bài riêng cho em A. Giữ AI tắt.
2. Nộp ảnh từ điện thoại, gián đoạn mạng sau khi server đã nhận và thử lại. Kiểm một biên nhận, một bài và mục đúng em trên Trang chủ.
3. Xem tệp gốc và nhập nhận định. Mô phỏng hai tab hoặc cập nhật nguồn. Xác nhận từ chối bản cũ, giữ nội dung đang soạn, duyệt lại đúng nguồn rồi mở hồ sơ em A.
4. Tạo buổi riêng từ hồ sơ A, chọn nhận định đã duyệt, kiểm roster và nguồn không mang ID em B. Đánh dấu hoạt động đã làm hai lần và đối chiếu chỉ ghi một lần sử dụng.
5. Thử đổi nguồn sau khi đã chuẩn bị buổi riêng và mở kế hoạch. Xác nhận có cảnh báo xem lại nguồn. QA lưu kết quả và kiểm thiết bị, bàn phím, nguồn tài liệu và trạng thái UI thích hợp.

**Hoàn tất Sprint 2:** Demo luồng lõi qua trên cùng ứng viên, các ca dương/âm có bằng chứng, kiểm CI bắt buộc qua và hồ sơ thay đổi UI có người xác minh. **Mời pilot dữ liệu thật:** PO quyết định riêng theo [Pilot-1to1](gates.json) sau xác nhận staging, xử lý quyền dữ liệu và vận hành. Hầu hết công việc staging có thể làm song song với luồng nghiệp vụ. SHARE 001 là phần bổ sung theo sức chứa.
