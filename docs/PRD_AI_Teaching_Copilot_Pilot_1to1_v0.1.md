# PRD v0.1 — AI Teaching Copilot cho gia sư 1:1

**Trạng thái:** Phạm vi pilot đã chốt. Mở pilot dữ liệu thật sau quyết định ở cổng Pilot-1to1. **Chủ tài liệu:** Product Owner.

## Vấn đề và mục tiêu

Gia sư dạy định kỳ phải tìm bài nộp trong nhiều kênh, nhớ nhận xét của từng em và chuyển nhận xét thành bài luyện buổi sau. Copilot đưa các bước đó vào một vòng làm việc có thể truy nguồn. Gia sư tiếp tục gọi video qua Zoom/Meet và quyết định nội dung nào được lưu vào hồ sơ.

**Người dùng chính** là gia sư độc lập dạy Toán 8–9 tại Việt Nam, ưu tiên học 1:1 và theo dõi cùng một em qua nhiều buổi. Học sinh dùng link bài cá nhân trên điện thoại. Phụ huynh nhận nội dung gia sư chủ động gửi qua kênh hiện có khi tính năng chia sẻ được bật.

## Hành trình pilot

1. Gia sư đăng nhập Google từ tài khoản mới, tạo hồ sơ một em và lịch buổi học. Gia sư tạo link theo bài và biết hạn nộp trước khi gửi.
2. Học sinh mở link cá nhân, chọn một ảnh hoặc PDF và nhận biên nhận, kể cả khi phòng Copilot đóng. Màn nộp chỉ yêu cầu thông tin cần cho bài và hiển thị hướng dẫn nếu link hết hiệu lực.
3. Gia sư thấy bài trong **Việc cần làm**, mở bản gốc, nhập và duyệt nhận định. Hồ sơ hiển thị đúng em và nguồn. Khi nguồn sửa, bài quay về hàng cần duyệt lại.
4. Từ hồ sơ, gia sư tạo **Buổi riêng**, chọn nhận định còn hiệu lực và gắn vào hoạt động kiểm tra lại. Sau buổi dạy qua công cụ gọi ngoài, gia sư đánh dấu đã thực hiện.
5. Nếu tính năng chia sẻ được bật, gia sư xem trước bản tóm tắt của một em rồi tự sao chép để gửi phụ huynh.

## Phạm vi phát hành

| ID PRD | Năng lực | Mức pilot | ID SRS v0.2 |
|---|---|---|---|
| **PILOT-01** | Giao bài theo em và nhận bài bằng link độc lập phòng | **Must** | INTAKE 001 |
| **PILOT-02** | Trang chủ hiển thị việc cần làm và đúng ngữ cảnh | **Must** | WORK 001 |
| **PILOT-03** | Duyệt tay, duyệt lại đúng bài và phiên bản, lưu đúng hồ sơ | **Must** | REV 007 |
| **PILOT-04** | Tạo buổi riêng, kế thừa nhận định và ghi nhận hoạt động đã làm | **Must** | PLAN 006 |
| **PILOT-05** | Xem trước và sao chép bản tóm tắt cho phụ huynh | **Should** · Bật sau ca kiểm quyền | SHARE 001 |
| **PILOT-06** | Quyền theo workspace và link, consent AI riêng, hỗ trợ xuất/xóa | **Must** | DATA 001 |
| **PILOT-07** | Tài khoản trắng và OAuth thật, HTTPS, thiết bị thật, phục hồi dữ liệu | **Must** | OPS 006 |

**Cohort AI.** Mặc định dùng được toàn bộ vòng hai buổi với AI tắt. Nháp AI chỉ mở cho nhóm có consent sau khi qua kiểm nguồn, kiểm lỗi provider và chất lượng. Chấm ảnh theo rubric là thử nghiệm riêng. Phòng video tích hợp, nhóm nhiều học sinh, ghi hình, cổng phụ huynh, trung tâm và thanh toán tự phục vụ thuộc các đợt mở rộng với cổng nghiệm thu riêng.

