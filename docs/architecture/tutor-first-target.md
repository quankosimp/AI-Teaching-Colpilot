# AI Teaching Copilot — Kiến trúc đích cho gia sư

**Phạm vi đề xuất** là gia sư độc lập dạy định kỳ, bắt đầu với Toán 8–9 và dạy 1:1. Đích V1 là giúp gia sư hoàn thành một việc có giá trị trong buổi đầu và dùng kết quả đó khi chuẩn bị buổi sau. C4 được review tuần tự. C1 chốt đối tượng và trách nhiệm, C2 chốt ranh giới triển khai, C3 chốt module và C4 kiểm tra mô hình code/dữ liệu của vòng lặp.

**Mốc so sánh.** Bản Sprint 1 local đã kiểm chứng link nộp một ảnh/PDF ngoài phòng, gia sư xem tệp gốc, duyệt thủ công và lưu đúng hồ sơ. Các mục ghi **đề xuất** dưới đây thuộc kiến trúc đích. [C4 hiện trạng](/home/quanan/AI-Teaching-Colpilot/docs/architecture/c4-system-architecture.md) · [Bàn giao Sprint 1](/home/quanan/AI-Teaching-Colpilot/docs/planning/sprint-1-delivery.md)

## C1 — System Context

**Quyết định.** Gia sư là chủ workspace, người dùng chính và người duyệt nội dung. Học sinh là khách dùng link riêng theo bài. Phụ huynh nhận bản gia sư xem trước và chọn chia sẻ qua kênh đang dùng. Gia sư có thể giữ Zoom/Meet để gọi video. Vai trò của Copilot là duy trì hồ sơ học tập và công việc giữa các buổi.

```mermaid
flowchart TB
    T["Gia sư · Chủ workspace và người duyệt"]
    S["Học sinh · Khách dùng link theo bài"]
    P["Phụ huynh"]
    C["AI Teaching Copilot<br/>Giao bài → duyệt có nguồn → chuẩn bị buổi sau"]
    V["Zoom Meetings / Google Meet<br/>Cuộc gọi bên ngoài"]
    G["Google Identity"]
    A["OpenAI hoặc Gemini<br/>Có thể tắt"]
    T -->|Quản lý hồ sơ, giao bài, duyệt và soạn buổi sau| C
    S -->|Mở link, nộp bài, xem biên nhận| C
    T -.->|Chia sẻ bản tóm tắt đã xem lại| P
    T -.->|Dạy trực tuyến| V
    S -.->|Tham gia cuộc gọi ngoài| V
    C -->|Đăng nhập gia sư khi public| G
    C -.->|Dùng ngữ cảnh được phép để tạo nháp| A
```

**Lý do quay lại.** Trang chủ đưa gia sư đến bài cần xử lý. Sau khi duyệt, nhận định thuộc đúng hồ sơ và có thể chọn lại khi soạn buổi tiếp theo. Khi AI không khả dụng, học sinh vẫn nộp được bài và gia sư vẫn có thể duyệt, xem lịch sử và chọn nhận định bằng tay.

**Đo hành vi.** Kích hoạt khi gia sư duyệt được bài đầu có minh chứng. Duy trì khi cặp gia sư–học sinh đủ điều kiện có một nhận định hợp lệ được chọn và dùng trong hoạt động buổi sau. Theo dõi thời gian, số bước và tỷ lệ hoàn tất cùng mẫu số. Chấm ảnh tự động, cổng phụ huynh, ghi hình, trung tâm và video tích hợp được đánh giá ở các đợt riêng. Định vị dùng cùng Zoom/Meet đã có trong pitch. Phạm vi đề xuất đưa chấm ảnh AI ra sau khi có bằng chứng chất lượng dù pitch từng xếp tính năng này vào MVP. [Định vị trong pitch](/home/quanan/AI-Teaching-Colpilot/docs/pitch-deck.html:1548) · [Phạm vi MVP trong pitch](/home/quanan/AI-Teaching-Colpilot/docs/pitch-deck.html:2240)

