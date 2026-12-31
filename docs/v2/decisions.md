# LearnLoop V2: quyết định sản phẩm và kỹ thuật

Chủ dự án giao xây dựng V2 theo các phương án dưới đây và sẽ xem lại từng mục. Mỗi mục ghi điều đã chọn, lý do và cách đổi nếu muốn chọn khác.

## Quyết định sản phẩm

| Mã | Đã chọn | Lý do | Đổi lại thì cần làm gì |
|---|---|---|---|
| Q1 | V2 kế thừa mã và lịch sử của V1 trong repo riêng | Giữ V1 nguyên vẹn, không viết lại phần đã chạy tốt | Không cần |
| Q2 | V1 chỉ nhận bản sửa lỗi nghiêm trọng | Tránh phát triển song song hai bản | Không cần |
| Q3 | Làm bài đánh giá trước, tài liệu học sau; nay cả hai đã có | Đánh giá là phần còn thiếu trong chuỗi học, luyện, chấm, kết quả | Hai phần độc lập, bỏ được từng phần |
| Q4 | Nhận ảnh JPEG, PNG, WebP tới 5 MB và PDF tới 10 MB | Đủ cho ảnh đại diện, bài viết, minh chứng, bài nộp; ít rủi ro | Sửa `FILE_LIMITS`, `FILE_PURPOSES` trong `file-inspection.js` |
| Q5 | Giảng viên tạo và giao cho lớp mình; Quản trị tổ chức giao toàn tổ chức; người chấm là Giảng viên của lớp hoặc Cố vấn được chỉ định | Đúng ranh giới quyền V1 | Sửa chính sách của module đánh giá |
| Q6 | Chỉ bài được giao và có người chấm mới cho trạng thái "đã đánh giá"; "đã xác minh" vẫn cần duyệt minh chứng | Bài tự luyện không đủ tin cậy để xác nhận trình độ | Sửa bước ghi kết quả khi trả bài |
| Q7 | Xác thực hai bước bằng ứng dụng, bắt buộc với quyền nền tảng ở môi trường chính thức; không dùng SMS | An toàn hơn SMS và không mất phí | Biến `PLATFORM_MFA_MODE` |
| Q8 | Hạn mức chỗ, dung lượng và lượt AI do Quản trị nền tảng đặt tay; chưa có thanh toán | Chưa có mức giá và điều khoản được duyệt | Thêm module thanh toán gọi cùng phần hạn mức |
| Q9 | Bài viết dùng định dạng giới hạn, ảnh, PDF, nháp, thẻ, dấu trang; không điểm thưởng, xếp hạng, nhắn riêng | Giữ cộng đồng tập trung vào học | Từng phần độc lập |
| Q10 | Một máy chủ, một tiến trình; mục tiêu mất tối đa 24 giờ dữ liệu và khôi phục trong 4 giờ | Đủ cho giai đoạn đầu, chi phí thấp | Xem mục "Khi cần nhiều tiến trình" |
| Q11 | Thời hạn lưu tạm: tổ chức đã đóng 90 ngày, bài làm 24 tháng, tệp không dùng 30 ngày, nhật ký bảo mật 12 tháng; tuổi tối thiểu 16 | Cần có con số để hệ thống chạy; **chưa phải tư vấn pháp lý** | Người có chuyên môn pháp lý xác nhận trước khi mở cho người dùng thật |

## Quyết định kỹ thuật

### Lưu tệp

Tệp nằm trong thư mục riêng ngoài thư mục web (`FILE_STORAGE_DIR`), qua một lớp trung gian gồm bốn thao tác ghi, mở, xóa, kiểm tra. Muốn chuyển sang dịch vụ lưu trữ đám mây chỉ cần viết lại lớp đó. Nội dung được nhận dạng bằng các byte đầu, không tin tên hay kiểu do trình duyệt khai. Ảnh được mã hóa lại sang WebP nên mất dữ liệu vị trí và mọi phần ẩn; PDF chỉ cho tải xuống. Mọi lượt đọc đều kiểm tra quyền.