## Đo kết quả

Tuyển theo lời mời **5–8 gia sư**, theo dõi tối thiểu **ba buổi với cùng học sinh**. Báo cáo số người/cặp, trình tự các bước và sự cố bên cạnh tỷ lệ. Xác định cặp đủ điều kiện trước khi đọc kết quả và báo cáo riêng các cặp hủy hoặc còn thiếu thời gian quan sát.

| Chỉ số | Định nghĩa |
|---|---|
| **Kích hoạt trong 7 ngày** | Gia sư duyệt bài đầu tiên có nguồn của học sinh thật trong bảy ngày từ lần đăng nhập đầu, chia cho số gia sư đã đăng nhập có đủ bảy ngày quan sát. Ghi thêm số mời, số đến và số cần hỗ trợ. |
| **Dùng lại ở buổi 2–3** | Cặp gia sư–học sinh thực hiện ít nhất một hoạt động có tham chiếu nhận định đã duyệt, đúng em và còn hiệu lực tại thời điểm ghi nhận, chia cho số cặp có nhận định hợp lệ từ buổi 1 và có lịch học tiếp trong kỳ quan sát. Đếm mỗi cặp một lần. Ngưỡng định hướng ban đầu **≥50%**. |
| **Thời gian và khả năng tự dùng** | Đo trung vị thời gian chấm và chuẩn bị so với bài tương đương theo cách đang dùng. Báo cáo tỷ lệ nộp được từ điện thoại và tự duyệt từ tài khoản trắng, kèm số người thử, số lần gián đoạn và bước họ cần hỗ trợ. |
| **Chất lượng, chi phí và trả phí** | Ghi sự cố sai hồ sơ, sai nguồn, xử lý ngoài consent và thời gian hỗ trợ. Nếu thử AI, đo giữ nguyên, sửa nhẹ, sửa nội dung, bỏ và chi phí theo bài. Nếu thử thu phí sau pilot, đo lượt báo giá, trả tiền và gia hạn theo cohort. |

## Cổng ra quyết định

| Cổng | Bằng chứng và người quyết định |
|---|---|
| **Demo Sprint 2** | QA tái hiện vòng hai buổi với dữ liệu tổng hợp, AI tắt, hai em trùng tên, mất mạng sau khi gửi, sửa nguồn và hai tab duyệt. PO duyệt hành vi, QA lưu ứng viên và bằng chứng. |
| **Pilot-1to1 · Mời dùng dữ liệu thật** | Một SHA trên staging có đủ sáu Must, luồng đăng nhập tới buổi sau hoạt động trên thiết bị thật, qua ca quyền hai workspace, khôi phục DB cùng tệp và diễn tập quyền dữ liệu. Có người xác minh UI và hỗ trợ pilot. PO, QA, Tech Lead/Ops và người phụ trách dữ liệu xác nhận. Tính năng Should giữ tắt đến khi qua kiểm quyền. |
| **Kết thúc pilot** | PO xem kết quả kích hoạt, dùng lại, thao tác và lỗi để quyết định sửa luồng, lặp cohort hay mở thử thương mại. Sự cố sai học sinh, mất dữ liệu hoặc xử lý ngoài consent chặn mở rộng cho đến khi đã xử lý và kiểm lại. |

G5 tiếp tục là cổng baseline v0.1 cho sản phẩm lớp học tích hợp. Tài liệu điều hành pilot gồm [SRS v0.2](SRS_AI_Teaching_Copilot_Pilot_1to1_v0.2.docx), [ma trận truy vết](planning/srs-traceability.csv), [backlog Sprint 2](planning/sprint-2-backlog.md) và [cổng nghiệm thu](planning/gates.json). Bằng chứng [Sprint 1](planning/sprint-1-delivery.md) xác nhận local đến bước nhận định trong đúng hồ sơ.