**Phản biện cần chuyển xuống C3/C4.** Hiện nút tạo buổi sau xuất phát từ hồ sơ một em, nhưng yêu cầu không mang học sinh đích. Endpoint chọn danh sách em đang hoạt động và nhận định đủ điều kiện của buổi nguồn. Cần đặt rõ ngữ cảnh **Buổi riêng** hoặc **Buổi nhóm** trước khi kế thừa, rồi giới hạn nguồn theo danh sách đích. [Hành động hiện tại](/home/quanan/AI-Teaching-Colpilot/src/product/StudentJourney.tsx:139) · [Endpoint hiện tại](/home/quanan/AI-Teaching-Colpilot/server/routes/review.ts:1464)

## C2 — Container và triển khai đích

**Quyết định.** Giữ một SPA React và một ứng dụng Node.js/Express dạng modular monolith. Caddy phục vụ SPA, chuyển tiếp API cùng origin HTTPS và WebSocket khi bật phòng tích hợp. PostgreSQL giữ trạng thái bài giao, bài nộp, hồ sơ, audit và dữ liệu phục vụ hàng chờ. S3-compatible private bucket giữ tệp. API cấp URL ký ngắn hạn sau kiểm scope. Endpoint S3 cho trình duyệt có TLS và CORS theo app origin.

```mermaid
flowchart TB
    U["Trình duyệt · Gia sư và khách nộp bài"]
    G["Caddy · HTTPS cùng origin<br/>Phục vụ SPA, proxy API và WS tùy chọn"]
    subgraph I["Mạng ứng dụng"]
        direction TB
        N["Node.js / Express · Một tiến trình ban đầu<br/>REST, module nghiệp vụ, dọn file, outbox"]
        D[("PostgreSQL<br/>Nguồn trạng thái nghiệp vụ và audit")]
        N -->|Prisma và transaction| D
    end
    S[("Endpoint S3 HTTPS<br/>Bucket private theo môi trường")]
    O["Google Identity"]
    A["OpenAI hoặc Gemini"]
    U -->|HTTPS, WSS khi bật phòng| G
    G -->|Proxy| N
    U -->|PUT / GET với URL ký| S
    N -->|Kiểm, sao chép, dọn file qua S3 API| S
    N -->|Trao đổi OAuth| O
    N -.->|Adapter tùy chọn theo consent và rollout| A
```

- **Độ tin cậy của vòng nộp và duyệt.** Giao diện lấy biên nhận và hàng chờ từ API theo trạng thái đã lưu. Nếu đẩy sự kiện, sự kiện báo có thay đổi để tải lại. Bài nộp ngoài phòng không phụ thuộc live, Socket.IO hoặc điểm danh.
- **Tác vụ nền theo nhu cầu.** Tiếp tục dọn upload và phát outbox trong tiến trình hiện tại ở cohort nhỏ. Khi AI chậm đòi gọi ngoài request, dùng bảng job PostgreSQL có trạng thái, lease, giới hạn thử lại và kiểm consent trước khi lưu. Đo độ trễ và độ trễ hàng đợi để quyết định khi nào tách worker. Trước khi chạy nhiều Node replica cho realtime cần thiết kế lại quyền publish, fanout và replay.
- **Cổng public.** Tách OAuth client, DB, bucket và key giữa staging/production. Phát hành artifact theo commit xác định và migration một lần. Kiểm tra HTTPS, cookie/callback OAuth, upload ký từ thiết bị thật, TTL/thu hồi, hai workspace và khôi phục DB cùng tệp. Theo dõi lỗi nộp/duyệt, việc chờ quá hạn, tuổi outbox/job, AI latency/chi phí và dọn file lỗi. Request ID nối các bước, log loại trừ token và nội dung bài.
- **Mốc hiện tại.** Compose đang đóng gói local, Vercel rewrite còn placeholder và Socket.IO được gắn khi `app.listen`. Cấu hình staging/public phía trên là đề xuất, cần nghiệm thu riêng. [Runtime](/home/quanan/AI-Teaching-Colpilot/server/app.ts:81) · [Storage TLS](/home/quanan/AI-Teaching-Colpilot/server/routes/materials.ts:20) · [Compose local](/home/quanan/AI-Teaching-Colpilot/compose.docker.yml:80) · [Vercel](/home/quanan/AI-Teaching-Colpilot/vercel.json:4) · [Dọn upload](/home/quanan/AI-Teaching-Colpilot/server/cleanupUploads.ts:12)

