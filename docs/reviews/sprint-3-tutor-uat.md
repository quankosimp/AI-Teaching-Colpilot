# Sprint 3 · Nghiệm thu luồng hai buổi với gia sư 1:1

**Trạng thái: Chờ gia sư xác minh.** Buổi nghiệm thu dùng dữ liệu tổng hợp. Kết quả chạy cục bộ và OAuth giả lập là bằng chứng kỹ thuật. Bằng chứng để xét mời dùng dữ liệu thật cần gia sư, OAuth Google thật và thiết bị vật lý trên cùng SHA staging. [Kế hoạch Sprint 3](../planning/sprint-3-local.md) · [Cổng Pilot-1to1](../planning/gates.json)

## Chuẩn bị

- Người điều phối giữ 40–50 phút. Gia sư thao tác trên máy tính thật. QA đóng vai học sinh trên điện thoại thật, dùng phiên trình duyệt riêng và chỉ mở link nộp bài. Chuẩn bị một thử nghiệm đăng nhập gia sư trên điện thoại bằng phiên khác với phiên học sinh.
- Ops xác nhận SHA, HTTPS, `APP_MODE=staging` và `ENABLE_AI=false`. OAuth Web client đăng ký đúng `https://<staging-host>/`. Chuẩn bị một tài khoản Google được mời chưa có workspace, và một tài khoản Google ngoài danh sách mời. Nếu ứng dụng Google ở chế độ Testing, cấp quyền test Google cho cả hai để ca từ chối kiểm được quy tắc của Copilot. Gia sư tự thao tác trên trang Google.
- Sau khi xác nhận tài khoản trắng, gia sư hoặc QA tạo hai hồ sơ cùng tên **Học sinh UAT 9**, cùng khối 9 và môn Toán. Hồ sơ A có mục tiêu **Ôn căn thức**, hồ sơ B **Ôn đường tròn**. QA giữ hai mã hồ sơ để đối chiếu. Chuẩn bị lớp tổng hợp chứa cả hai hồ sơ cùng một buổi nguồn ở trạng thái **Nháp**. Ghi ký hiệu lượt vào tên bài để phân biệt.
- Chuẩn bị hai ảnh chụp tờ bài tập tự soạn, mỗi ảnh có một ký hiệu nhìn thấy trong ảnh như `UAT-HUONG-DAN` và `UAT-TU-LAM`. Dùng ảnh chứa bài toán và phần làm mẫu, bỏ tên người, khuôn mặt và thông tin liên hệ. Mỗi lượt dùng bài giao, ảnh, nhận định và hoạt động riêng.

## Đăng nhập và quyền truy cập

| Ca | Thao tác trên thiết bị thật | Điều kiện đạt | Kết quả, thiết bị và bằng chứng |
| --- | --- | --- | --- |
| AUTH-01 | Mở staging từ một phiên mới trên máy tính. Dùng bàn phím chọn **Đăng nhập bằng Google** và đăng nhập bằng tài khoản được mời. | Trang Google trả về đúng host HTTPS. Gia sư vào được workspace trắng và không thấy lựa chọn demo. Mở lại sau khi tải trang vẫn ở đúng workspace. | |
| AUTH-02 | Mở staging bằng phiên gia sư riêng trên điện thoại. Đăng nhập cùng tài khoản, mở một hồ sơ tổng hợp đã tạo trên máy tính, rồi chọn **Đăng xuất**. Tải lại, bấm Quay lại và thử mở lại trang gia sư trong phiên vừa đăng xuất. | Nhìn thấy đúng hồ sơ trước khi đăng xuất. Sau khi đăng xuất, phiên điện thoại về màn đăng nhập và nội dung gia sư không đọc lại được. | |
| AUTH-03 | Trong phiên sạch, đăng nhập Google bằng tài khoản ngoài danh sách mời. Nếu Google hiển thị bước xác nhận có nút hủy, chạy thêm một lượt hủy ở đó. | Copilot từ chối tài khoản ngoài danh sách, không mở workspace và cho quay lại lần đăng nhập mới. Nếu Google trả `access_denied`, trang báo lần đăng nhập đã dừng và xóa tham số OAuth khỏi URL. Nếu Google chặn ngay trước khi về app, ghi ca từ chối của Copilot là **Chưa kiểm**. | |