### Xác thực hai bước

Mã theo chuẩn TOTP, khóa bí mật được mã hóa bằng `MFA_ENCRYPTION_KEY`, mỗi mã dùng một lần. Có 10 mã khôi phục, chỉ lưu dạng băm. Quản trị nền tảng đặt lại được cho người dùng thường; tài khoản có quyền nền tảng chỉ người vận hành máy chủ đặt lại bằng `npm run mfa:reset --prefix backend`. Đổi `MFA_ENCRYPTION_KEY` làm mọi khóa cũ mất hiệu lực.

### Việc chạy nền

Dọn tệp không dùng, nhắc hạn và các việc định kỳ chạy trong tiến trình máy chủ, mỗi việc lấy khóa trong MySQL trước khi chạy. Không thêm Redis hay hệ thống hàng đợi khi chưa cần.

### Bài đánh giá

Mỗi lần xuất bản tạo một phiên bản không đổi; bài đã giao giữ đúng phiên bản đó. Thời gian, số lần làm và điểm chỉ do máy chủ quyết định; hết giờ, máy chủ tự nộp kể cả khi người học đã đóng trang. Đáp án đúng chỉ hiện khi đề cho phép và không còn ai nộp được nữa. Bài tự luyện không đổi trạng thái kỹ năng; trạng thái "đã đánh giá" chỉ đến từ bài được giao, có người chấm cho đạt.

### Tài liệu học

Một tài liệu gồm nhiều phần: bài đọc, liên kết hoặc tệp (ảnh, PDF). Giảng viên và Quản trị tổ chức cùng xem kho của tổ chức; chỉ tác giả hoặc Quản trị tổ chức sửa được. Giảng viên chia sẻ với lớp mình dạy, Quản trị tổ chức chia sẻ được với mọi người học. Quyền đọc kiểm tra trực tiếp theo lớp: rời lớp là không mở được nữa, kể cả tệp. Người học tự đánh dấu phần đã xong; đây là ghi chú tiến độ, **không** đổi trạng thái kỹ năng. Giảng viên thấy tiến độ từng người trong lớp mình; Quản trị tổ chức chỉ thấy số tổng và bị ẩn khi dưới 10 người học. Không giữ phiên bản cũ vì tài liệu không được chấm điểm. Video chỉ gắn bằng liên kết, không tải lên.

### Hồ sơ và cộng đồng

Mỗi phần hồ sơ (ảnh, tiêu đề, giới thiệu, sở thích, kỹ năng, hoạt động) có phạm vi riêng, mặc định riêng tư; "công khai" nghĩa là người chung nhóm học tập, không phải cả Internet. Máy chủ chỉ trả phần đã mở, kể cả khi chủ hồ sơ tự xem. Bài viết dùng một tập định dạng nhỏ được đọc thành thành phần giao diện; chữ người dùng gõ không bao giờ được coi là HTML. Tệp đính kèm mở được theo đúng quyền đọc bài. Mỗi người một bản nháp trong mỗi nhóm. Báo cáo về thành viên do chủ nhóm và điều phối viên xử lý, người bị báo cáo không thấy, người gửi không tự quyết; quyền của Platform Moderator không mở rộng. Tài khoản chưa đủ 24 giờ được tối đa 10 bài và 30 bình luận một ngày. Ảnh được cắt giữa tự động, chưa có công cụ cắt thủ công. Danh bạ chỉ gồm người tự bật và chỉ hiện với người chung nhóm học tập; theo dõi chỉ được với người có trong danh bạ, tắt danh bạ là mọi lượt theo dõi ngừng có tác dụng nhưng được giữ lại phòng khi bật lại. Người được theo dõi thấy ai theo dõi mình và gỡ được; không hiện số người theo dõi để tránh chạy đua. Khiếu nại kiểm duyệt: một lần cho mỗi quyết định ẩn hoặc gỡ, trong 14 ngày; quyết định của nhóm do nhóm xem lại, của nền tảng do nền tảng xem lại, nên quyền của Kiểm duyệt viên nền tảng không rộng hơn trước. Người ra quyết định chỉ tự xem lại khi không còn ai khác. Không có điểm thưởng, bảng xếp hạng hay nhắn tin riêng.

