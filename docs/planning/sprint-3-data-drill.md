# DATA 001 · Diễn tập xuất và xóa dữ liệu tổng hợp

**Kết quả local:** Đã thử qua HTTP với PostgreSQL và MinIO cục bộ. Ca phục hồi phục dựng bản sao PostgreSQL trước khi xóa cùng tệp đã sao chép, rồi chạy lại thao tác xóa trong môi trường cách ly. Nghiệm thu Pilot-1to1 cần người phụ trách dữ liệu duyệt quy trình và kiểm trên SHA staging được chỉ định.

## Tiếp nhận và xác minh

1. Trong diễn tập, QA tạo một yêu cầu tổng hợp và cấp `requestRef` dạng UUID. Người xử lý đối chiếu gia sư, workspace và UUID hồ sơ trước khi thực hiện. Cùng tên có thể thuộc nhiều hồ sơ.
2. Gia sư sở hữu hồ sơ đăng nhập và thực hiện thao tác xuất. Hệ thống kiểm phiên, gia sư, workspace và học sinh. UUID tham chiếu liên kết với yêu cầu đã được đối chiếu bên ngoài ứng dụng. Nhóm dữ liệu cần xác nhận kênh tiếp nhận, cách chứng minh quyền của người yêu cầu, cách bàn giao an toàn và người xử lý được ủy quyền trước khi dùng dữ liệu thật.
3. Ghi kết quả theo UUID yêu cầu và `X-Request-Id`. Audit của lần xuất lưu người thao tác, workspace, UUID hồ sơ, thời điểm, UUID yêu cầu, UUID và phiên bản tệp trong lần xuất. Audit truy cập tệp ghi lần yêu cầu đọc. Nội dung gói và tệp đi qua HTTP đến gia sư đã xác thực.

## Cách xuất hồ sơ tổng hợp

Khởi động ứng dụng trên môi trường thử với `ENABLE_STUDENT_DATA_EXPORT=true`. Mặc định tuyến xuất đóng. Chế độ production luôn đóng trong bản Sprint 3.

| Thao tác | API | Đầu vào và kết quả |
| --- | --- | --- |
| Chuẩn bị JSON | `POST /api/v1/students/:studentId/data-export` | Phiên gia sư, `Origin` hợp lệ, `Idempotency-Key` và JSON `{"requestRef":"<UUID>"}`. Phản hồi JSON có `exportId`, `filesExpireAt` và danh mục bài nộp. |
| Tải nội dung bài nộp | `GET /api/v1/students/:studentId/data-export/files/:submissionId` | Phiên của cùng gia sư, `X-Data-Request-Ref` và `X-Data-Export-Id` của lần xuất. Tệp được truyền trực tiếp qua API với `Cache-Control: no-store` trong cửa sổ 10 phút. |

JSON v1 gồm thông tin hồ sơ, trạng thái lưu trữ, mốc consent AI hiện có, danh sách buổi chỉ có học sinh đó, bài giao, bài nộp, phản hồi cuối và nhận định đã duyệt với nguồn còn hiệu lực. Phạm vi cần xét riêng gồm ghi chú nội bộ, dữ liệu buổi nhiều học sinh, prompt và nháp AI, lịch sử sửa, nội dung bảng và chat, dữ liệu nhà cung cấp, bản sao lưu và bản đã chia sẻ. Đây là phạm vi xuất cho ca thử 1:1. Trước khi bàn giao cho người yêu cầu, người xử lý cần kiểm văn bản tự do và nội dung do người dùng tải lên để tránh lẫn thông tin người khác.

Gửi lại cùng khóa và cùng body trả lại `exportId` ban đầu, đọc dữ liệu JSON hiện tại và chỉ cho tải những tệp còn đúng phiên bản đã ghi trong lần xuất đầu. Thay đổi mã yêu cầu với cùng khóa trả lỗi xung đột. Khi tệp đổi phiên bản hoặc cửa sổ tải hết hạn, chuẩn bị lần xuất mới với khóa mới.

## Diễn tập xóa và khôi phục

