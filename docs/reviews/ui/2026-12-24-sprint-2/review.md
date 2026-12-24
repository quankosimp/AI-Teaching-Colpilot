# Review giao diện Sprint 2

**Trạng thái** · Chờ xác minh UI bởi gia sư được chỉ định. Ngày 24/12/2026, các vai PO, BA/QA và UI/UX đã đối chiếu hành trình và ảnh ở chế độ sáng bằng Chromium với dữ liệu tổng hợp. Đây là xác minh nội bộ bằng trình duyệt, gồm màn hình desktop 1440 × 900, Pixel 7 giả lập 412 × 839 CSS và một lần kiểm riêng màn hình gia sư 375 × 812.

**Mục tiêu.** Gia sư gặp bài cần xử lý ngay ở Trang chủ, xem đúng bản gốc, giữ nhận định đang nhập khi nguồn đổi và chọn nhận định cho đúng buổi riêng. Bộ ảnh trước/sau dùng hai môi trường tách riêng, cùng seed, cùng một cặp hồ sơ trùng tên và cùng phiếu bài tập tổng hợp. Bản trước là Sprint 1, bản sau là ứng viên Sprint 2.

| Màn hình và điểm kiểm | Trước | Sau |
|---|---|---|
| Trang nộp bài ngoài phòng · biên nhận sau khi tải lại | [Biên nhận](before-01-mobile-receipt.png) | [Biên nhận](after-01-mobile-receipt.png) |
| Trang chủ · bài nộp từ buổi nháp vào **Việc cần làm** | [Trang chủ](before-02-home.png) | [Trang chủ](after-02-home.png) |
| Hộp thoại duyệt · đúng bài, ảnh gốc, học sinh và phiên bản | [Duyệt từ buổi học](before-03-review.png) | [Duyệt từ hàng chờ](after-03-review.png) |
| Hồ sơ · nhận định đã duyệt của đúng học sinh | [Hồ sơ](before-04-profile.png) | [Hồ sơ](after-04-profile.png) |

Các màn mới có ảnh minh họa [xung đột khi nguồn đã đổi](after-05-review-conflict.png), [chọn nhận định cho buổi riêng](after-06-next-session.png), [hoạt động đã thực hiện](after-07-activity-completed.png) và [cảnh báo nguồn cũ](after-08-stale-plan.png). Luồng kiểm dùng Enter để mở hộp thoại từ hàng chờ. Escape trả tiêu điểm trong kiểm tra nội bộ. Bản nháp nhận định được giữ trong hộp thoại khi tải phiên bản mới sau xung đột. Rời màn hình kết thúc phiên soạn.

**Cách tái hiện.** Dùng [kịch bản Chromium hai buổi](../../../../tests/browser/product/sprint2-two-sessions.cjs) với API AI tắt. Bật `BROWSER_EVIDENCE_DIR` để xuất ảnh. QA kiểm nộp từ trình duyệt học sinh, mất phản hồi, duyệt và duyệt lại, buổi riêng đúng ID, nguồn còn hiệu lực và đánh dấu thực hiện. Người xác minh pilot kiểm lại với thiết bị thật và ghi tên, ngày, kết quả trước khi qua cổng [Pilot-1to1](../../../planning/gates.json).
