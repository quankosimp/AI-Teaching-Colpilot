# Staging tổng hợp cho Pilot 1:1

Compose staging đóng gói API và SPA từ cùng một checkout, gắn SHA đầy đủ lên hai image và duy trì volume PostgreSQL, cấu hình và chứng chỉ Caddy. Chỉ Caddy mở cổng host. API yêu cầu HTTPS cho origin và cả hai endpoint S3, tắt AI, tắt seed và dùng cấu hình Google Pilot. `/api/v1/health` kiểm tra PostgreSQL và bucket. Caddy ghi mã yêu cầu, HTTP status và thời lượng. Trường request và response headers được bỏ khỏi access log để giữ token, URL và cookie ngoài nhật ký.

## Chạy trên máy cục bộ

Yêu cầu Docker Compose 2.24.4 trở lên, Bash, OpenSSL và Node 22 nếu chạy kiểm thử trình duyệt. Hai môi trường cần tên project, thư mục và cổng riêng. Mỗi lệnh khởi tạo tạo thêm CA kiểm thử có thời hạn bảy ngày. Chạy tại root của checkout ứng viên sạch.

```bash
revision=$(git rev-parse HEAD)
state=$(mktemp -d)
scripts/staging-local-init.sh "$state/secure" 18443 "$revision"
scripts/staging-local-init.sh "$state/fixtures" 18444 "$revision"

secure=(docker compose -p pilot-secure --env-file "$state/secure/staging.env" \
  -f compose.staging.yml -f compose.staging.local.yml)
fixtures=(docker compose -p pilot-fixtures --env-file "$state/fixtures/staging.env" \
  -f compose.staging.yml -f compose.staging.local.yml -f compose.staging.fixtures.yml)
"${secure[@]}" build
"${secure[@]}" up --no-build -d --wait
"${fixtures[@]}" up --no-build -d --wait
"${fixtures[@]}" exec -T api ./node_modules/.bin/tsx server/seed.ts
```

- `https://localhost:18443` giữ `APP_MODE=staging` để kiểm tra Caddy, health, TLS, storage và việc từ chối mock. Cấu hình Google chỉ dùng để kiểm tra cấu trúc chuyển hướng tại API. Dừng kiểm tra trước khi mở trang Google.
- `https://localhost:18444` chạy riêng với `APP_MODE=test`, tài khoản demo và cờ xuất hồ sơ bật để kiểm tra bằng dữ liệu tổng hợp. Dùng **Demo Hoàng Nam** và **Demo Mai An** để kiểm hai workspace. Port chỉ được bind vào `127.0.0.1`.
- Kiểm tra CA và health bằng `curl --cacert "$state/secure/tls/ca.pem" -fsS https://localhost:18443/api/v1/health`. Mong đợi `database` và `storage` là `ready`, `ai.enabled` là `false` và có header `X-Request-Id`. Với tài khoản tổng hợp, kiểm tra tải ảnh hoặc PDF qua URL S3 đã ký và `403` khi bỏ chữ ký khỏi cùng URL.
- Cho kiểm thử Playwright, đặt `NODE_EXTRA_CA_CERTS` trỏ vào `tls/ca.pem` của profile fixtures. Dùng Chromium tin cậy CA đó, hoặc truyền dấu vân tay khóa công khai của leaf vào `BROWSER_LOCAL_TLS_SPKI`. `BROWSER_BASE_URL=https://localhost:18444` chạy kịch bản `tests/browser/product/sprint2-two-sessions.cjs` với AI tắt.

```bash
export NODE_EXTRA_CA_CERTS="$state/fixtures/tls/ca.pem"
export BROWSER_LOCAL_TLS_SPKI=$(openssl x509 -in "$state/fixtures/tls/leaf.pem" -pubkey -noout \
  | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl base64 -A)
BROWSER_BASE_URL=https://localhost:18444 node tests/browser/product/sprint2-two-sessions.cjs
```