### Lời mời, cài đặt và hạn mức

Lời mời dùng một lần, chỉ lưu dạng băm, hạn 7 ngày; người nhận phải đăng nhập đúng email được mời và tự đồng ý, vai trò và số chỗ được kiểm lại lúc nhận. Liên kết được hiện một lần cho Quản trị tổ chức để gửi tay khi email chưa gửi được. Mã nằm sau dấu `#` nên không lên máy chủ trong địa chỉ.

Hạn mức gồm số chỗ thành viên và dung lượng tệp của tổ chức, do Quản trị nền tảng đặt tay cho từng tổ chức; chưa có bảng gói dịch vụ, giá hay thanh toán. Lời mời đang chờ giữ một chỗ. Việc Quản trị nền tảng gán Quản trị tổ chức không tính hạn mức. Chưa có hạn mức AI vì chưa tính năng AI nào chạy theo tổ chức. Quản trị tổ chức tự xuất dữ liệu và đóng tổ chức, cần nhập lại mật khẩu; tệp xuất chỉ gồm thứ tổ chức sở hữu, không gồm bài làm, nhật ký hay phản hồi của từng người. Tổ chức đã đóng mở lại được bởi Quản trị nền tảng cho tới khi dữ liệu bị xóa. Việc xóa theo thời hạn Q11 chỉ chạy khi người vận hành ra lệnh, vì thời hạn chưa được xác nhận về pháp lý.

### Chạy ở môi trường chính thức

V1 cố ý chặn `APP_ENV=production` vì giới hạn tần suất nằm trong bộ nhớ. V2 mở đúng một trường hợp theo Q10: một tiến trình, chỉ nghe ở `127.0.0.1` sau máy chủ web cùng máy, và người vận hành khai `LEARNLOOP_SINGLE_PROCESS=true`. Mọi cấu hình khác vẫn bị từ chối. Ứng dụng chỉ tin địa chỉ người dùng do máy chủ web trên cùng máy chuyển tiếp. Các mức giới hạn giữ nguyên.

Database chính thức là `learnloop_prod`, ghim theo mã máy chủ MySQL. Quản trị nền tảng đầu tiên chỉ tạo được bằng lệnh chạy trên máy chủ, và chỉ khi chưa từng có ai. Đăng ký tài khoản cần xác nhận từ 16 tuổi (Q11); đây là lời tự khai, không xác minh giấy tờ. Cách làm và số đo ở [operations.md](../operations.md).

| Cổng production | Hiện tại |
|---|---|
| Xác thực hai bước cho quyền nền tảng | Có, bắt buộc ở production |
| Máy chủ chạy được ở chế độ production | Có, đã thử trên máy cá nhân; chưa thử trên máy chủ thật |
| Phục hồi từ sao lưu | Đã thử trên database tạm; chưa thử trên máy đích |
| Thử tải | Đạt mục tiêu trên máy cá nhân; chưa đo trên máy đích |
| Giới hạn tần suất dùng chung nhiều máy | Không làm: chỉ hỗ trợ một tiến trình |
| Kênh phê duyệt độc lập, chính sách dữ liệu được duyệt, nhà cung cấp email, tên miền | **Chưa**, cần chủ dự án |

### Khi cần nhiều tiến trình

Giới hạn tần suất và chống gửi lặp đang nằm trong bộ nhớ của một tiến trình. Trước khi chạy từ hai tiến trình trở lên phải chuyển hai phần này sang nơi dùng chung. Tệp tải lên cũng phải chuyển sang nơi mọi tiến trình đọc được.