## C3 — Module nghiệp vụ trong Node.js

Tách module theo công việc của gia sư. Mỗi module có một nguồn dữ liệu nghiệp vụ rõ ràng và dùng giao diện nội bộ để truy cập module khác. Các module chạy trong cùng một ứng dụng ở V1.

| Module | Hiện trạng cần cải thiện | Thiết kế đích |
|---|---|---|
| **Tài khoản và quyền** | Quyền gia sư, grant phòng, scope link nộp và consent ở các đường xử lý khác nhau. | Xác thực actor, policy gia sư theo workspace, capability theo bài cho khách, và consent riêng cho việc gọi AI. Luồng thủ công đi theo quyền nghiệp vụ của gia sư. |
| **Lớp và học sinh** | Lớp, lịch và hồ sơ đã có. Nhiều màn cùng tham gia chọn học sinh và giữ trạng thái. | Một hồ sơ theo ID làm điểm neo. Hàng chờ, màn duyệt và kế hoạch giữ tên, ID và ngữ cảnh buổi/lớp. Khi đổi em, tải lại theo khóa phạm vi và bỏ phản hồi cũ. |
| **Giao và nhận bài** | Sprint 1 đã có link riêng theo em và buổi, một file mỗi bài. Biểu mẫu hiện mở từ chuẩn bị hoặc sau buổi. | Có lối **Giao bài** từ Trang chủ/Lớp/Hồ sơ. Chọn đúng em và một buổi có sẵn hoặc buổi nháp. Link có hạn và thu hồi. Nộp vào cửa sổ nhận bài dù phòng đóng. Biên nhận lấy từ bài nộp đã chốt. |
| **Việc cần làm** | Dashboard tổng hợp số việc theo lớp và ưu tiên buổi đã kết thúc. Bài nộp ở buổi nháp có thể chưa nổi lên đây. | Read model từ AssignmentIntake, Submission, Claim và lịch. Ưu tiên bài chờ duyệt và buổi sắp tới. Mỗi mục mở đúng bài/em và giữ bộ lọc khi quay lại. Dùng HTTP để tải trạng thái. |
| **Duyệt và tiến độ** | Sprint 1 có nhận định có nguồn. Luồng sau buổi, nhận xét bài và tổng kết AI vẫn là các bề mặt khác nhau. | Một hành vi duyệt từ bài gốc. Gia sư xem, sửa, xác nhận lưu và thấy kết quả trong hồ sơ. Nhận định có phiên bản. Bản xem trước cho phụ huynh dùng nội dung đã duyệt của một em, gia sư chọn thời điểm chia sẻ. |
| **Chuẩn bị buổi sau** | Có lập kế hoạch và tạo buổi tiếp từ buổi trước. Từ hồ sơ cá nhân, yêu cầu hiện tại có thể sao chép ngữ cảnh nhóm. | Hỏi **Buổi riêng** hay **Buổi nhóm**, chọn người tham gia và nhận định cần kiểm tra lại. Xem bài gốc trước khi dùng. Hoạt động mới giữ nguồn và revision. Hiển thị khi nguồn đổi hoặc mất hiệu lực. |
| **Trợ lý AI** | Có adapter và nháp theo consent, gồm tổng kết theo em. | Đề xuất từ đúng scope và phiên bản nguồn đã lọc. Trả nháp để gia sư xác nhận. Có timeout, giới hạn ngân sách và cờ theo cohort. Duyệt tay, xem hồ sơ và dùng lại nhận định đều có đường đi thủ công. |