## Lượt có hướng dẫn

1. Từ **Lớp**, mở buổi nguồn nháp và tìm **Thu bài ngoài phòng học**. Chọn hồ sơ A theo mục tiêu **Ôn căn thức**, đặt tên bài có ký hiệu lượt rồi bấm **Tạo link nộp bài**. QA kiểm hai lựa chọn cùng tên có thông tin phân biệt và ghi hồ sơ đích trước khi mở link. Giữ phòng Copilot đóng.
2. QA mở link trên điện thoại, đối chiếu đúng tên bài, dùng bộ chọn ảnh của điện thoại và bấm **Nộp bài**. Chờ màn **Đã nộp bài**. Tải lại trang và đối chiếu biên nhận với lần đầu.
3. Gia sư vào **Trang chủ → Việc cần làm → Xem bài và duyệt**. Đối chiếu học sinh, tên bài, ký hiệu trong ảnh và phiên bản bài nộp. Viết một nhận định từ ảnh, chọn mức hỗ trợ và bấm **Duyệt nhận định**. Dùng **Mở hồ sơ học sinh** để kiểm nhận định ở đúng hồ sơ. Kiểm riêng rằng hồ sơ B không có bài hoặc nhận định của lượt này.
4. Từ hồ sơ A, mở **Lộ trình → Tạo buổi riêng**. Chọn nhận định vừa duyệt và lưu kế hoạch. Mở kế hoạch, đối chiếu học sinh và nguồn. Sau khi diễn tập một hoạt động học ngoài phòng, chọn **Đánh dấu đã thực hiện**. Mở lại hoặc tải lại kế hoạch để kiểm trạng thái **Đã thực hiện**. Nếu nút vẫn còn khả dụng trong tab thứ hai, lặp thao tác ở đó. QA/Ops có thể chạy lại lệnh hoàn tất hợp lệ trên dữ liệu tổng hợp để kiểm gửi lặp.
5. QA/Ops đọc audit theo workspace, buổi riêng và hoạt động. Cần đúng một dòng `activity.completed`, với `studentId` là hồ sơ A và `claimRefs` chứa đúng mã và phiên bản nhận định đã chọn. Kiểm số dòng sau thao tác lặp. [Đối chiếu tích hợp Sprint 2](../../tests/integration/sprint2-two-sessions.test.ts)

## Lượt gia sư tự thao tác

Giao mục tiêu cho gia sư bằng lời: “Giao bài mới cho em đang ôn đường tròn. Sau khi em nộp ảnh, lưu một nhận định vào hồ sơ, dùng nhận định đó cho một hoạt động ở buổi riêng tiếp theo và ghi hoạt động đã làm.” QA đóng vai học sinh và phản hồi sau khi đã nộp ảnh. Người điều phối quan sát và bấm giờ, chỉ đưa trợ giúp khi gia sư yêu cầu hoặc chạm điều kiện dừng. Ghi nguyên văn câu hỏi và gợi ý; câu hỏi về cách làm nhiệm vụ tính là cần trợ giúp. Đối chiếu hồ sơ B ở tất cả các bước và kiểm hồ sơ A không nhận thêm bài, nhận định hoặc hoạt động của lượt B.

## Tiêu chí và biên bản

| Tiêu chí bắt buộc | Điều kiện đạt | Hướng dẫn | Tự thao tác | Bằng chứng hoặc mã lỗi |
| --- | --- | --- | --- | --- |
| Đúng học sinh | Phân biệt được hai hồ sơ cùng tên. Link, bài, nhận định và buổi riêng đều thuộc mã hồ sơ đích. Hồ sơ đối chứng không đổi trong lượt. | | | |
| Nộp khi phòng đóng | Điện thoại nhận biên nhận ổn định sau khi tải lại. Gia sư mở được đúng ảnh gốc và chỉ có một bài nộp cho nhiệm vụ. | | | |
| Duyệt tay và truy nguồn | Nhận định và mức hỗ trợ lưu ở đúng hồ sơ. Buổi riêng chỉ có một học sinh và tham chiếu phiên bản nhận định đã chọn. | | | |
| Ghi một lần sử dụng | Trạng thái hoàn thành vẫn còn sau khi mở lại. Thao tác lặp không ghi thêm lần dùng. Audit đúng học sinh, nhận định và phiên bản. | | | |
| Tự hoàn thành | Gia sư hoàn thành lượt thứ hai từ giao bài đến kiểm trạng thái mà không cần nhắc bước. | | | |

