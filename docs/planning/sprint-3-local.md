# Sprint 3 — Diễn tập pilot gia sư 1:1 trên staging local

**Phạm vi đã chốt.** Chạy trên loopback với dữ liệu tổng hợp. Kiểm đường đi từ bài nộp ngoài phòng đến hoạt động của buổi riêng tiếp theo với AI tắt, đồng thời diễn tập xuất và xóa dữ liệu. Người dùng sẽ điều phối gia sư và cấu hình Google OAuth khi có VPS/domain. Quyết định mời dùng dữ liệu thật thuộc cổng [Pilot-1to1](gates.json).

## Môi trường và ứng viên

| Môi trường | Mục đích |
|---|---|
| **Staging local có ranh giới production** | HTTPS chứng chỉ local, APP_MODE=staging, danh sách email mời, private S3 qua TLS. Kiểm khởi động, đích redirect và từ chối đăng nhập demo. Dùng cấu hình OAuth tổng hợp để kiểm ranh giới. |
| **Staging local với dữ liệu mẫu** | Cùng mô hình Caddy, PostgreSQL và MinIO, cổng loopback cùng volume riêng. APP_MODE=test, xác thực fixture, AI tắt. Dùng để chạy trình duyệt hai buổi và kiểm API với dữ liệu tổng hợp. |

Ứng viên mang các bản sửa Sprint 2 đã qua lượt kiểm local thứ hai. Hai bản sửa đưa thao tác hoàn thành từ phòng học vào quy tắc nguồn cũ và cho gia sư chọn mức hỗ trợ khi duyệt. [Bàn giao Sprint 2](sprint-2-delivery.md)

## Diễn tập yêu cầu dữ liệu

Tạo yêu cầu bằng mã UUID của hồ sơ xử lý tổng hợp. API xuất yêu cầu gia sư sở hữu hồ sơ trong đúng workspace và chỉ mở khi cấu hình thử nghiệm bật. Tệp tải qua API với cùng mã yêu cầu. Kết quả thử tách biệt dữ liệu học sinh theo ID, kiểm người dùng ngoài workspace và kiểm metadata audit. Bản xuất tập trung vào hồ sơ và bài thuộc buổi riêng của học sinh. Đầu ra chia sẻ với phụ huynh thuộc luồng khác trong PRD.

Diễn tập xóa dùng DB và bucket mới, chụp đối chiếu trước/sau, xác minh đối tượng đã chọn và kiểm hồ sơ đối chứng. Ghi phần thực hiện với bản sao lưu và cách xử lý lần chạy lại trong biên bản diễn tập. Người phụ trách dữ liệu ký cách xác minh người yêu cầu, phạm vi, hạn phản hồi, thời hạn lưu và quy trình xử lý bản sao trước khi nhận dữ liệu thật.

## Nghiệm thu với gia sư

Gia sư được chỉ định thử bằng máy tính và điện thoại thật. Một lượt hướng dẫn dùng dữ liệu tổng hợp, sau đó gia sư tự tạo bài mới, nộp ngoài phòng, duyệt đúng hồ sơ và ghi một lần sử dụng nhận định ở buổi sau. Ghi thời gian, bước cần hỗ trợ, lỗi quan sát và xác nhận giao diện trên đúng SHA staging. Có sự cố sai hồ sơ, sai quyền hoặc mất bài thì hoãn mời cohort.

Khi có môi trường thật, tạo OAuth Web App và đăng ký callback đúng origin staging kèm dấu gạch cuối, theo dạng `https://<domain-staging>/`. Đặt client secret trong môi trường triển khai riêng. Allowlist dùng email Gmail hoặc Google Workspace đã được mời. Khi thu hồi quyền của gia sư đã có phiên, gỡ địa chỉ khỏi allowlist và vô hiệu hóa tài khoản ứng dụng. [Tài liệu redirect của Google](https://developers.google.com/identity/protocols/oauth2/web-server) · [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)

Sau khi kiểm tài khoản được mời và tài khoản ngoài danh sách, PO, QA, Tech Lead/Ops và người phụ trách dữ liệu quyết định theo cổng pilot. [PRD pilot](../PRD_AI_Teaching_Copilot_Pilot_1to1_v0.1.md) · [Màn đăng nhập](../reviews/ui/2026-12-25-sprint-3-pilot-signin/review.md)