```mermaid
flowchart TB
    UI["Web gia sư và trang nộp bài"]
    subgraph NODE["Application server"]
        AUTH["Tài khoản và quyền"]
        STU["Lớp và học sinh"]
        IN["Giao và nhận bài"]
        Q["Việc cần làm · read model"]
        REV["Duyệt và tiến độ"]
        PLAN["Chuẩn bị buổi sau"]
        AI["Trợ lý AI · nháp"]
    end
    UI -->|Đăng nhập và quyền| AUTH
    UI -->|Giao và nộp| IN
    UI -->|Đọc hàng chờ| Q
    UI -->|Duyệt và mở hồ sơ| REV
    UI -->|Tạo kế hoạch theo phạm vi| PLAN
    IN -->|Kiểm tra chủ và học sinh thuộc buổi| STU
    Q -->|Đọc tình trạng bài và biên nhận| IN
    Q -->|Đọc trạng thái nhận định| REV
    REV -->|Đọc đúng bản bài nộp| IN
    PLAN -->|Kiểm scope và revision nguồn| REV
    AI -->|Kiểm consent| AUTH
    AI -->|Đọc nguồn được phép| REV
    AI -.->|Đề xuất để gia sư xác nhận| PLAN
```

**Hai điểm gãy cần xử lý trước.**

1. Hàng chờ phải nhìn thấy bài từ buổi nháp và từ người nộp ngoài phòng. Endpoint hiện tại tính số bài chờ từ các buổi đã xong. Với bài thu ngoài phòng đi qua cách chấm chung, trạng thái Submission có thể thành reviewed trước khi tạo Claim trong hồ sơ. Cần dẫn các bài này về cùng command duyệt. [Tổng hợp hiện tại](/home/quanan/AI-Teaching-Colpilot/server/routes/classes.ts:264) · [Chấm bài chung](/home/quanan/AI-Teaching-Colpilot/server/routes/classroom.ts:3504) · [Duyệt Sprint 1](/home/quanan/AI-Teaching-Colpilot/server/routes/assignmentIntake.ts:443)
2. Sau khi nguồn đổi, Claim có thể trở về pending, trong khi màn giao bài hiện dựa trên có claimId để hiển thị **Đã duyệt**. Hàng chờ cần trạng thái **Cần duyệt lại** và một lối xử lý rõ. Chuẩn bị buổi sau lấy dữ liệu theo người được chọn, không dùng lịch sử của hồ sơ khác đang được tải trong shell. [Đưa nhận định về pending](/home/quanan/AI-Teaching-Colpilot/server/reviseSourceEvidence.ts:88) · [Hiển thị hiện tại](/home/quanan/AI-Teaching-Colpilot/src/product/AssignmentPanel.tsx:168) · [Tải lịch sử](/home/quanan/AI-Teaching-Colpilot/src/product/OnlineApp.tsx:437) · [Chuẩn bị buổi](/home/quanan/AI-Teaching-Colpilot/src/product/LessonPreparation.tsx:66)

**Đường chia sẻ và dữ liệu.** Phụ huynh nhận nội dung đã duyệt do gia sư chọn chia sẻ. Bản xem trước cho phụ huynh và yêu cầu xuất dữ liệu của chủ thể dùng hai luồng quyền và audit khác nhau. Bản chia sẻ không mang link ký tới tệp gốc mặc định.

## C4 — Code và dữ liệu của vòng hai buổi

**Quyết định.** Dùng lại các model và nguồn có phiên bản. Thêm hoặc chuẩn hóa các command đúng phạm vi trước khi cân nhắc bảng mới. Sơ đồ C4 này mô tả trách nhiệm đích của các thành phần code, dùng tên Prisma hiện tại khi có thể.

```mermaid
flowchart TB
    A["AssignmentIntake<br/>sessionId, studentId, thời hạn, link"]
    U["UploadIntent<br/>uploadId, hash, file tạm"]
    S["Submission<br/>Biên nhận, studentId, version"]
    R["ReviewAssignment · Command<br/>Kiểm chủ, phạm vi và phiên bản"]
    E["Evidence / EvidenceRevision<br/>submissionId + sourceVersion"]
    C["Claim / ClaimRevision<br/>Đã duyệt hoặc cần duyệt lại"]
    Q["WorkQueue · Projection<br/>Trạng thái từ bài và nhận định"]
    N["PrepareNextSession · Command<br/>Buổi riêng / buổi nhóm + Claim refs"]
    P["Activity<br/>sourceClaimRefs + trạng thái hoàn thành"]
    A -->|Tạo intent theo bài| U
    U -->|Chốt một lần| S
    A -->|Tham chiếu biên nhận| S
    S -->|Đúng version đã xem| R
    R -->|Cập nhật trong transaction| E
    E -->|Nguồn cùng em và buổi| C
    S -->|Tình trạng nộp| Q
    C -->|Trạng thái và nguồn còn hiệu lực| Q
    C -->|Chọn claimId và revision| N
    N -->|Lưu gắn nguồn đúng scope| P
```