Ghi **Đạt**, **Không đạt** hoặc **Chưa kiểm** cho từng ca. Với lượt có hướng dẫn, ghi cách trợ giúp thực tế. Tiêu chí tự hoàn thành được chấm ở lượt tự thao tác.

| Trường ghi nhận | Quan sát |
| --- | --- |
| SHA, ngày giờ và host staging | |
| Thiết bị, hệ điều hành, trình duyệt, kích thước màn hình và chế độ sáng/tối | |
| Người tham gia và vai trò, dùng bí danh nếu cần | |
| Mã hồ sơ A và B, mã bài/buổi/hoạt động, phiên bản nhận định theo lượt | |
| Thời gian từng lượt, bước bị kẹt và trợ giúp đã dùng | |
| Số lần ghi audit trước và sau thao tác lặp, mã yêu cầu liên quan | |
| Đường dẫn ảnh màn hình và ghi chú xác minh UI | |
| Sự cố, người xử lý và điều kiện chạy lại | |
| Kết luận UAT | |

Ảnh cần thấy màn đăng nhập/đăng xuất hoặc từ chối, biên nhận trên điện thoại, ảnh gốc trong màn duyệt, hồ sơ đích và hoạt động đã thực hiện. Khi bổ sung ảnh đối chiếu thay đổi UI, dùng cùng thiết bị hoặc viewport, trạng thái dữ liệu và chế độ sáng/tối. Ghi bước và URL đã che query chứa mã truy cập. Biên bản dùng mã tổng hợp và request ID; che địa chỉ Google, mã OAuth, cookie, link nộp, link tệp đã ký và thông tin đăng nhập trước khi chia sẻ. [Mô tả thay đổi đăng nhập](ui/2026-12-25-sprint-3-pilot-signin/review.md)

## Điều kiện dừng và xác nhận

Dừng ca và hoãn mời cohort nếu thấy ảnh hoặc nhận định sang sai học sinh/workspace, truy cập được tệp hay hồ sơ ngoài quyền, mất bài sau biên nhận, ghi lặp lần sử dụng hoặc lộ dữ liệu. Ghi thời điểm, bước, SHA và request ID đã lọc. Báo người phụ trách theo kênh nội bộ đã thống nhất, giữ bằng chứng đã che và chỉ chạy lại ca sau khi xử lý. Với lỗi thao tác khác, ghi bước, cách phục hồi đã dùng và kết quả để quyết định chạy lại.

| Vai trò | Họ tên, ngày và quyết định |
| --- | --- |
| Gia sư · xác minh giao diện và lượt tự thao tác | |
| QA · đối chiếu bước, thiết bị, bằng chứng và audit | |
| Tech Lead/Ops · xác nhận cùng SHA, HTTPS và OAuth thật | |
| Người phụ trách dữ liệu · xác nhận xử lý sự cố quyền hoặc dữ liệu nếu có | |
| Product Owner · chốt kết quả UAT và cập nhật cổng Pilot-1to1 | |

Chỉ ghi **UAT đạt** khi có kết quả cho mọi ca bắt buộc và gia sư xác minh trên đúng ứng viên staging. Quyết định mời dùng dữ liệu thật còn cần các bằng chứng quyền workspace, diễn tập xuất/xóa, tải và khôi phục DB cùng tệp theo cổng pilot. [PRD pilot](../PRD_AI_Teaching_Copilot_Pilot_1to1_v0.1.md) · [Cổng Pilot-1to1](../planning/gates.json)
