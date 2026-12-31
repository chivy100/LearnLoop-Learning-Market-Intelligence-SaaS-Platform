# Vận hành LearnLoop trên máy chủ thật

Tài liệu cho người cài đặt và trông máy chủ. Mô hình đã chọn (quyết định Q10): **một máy chủ, một tiến trình**, MySQL 8.0 chạy cùng máy, máy chủ web đứng trước ứng dụng. Mục tiêu mất tối đa 24 giờ dữ liệu và khôi phục trong 4 giờ.

Phần nào đã chạy thử, phần nào chưa, được ghi ở [cuối tài liệu](#đã-thử-và-chưa-thử). Đọc mục đó trước khi mở cho người dùng thật.

## 1. Cần chuẩn bị

| Việc | Ghi chú |
|---|---|
| Máy chủ có Node.js 24 trở lên và MySQL 8.0 | MySQL chỉ nghe ở `127.0.0.1`, bật TLS |
| Tên miền và chứng chỉ HTTPS | Bắt buộc: máy chủ từ chối cấu hình không dùng `https://` |
| Máy chủ web (ví dụ nginx) | Trả giao diện và chuyển `/api` về ứng dụng |
| Tài khoản gửi thư (SMTP) | Bắt buộc ở `production` |
| ClamAV | Không bắt buộc. Không có thì tệp PDF chỉ người tải lên mở được |
| Nơi cất bản sao lưu | Nên nằm ngoài máy chủ này |

## 2. Tệp cấu hình `.env`

Sao chép `.env.example` thành `.env` ở thư mục gốc, chỉ cho tài khoản chạy ứng dụng đọc được. Các giá trị khác với máy phát triển:

```ini
NODE_ENV=production
APP_ENV=production
HOST=127.0.0.1
PORT=3000
DATA_MODE=real

TRUST_PROXY=true
LEARNLOOP_SINGLE_PROCESS=true
COOKIE_SECURE=true
CORS_ALLOWED_ORIGINS=https://ten-mien-cua-ban
PUBLIC_APP_URL=https://ten-mien-cua-ban

MYSQL_HOST=127.0.0.1
MYSQL_DATABASE=learnloop_prod
MYSQL_USER=learnloop_app
MYSQL_PASSWORD=...                # từ 16 ký tự, không dấu nháy, không dấu \
MYSQL_MIGRATOR_PASSWORD=...       # khác mật khẩu trên
MYSQL_SSL_CA=/duong/dan/ca.pem
MYSQL_TLS_SERVER_NAME=ten-trong-chung-chi-mysql

PLATFORM_MFA_MODE=required
MFA_ENCRYPTION_KEY=...
JWT_SIGNING_SECRET=...
SUPPORT_SENDER_REF_KEY=...

MAIL_TRANSPORT_MODE=smtp          # kèm SMTP_HOST, SMTP_PORT, MAIL_FROM_ADDRESS, SMTP_USER, SMTP_PASSWORD
FILE_SCAN_MODE=clamav             # hoặc none
FILE_STORAGE_DIR=/duong/dan/luu-tep
AI_PROVIDER_MODE=disabled

LEARNLOOP_SERVER_UUID=            # điền sau bước init
BACKUP_ENCRYPTION_KEY=...         # 32 byte base64url
```

Mỗi khóa tạo riêng bằng:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Cất `BACKUP_ENCRYPTION_KEY` và `MFA_ENCRYPTION_KEY` ở một nơi khác ngoài máy chủ: mất khóa sao lưu thì không mở được bản sao lưu nào, mất khóa MFA thì mọi người phải bật lại xác thực hai bước.

`LEARNLOOP_SINGLE_PROCESS=true` là lời khai rằng chỉ có **một** tiến trình máy chủ. Giới hạn tần suất và chống gửi lặp nằm trong bộ nhớ của tiến trình đó, nên chạy hai tiến trình sẽ làm các giới hạn lỏng đi mà không báo lỗi.

## 3. Cài đặt lần đầu

Tạo tệp đăng nhập quản trị MySQL, chỉ người vận hành đọc được:

```ini
[client]
user=root
password=...
```

Tại thư mục gốc của dự án:

```bash
npm ci
npm run build

node scripts/server.mjs init --admin /duong/dan/admin.cnf --confirm-database learnloop_prod
# Chép dòng LEARNLOOP_SERVER_UUID được in ra vào .env

node scripts/server.mjs migrate --admin /duong/dan/admin.cnf --confirm-database learnloop_prod
node scripts/server.mjs first-admin
npm run start:prod --prefix backend
```

- `init` tạo database `learnloop_prod` và hai tài khoản MySQL. Chạy lại không đổi mật khẩu đã có.
- `migrate` cấp quyền tạm cho tài khoản migration, tạo bảng, thu lại quyền rồi cấp quyền chạy cho ứng dụng.
- `first-admin` hỏi tên, email, lý do, chuỗi xác nhận và mật khẩu ngay trên màn hình máy chủ. Nó từ chối nếu hệ thống đã từng có quản trị nền tảng. Đăng nhập lần đầu phải bật xác thực hai bước.

Không chạy `npm run seed` trên máy chủ thật; công cụ cũng từ chối.

**Quản trị nền tảng thứ hai.** Cấp quyền nền tảng cần hai phê duyệt. Khi mới có một hoặc hai quản trị, người vận hành phê duyệt thay một lượt bằng `node scripts/server.mjs approve-admin` sau khi quản trị đầu tiên gửi đề nghị trên web.

## 4. Máy chủ web và chạy nền

Mẫu nginx (chỉnh tên miền và đường dẫn):

```nginx
server {
  listen 443 ssl;
  server_name ten-mien-cua-ban;
  ssl_certificate     /duong/dan/fullchain.pem;
  ssl_certificate_key /duong/dan/privkey.pem;

  root /srv/learnloop/frontend/dist;
  client_max_body_size 12m;

  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
  add_header X-Content-Type-Options nosniff always;
  add_header X-Frame-Options DENY always;
  add_header Referrer-Policy strict-origin-when-cross-origin always;

  location /api/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
  location / { try_files $uri /index.html; }
}
```

Ứng dụng chỉ tin địa chỉ người dùng do máy chủ web **trên cùng máy** chuyển tiếp. Phải giữ dòng `X-Forwarded-For`, nếu không mọi người bị tính chung một địa chỉ và chạm giới hạn rất nhanh.

Mẫu dịch vụ systemd:

```ini
[Unit]
Description=LearnLoop
After=network.target mysql.service

[Service]
User=learnloop
WorkingDirectory=/srv/learnloop/backend
ExecStart=/usr/bin/node src/cli/start-prod.js
Restart=on-failure
TimeoutStopSec=40

[Install]
WantedBy=multi-user.target
```

## 5. Cập nhật phiên bản

```bash
node scripts/server.mjs backup --admin /duong/dan/admin.cnf --out /var/backups/learnloop
git pull
npm ci
npm run build
node scripts/server.mjs migrate --admin /duong/dan/admin.cnf --confirm-database learnloop_prod
# khởi động lại dịch vụ
```

Migration chỉ tiến, không lùi. Muốn quay về bản cũ thì khôi phục bản sao lưu tạo ở bước đầu rồi chạy lại mã cũ.

## 6. Sao lưu và khôi phục

```bash
# Sao lưu: database và tệp người dùng, mã hóa AES-256-GCM
node scripts/server.mjs backup --admin /duong/dan/admin.cnf --out /var/backups/learnloop --keep-days 14

# Kiểm tra bản sao lưu: khôi phục thử vào database tạm, đối chiếu số dòng rồi xóa database tạm
node scripts/server.mjs verify-backup --admin /duong/dan/admin.cnf --from /var/backups/learnloop/learnloop-<thời điểm>

# Khôi phục thật: xóa dữ liệu hiện có. Dừng dịch vụ trước.
node scripts/server.mjs restore --admin /duong/dan/admin.cnf --from /var/backups/learnloop/learnloop-<thời điểm> --confirm-database learnloop_prod
```

Lịch gợi ý (cron), để đạt mục tiêu mất tối đa 24 giờ:

```cron
30 1 * * *  cd /srv/learnloop && node scripts/server.mjs backup --admin /etc/learnloop/admin.cnf --out /var/backups/learnloop --keep-days 14
30 2 * * 0  cd /srv/learnloop && node scripts/server.mjs verify-backup --admin /etc/learnloop/admin.cnf --from "$(ls -d /var/backups/learnloop/learnloop-* | tail -1)"
```

Bản sao lưu nằm cùng máy không cứu được khi hỏng máy: chép thư mục sao lưu sang nơi khác. Bản sao đã mã hóa nên chép đi được, nhưng khóa phải cất riêng.

## 7. Theo dõi

| Kiểm tra | Cách | Bình thường |
|---|---|---|
| Ứng dụng còn chạy | `GET /api/v1/healthz` | `200` |
| Sẵn sàng phục vụ, database trả lời | `GET /api/v1/readyz` | `200`; `503` là database hỏng hoặc đang tắt |
| Lỗi và yêu cầu chậm | Log JSON của dịch vụ | Chỉ ghi yêu cầu lỗi `5xx` hoặc chậm từ 1 giây, kèm `requestId`, không kèm địa chỉ, tham số hay người dùng |
| Việc chạy nền lỗi | Log có `MAINTENANCE_FAILED` | Không có |
| Sao lưu | Mã thoát của lệnh `backup` và `verify-backup` | `0` |

Chưa có hệ thống cảnh báo đi kèm. Tối thiểu nên gọi `readyz` mỗi phút từ bên ngoài và báo khi không được `200`.

## 8. Khi có sự cố

| Sự cố | Việc làm |
|---|---|
| Database mất kết nối | `readyz` trả `503`; ứng dụng tự dùng lại kết nối khi MySQL chạy lại |
| Ứng dụng tắt | Dịch vụ tự khởi động lại. Bài làm đã lưu còn nguyên, bài quá giờ được nộp ở lượt chạy nền kế tiếp |
| Thư không gửi được | Thư nằm trong hàng đợi và được thử lại; kiểm tra bằng `npm run mail:check --prefix backend -- dia-chi-cua-ban@example.com` |
| Lộ khóa đăng nhập | Đặt khóa mới, đưa khóa cũ vào `JWT_PREVIOUS_*` nếu không muốn đăng xuất mọi người |
| Quản trị mất thiết bị xác thực | `npm run mfa:reset --prefix backend` |
| Mất máy chủ | Máy mới, cài như mục 3, rồi `restore` bản sao lưu gần nhất với cùng `.env` |

## 9. Giữ và xóa dữ liệu

Thời hạn tạm (quyết định Q11), **chưa được người có chuyên môn pháp lý xác nhận**.

| Loại | Thời hạn | Hiện trạng |
|---|---|---|
| Tệp tải lên không gắn với nội dung nào | 30 ngày | Tự dọn |
| Thông báo trong ứng dụng | 180 ngày | Tự dọn |
| Bản sao lưu | Theo `--keep-days` | Tự dọn khi có tham số |
| Tổ chức đã đóng | 90 ngày | Người vận hành chạy lệnh dưới đây |
| Bài làm và nhận xét | 24 tháng sau khi trả bài và khóa kết thúc | Người vận hành chạy lệnh dưới đây; điểm số được giữ |
| Nhật ký bảo mật | 12 tháng | **Chưa tự động**; ứng dụng không có quyền xóa nhật ký |

Lệnh sau chỉ liệt kê những gì đã quá hạn, không thay đổi gì:

```bash
npm run data:retention --prefix backend
```

Xóa thật cần thêm `--apply`, tên database và tên người chạy. **Không hoàn tác được**, nên hãy sao lưu trước và chỉ chạy khi thời hạn đã được xác nhận về pháp lý:

```bash
npm run data:retention --prefix backend -- --apply --confirm-database learnloop_prod --operator "Tên của bạn"
```

Với tổ chức đã đóng, lệnh xóa bài làm, tệp, tài liệu học, bài và bình luận trong nhóm nội bộ, ghi chú check-in, nội dung phản hồi, email trong lời mời, thông tin liên hệ và kết thúc mọi tư cách thành viên. Còn lại: tên tổ chức, cơ cấu lớp, đề đã xuất bản, đề xuất cải tiến, điểm số, câu trả lời của người xử lý phản hồi và nhật ký bảo mật. Sau bước này tổ chức không mở lại được. Bản sao lưu cũ vẫn chứa dữ liệu cho tới khi bị dọn.

## Thử tải

`scripts/load-test.mjs` đăng nhập nhiều tài khoản thử, giữ một số người cùng đọc và viết, rồi in độ trễ và lỗi. Chỉ chạy trên bản thử, không bao giờ trên hệ thống có người dùng thật; công cụ chỉ nhận địa chỉ trên chính máy đang chạy.

Lần đo ngày 31/12/2026: máy cá nhân (Intel i7-1165G7, 16 GB, Windows), ứng dụng ở chế độ `production`, ứng dụng, MySQL và công cụ đo cùng một máy, dữ liệu 338 người dùng, 5.000 bài viết, 20.000 bình luận; 300 tài khoản, 50 người đồng thời trong 4 phút, nghỉ trung bình 1 giây giữa hai thao tác.

| Chỉ số | Mục tiêu | Đo được |
|---|---|---|
| Đọc, p95 / p99 | dưới 500 ms / 1 giây | 19–43 ms / 27–49 ms |
| Ghi (đăng bài, đánh dấu đã đọc), p95 | dưới 800 ms | 35–46 ms |
| Đăng nhập (50 lượt cùng lúc), p95 | dưới 800 ms | 755 ms |
| Lỗi máy chủ | dưới 0,5% | 0 trên 11.718 yêu cầu |

Số này **không phải** số của máy chủ thật: không có mạng, không có máy chủ web hay HTTPS, dữ liệu nhỏ. Đăng nhập sát mục tiêu vì băm mật khẩu cố ý chậm; máy chủ ít lõi sẽ chậm hơn. Đo lại trên máy đích trước khi mở.

## Đã thử và chưa thử

Đã chạy thử trên một bản clone sạch và một MySQL tạm trên Windows:

- `init`, `migrate` từ database trống, `first-admin`, khởi động ở `APP_ENV=production`;
- đăng nhập, bắt buộc và bật xác thực hai bước, tạo tổ chức, đăng ký;
- `backup`, `verify-backup`, xóa một bảng và một tệp rồi `restore`; khóa sai bị từ chối;
- thử tải ở bảng trên.

**Chưa thử**: máy chủ Linux, nginx và systemd theo mẫu trên, chứng chỉ thật, gửi thư qua nhà cung cấp thật, ClamAV, khôi phục sang một máy khác, kiểm thử xâm nhập, tải lớn hay chạy nhiều ngày.