### Ràng buộc và hành vi cần nghiệm thu

| Điểm kiểm | Thiết kế đề xuất | Ca kiểm bắt buộc |
|---|---|---|
| **Trạng thái hàng chờ** | Chiếu **Chờ nộp**, **Cần duyệt**, **Đã duyệt**, **Đóng chưa nộp** từ bài giao, biên nhận và Claim hợp lệ. **Cần duyệt lại** là lý do của việc cần xử lý khi nguồn đổi. Hết hạn/đóng link giới hạn nộp, không làm biến mất bài đã nhận. | Bài buổi nháp xuất hiện. Link đóng sau khi nộp vẫn duyệt được. Sửa nguồn làm hàng chờ xuất hiện lại. |
| **Nộp và thử lại** | Giữ biên nhận theo bài + uploadId. Đọc lại biên nhận khi phản hồi bị mất. Tệp gốc đã xác minh ở key riêng. Thu hồi chặn cấp quyền mới và chốt bài. URL ký đã cấp còn hiệu lực đến TTL. | Hai lần gửi đồng thời chỉ có một biên nhận. Sai người, link thu hồi và quá hạn đều bị từ chối theo scope. Dọn tệp tạm giữ nguyên bản gốc. |
| **Duyệt đúng bản đã xem** | Command mang phiên bản Submission mà gia sư đã xem và revision Claim nếu duyệt lại. Dưới khóa buổi, kiểm owner, thành viên, bài và phiên bản rồi ghi feedback, minh chứng, Claim/revision, audit và outbox trong transaction. Duyệt lại cập nhật cùng Claim và lưu revision. Giữ khóa idempotency khi thử lại cùng yêu cầu, đổi khóa khi nội dung hoặc phiên bản đổi. | Hai em trùng tên, hai tab cùng duyệt, nguồn đổi khi gia sư đang nhập, phản hồi mất sau commit và duyệt lại sau sửa nguồn. Khi gặp xung đột phiên bản, giữ nội dung đã nhập và tải lại bản gốc để gia sư xác nhận. |
| **Giao nhầm người** | Giữ Submission từ link cá nhân gắn với học sinh và buổi của AssignmentIntake. Trong V1, chặn thao tác gán lại bài từ link cá nhân. Nếu giao nhầm, gia sư đóng link cũ và cấp link mới cho đúng em. Giữ lịch sử của bài cũ. | Gán bài đã nộp từ em A sang em B qua đường chấm chung bị chặn. Bài gốc và lịch sử của A vẫn tra cứu được. Link mới chỉ chốt bài cho B. |
| **Kế thừa đúng người** | Command nêu đích **Buổi riêng** hoặc **Buổi nhóm**, thành viên được chọn và danh sách claimId + revision. V1 mở thao tác buổi riêng trước. Kiểm nhận định và minh chứng đúng chủ, đúng tập học sinh và đúng revision khi lưu. Khi đọc kế hoạch, đánh dấu nguồn cần xem lại. | Từ hồ sơ em A, lập buổi riêng không lấy em B hoặc nhận định của B. Nhận định duyệt hợp lệ từ bài ngoài phòng trong buổi nháp vẫn dùng được. Có thể tạo kế hoạch thủ công khi chưa có nguồn. |
| **Hoàn tất và đo tái sử dụng** | Cho phép gia sư đánh dấu hoạt động đã thực hiện trong buổi học bên ngoài. Chỉ tính dùng lại khi một hoạt động thực sự hoàn thành và còn tham chiếu hợp lệ. Tách mốc nghiệp vụ này khỏi vòng đời Socket.IO. | Gia sư dạy trên Meet, hoàn thành hoạt động bằng tay, lịch sử ghi đúng một lần sử dụng lại. Tick AI, xem hoặc sao chép nháp không tính vào chỉ số. |
| **Quyền AI và chia sẻ** | AI kiểm consent khi bắt đầu và trước khi lưu. Thay đổi nguồn hoặc thu hồi consent làm bản nháp đang chạy mất hiệu lực. Hồ sơ hiển thị nhận định đã duyệt. Báo cáo chia sẻ chỉ lấy nội dung gia sư đã xem lại, theo đúng em. | AI tắt hoặc bị thu hồi giữa chừng vẫn nộp, duyệt tay và chuẩn bị được. Báo cáo loại ghi chú riêng, dữ liệu em khác và URL ký bài gốc. |