Kiểm thử tạo hai học sinh trùng tên trong một workspace và một học sinh trong workspace khác. Các fixture có bài đã duyệt, bản sửa nhận định và minh chứng, nháp AI, quyền vào phòng và tệp staged/verified. Chạy trên hai cơ sở dữ liệu và hai bucket mới có tên ngẫu nhiên, định tuyến loopback. Chỉ fixture do kiểm thử tạo được đưa vào phạm vi xóa.

1. Lưu trữ hồ sơ qua thao tác hiện có. Hồ sơ có trạng thái `archived` và vẫn xuất được. URL ký của bài nộp vẫn trả tệp.
2. Chụp bản sao `pg_dump` và byte object. Kiểm trigger đang bảo vệ `ClaimRevision` và `EvidenceRevision`. Chạy xóa ở DB thử với quyền chủ DB. Trong transaction của fixture, tạm dừng đúng hai trigger lịch sử sửa và khôi phục cả hai trước khi commit. Trigger audit giữ hoạt động. Khả năng xóa hồ sơ sản phẩm cần thiết kế phân quyền bảo trì và xử lý thêm trigger của `BoardAttempt`, khóa ngoại audit theo buổi, log và tham chiếu trong trường JSON.
3. Dừng mô phỏng sau commit DB để kiểm retry. API theo hồ sơ trả `404` trong khi URL ký đã phát hành vẫn đọc được object. Chạy lại xóa DB và xóa cả tệp staged lẫn verified từ danh mục đã lập trước khi xóa. Xác minh object và URL ký đều trả `404`, hồ sơ trùng tên và bài của họ vẫn còn. Sau đó ghi audit hoàn thành với mã yêu cầu và số tệp đã kiểm.
4. Phục hồi bản sao vào DB và bucket cách ly. Hồ sơ đã xóa, nhận định và tệp xuất hiện trong bản phục hồi cũ. Áp dụng lại thao tác xóa theo danh mục fixture, xác minh hồ sơ và tệp biến mất trong bản phục hồi còn hai hồ sơ giữ nguyên. Danh mục trong diễn tập sống trong tiến trình kiểm thử. Quy trình vận hành cần sổ theo dõi xóa bền vững nằm ngoài các bản sao có thể phục hồi, và phải đối soát sổ đó trước khi mở lại truy cập.

Xóa dữ liệu thật vẫn cần quyết định về kênh tiếp nhận, người chịu trách nhiệm và xác minh, thời hạn phản hồi, thời hạn lưu theo loại dữ liệu và cách xử lý bản sao. Trước khi chấp thuận purge, cần kiểm thêm object có version hoặc khóa lưu giữ, URL PUT còn hiệu lực có thể tạo lại staged object, các bản đã tải xuống, dữ liệu nhà cung cấp và dữ liệu có nhiều chủ thể trong buổi nhóm. Kết quả hiện tại áp dụng cho bucket thử không bật versioning và các bản sao nằm trong môi trường local.

## Kiểm lại

Khởi động PostgreSQL và MinIO local theo `compose.local.yml`, sau đó dùng tên container PostgreSQL thực tế. Với dự án Compose `copilot-sprint2`, chạy:

```bash
RUN_STUDENT_DATA_DRILL=1 \
DATA_DRILL_POSTGRES_CONTAINER=copilot-sprint2-postgres-1 \
node --import tsx --test tests/integration/student-data-drill.test.ts
```

Suite dùng mặc định PostgreSQL `127.0.0.1:55432` (kết nối quản trị tới `/postgres`) và MinIO `127.0.0.1:59000`. Có thể đặt `DATA_DRILL_DATABASE_URL`, `DATA_DRILL_MINIO_PORT`, `DATA_DRILL_MINIO_ACCESS_KEY` và `DATA_DRILL_MINIO_SECRET_KEY` cho tài nguyên loopback thử khác. Script yêu cầu container PostgreSQL ánh xạ đúng cổng loopback và quyền tạo DB/bucket mới. Khi hoàn thành, script dọn tài nguyên thử riêng mà nó đã tạo. Dòng TAP `ok` kèm ba dòng chẩn đoán xác nhận ca quyền, lỗi giữa hai kho, và phục hồi bản sao trước xóa.