Dùng profile cục bộ với dữ liệu tổng hợp. Cổng loopback cho phép Chromium mô phỏng điện thoại trên cùng máy. Diễn tập ở đây tách riêng khỏi nghiệm thu Google OAuth thật, TLS công khai và thiết bị vật lý.

## Chạy trên host staging đã được duyệt

1. Chọn một checkout sạch tại SHA ứng viên. Chuẩn bị DNS, cổng `80` và `443`, dung lượng cho PostgreSQL cùng các volume và một bucket S3 riêng. Bucket giới hạn quyền ghi cho ứng dụng. Cấu hình CORS cho đúng origin ứng dụng với `PUT`, `GET` và `HEAD`. Cả hai endpoint phải dùng chứng chỉ TLS tin cậy. Kiểm tra tắt anonymous access ở bucket và ở endpoint public cho phép trình duyệt dùng URL ký.
2. Tạo file env riêng bên ngoài checkout từ `deploy/staging.env.example`. Đặt mật khẩu PostgreSQL dạng hex để dùng trực tiếp trong URL, JWT secret ngẫu nhiên và thông tin Google web OAuth cùng allowlist. Google đăng ký URI chuyển hướng đúng `https://<STAGING_HOST>/`.
3. Dùng `docker compose -p pilot-staging --env-file "$env" -f compose.staging.yml config --quiet`, sau đó `build` và `up --no-build -d --wait` với cùng các tham số. Chạy health qua hostname HTTPS đã đăng ký, xác minh checksum image và ghi SHA vào biên bản phục hồi và kiểm thử.

## Backup và khôi phục cùng dữ liệu và tệp

Dùng một người điều phối cửa sổ bảo trì. Tạm ngừng ghi vào cơ sở dữ liệu và bucket từ các tác vụ bên ngoài ứng dụng. Công cụ dừng API nguồn trong lúc dump và tải bản sao bucket riêng, kiểm tra các khóa bài nộp và học liệu đã hoàn tất rồi mở lại API. URL tải trực tiếp đã ký có thể tồn tại trong cửa sổ bảo trì. Các URL này ghi vào khóa tạm, còn khóa đã chốt mà PostgreSQL tham chiếu do máy chủ ghi.

```bash
scripts/staging-backup-restore.sh backup pilot-fixtures "$state/fixtures/staging.env" "$state/archive" fixtures-local
scripts/staging-local-init.sh "$state/recovered" 18445 "$revision"
recovered=(docker compose -p pilot-recovered --env-file "$state/recovered/staging.env" \
  -f compose.staging.yml -f compose.staging.local.yml -f compose.staging.fixtures.yml)
"${recovered[@]}" up --no-build -d --wait postgres gateway minio
"${recovered[@]}" run -T --rm --no-deps minio-init
scripts/staging-backup-restore.sh restore pilot-recovered "$state/recovered/staging.env" "$state/archive" fixtures-local
"${recovered[@]}" up --no-build -d --wait
```

Đối với host, chọn chế độ `hosted` và chuẩn bị PostgreSQL, Caddy cùng bucket đích riêng trước khi restore. Công cụ kiểm tra SHA trên image, checksum của dump và bản kê S3, database đích trống và bucket đích trống. Khôi phục kiểm từng tệp theo SHA-256, kích thước và loại nội dung rồi nạp PostgreSQL trong một transaction. Nếu khôi phục gặp lỗi sau khi ghi tệp, dùng đích sạch cho lần chạy tiếp theo.

Sau khi API sẵn sàng, đăng nhập bằng tài khoản kiểm thử có quyền và mở đúng bài gốc, phiên bản bài nộp, phiên bản nhận định cùng minh chứng trước và sau khi restore. Ghi SHA, thời gian restore và thời điểm API sẵn sàng. Backup gồm các bản hiện tại của đối tượng cùng loại nội dung và các hàng PostgreSQL. Cấu hình bucket, vòng đời, lịch sử version S3, HTTPS và thông tin xác thực do người vận hành quản lý riêng. Đặt bản backup trong kho hạn chế quyền và quản lý thời hạn lưu theo chính sách đã duyệt.