**Bằng chứng cần sửa trong code hiện tại.** Endpoint duyệt intake chưa nhận phiên bản gia sư đã xem và từ chối khi đã có claimId. Đường gán lại bài có thể đổi học sinh hoặc buổi trên Submission trong khi AssignmentIntake giữ thông tin cũ. Luồng tạo buổi sau yêu cầu buổi nguồn đã kết thúc nên bài duyệt hợp lệ trong buổi nháp chưa khép vòng. Có thể dùng lại idempotency và cơ chế lưu tệp gốc hiện có. Kiểm tra lại các ràng buộc học sinh, buổi và nguồn trong transaction. [Duyệt intake](/home/quanan/AI-Teaching-Colpilot/server/routes/assignmentIntake.ts:443) · [Gán lại bài](/home/quanan/AI-Teaching-Colpilot/server/routes/review.ts:649) · [Idempotency](/home/quanan/AI-Teaching-Colpilot/server/idempotency.ts:38) · [Khóa thử lại trên web](/home/quanan/AI-Teaching-Colpilot/src/product/AssignmentPanel.tsx:220) · [Upload và biên nhận](/home/quanan/AI-Teaching-Colpilot/server/routes/assignmentIntake.ts:339) · [Buổi kế tiếp](/home/quanan/AI-Teaching-Colpilot/server/routes/review.ts:1464) · [Nguồn đủ điều kiện](/home/quanan/AI-Teaching-Colpilot/server/eligibleClaims.ts:13) · [Đồng ý AI](/home/quanan/AI-Teaching-Colpilot/server/routes/studentSummaries.ts:150)

## Thứ tự đầu tư và cổng khóa phạm vi

| Thứ tự | Lát cắt | Bằng chứng sẵn sàng |
|---|---|---|
| **1. Từ bài nộp đến đúng hồ sơ** | Việc cần làm theo bài ngoài phòng. Đường duyệt có phiên bản, khả năng duyệt lại và điều hướng thẳng tới đúng em. | Ca trình duyệt từ bài ngoài phòng buổi nháp tới hồ sơ. Chạy với hai em trùng tên, lỗi mạng, nguồn đổi và hai tab. |
| **2. Từ hồ sơ đến buổi tiếp** | Tạo buổi riêng có scope rõ, dùng lại Claim đã duyệt, đánh dấu hoàn tất thủ công. Bản xem trước/copy cho phụ huynh. | Hai buổi với cùng em. Có ít nhất một hoạt động thực hiện từ nhận định đã duyệt, nguồn sai/lỗi thời bị phát hiện. |
| **3. Nghiệm thu cho gia sư bên ngoài** | Onboarding tài khoản trắng, HTTPS, OAuth, file thật, quyền dữ liệu, cảnh báo, backup và restore. AI tùy chọn có cờ và kiểm chất lượng riêng. | Pilot từ thiết bị thật, kiểm cô lập workspace và fallback khi AI lỗi. Tách số liệu hoàn tất buổi, thời gian duyệt, tái sử dụng, lỗi dữ liệu và chi phí. |

Giữ trạng thái public là **chưa nghiệm thu** cho đến khi có bằng chứng trên ứng viên staging. Kế hoạch chỉ thay đổi sơ đồ và thiết kế đích. [Trạng thái nghiệm thu hiện hành](/home/quanan/AI-Teaching-Colpilot/docs/planning/gates.json)
