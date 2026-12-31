# LearnLoop V2: bảng nghiệm thu

Trạng thái của từng nhóm chức năng mới và những gì còn phải làm trước khi có người dùng thật. Cập nhật ngày 31/12/2026. Lý do của từng lựa chọn ở [decisions.md](decisions.md); cách vận hành ở [operations.md](../operations.md).

**Cách đọc:** "Kiểm thử" là kiểm thử tự động chạy với MySQL thật. "Bấm thử" là dùng trên trình duyệt với máy chủ thật trên máy cá nhân; "mở xem" nghĩa là trang mở được, chưa làm hết thao tác trên trang.

## Chức năng

| Nhóm | Người dùng làm được | Kiểm thử | Trình duyệt | Chưa có |
|---|---|---|---|---|
| Tệp tải lên | Tải ảnh và PDF, nội dung được nhận dạng và kiểm tra quyền mỗi lần mở | Có | Bấm thử | Cắt ảnh thủ công |
| Đăng nhập hai bước | Bật bằng ứng dụng xác thực, mã khôi phục, đặt lại khi mất máy | Có | Bấm thử phần bật và đăng nhập; chưa bấm phần quản trị đặt lại | Khóa bảo mật vật lý |
| Soạn đề | Năm loại câu hỏi, ngân hàng câu hỏi, bộ tiêu chí chấm, bản nháp, phiên bản không đổi sau khi xuất bản | Có | Bấm thử với câu chọn một đáp án và câu tự luận | |
| Tài liệu học | Soạn bài đọc, liên kết, tệp; xuất bản, chia sẻ với lớp; người học đánh dấu phần đã xong; giảng viên xem tiến độ | Có | Bấm thử | Tải video lên |
| Giao bài | Giao cho lớp, một số người hoặc cả tổ chức; đặt hạn, số lần làm, người chấm | Có | Bấm thử giao cả lớp | |
| Làm bài | Tự lưu, tải lại vẫn giữ câu trả lời, tự nộp khi hết giờ | Có | Bấm thử, trừ phần hết giờ | |
| Chấm bài | Cho điểm, nhận xét, trả kết quả, yêu cầu làm lại, sửa điểm | Có | Bấm thử cho điểm và trả kết quả | |
| Kết quả thành trạng thái kỹ năng | Đạt bài có người chấm thì kỹ năng ghi "đã đánh giá" | Có | Bấm thử | |
| Hồ sơ | Chọn ai thấy từng phần, mặc định riêng tư | Có | Mở xem | |
| Danh bạ và theo dõi | Tự bật có tên trong danh bạ; tìm theo tên, kỹ năng; theo dõi, xem bài mới, gỡ người theo dõi | Có | Bấm thử | |
| Cộng đồng | Định dạng, ảnh, tệp, thẻ, bản nháp, lưu bài, báo cáo bài và thành viên | Có | Mở xem | |
| Khiếu nại kiểm duyệt | Tác giả khiếu nại một lần trong 14 ngày; người khác cùng cấp xem lại; báo kết quả | Có | Bấm thử | |
| Lời mời vào tổ chức | Mời qua email hoặc liên kết, hết hạn, thu hồi, nhận hoặc từ chối | Có | Mở xem | |
| Cài đặt và hạn mức tổ chức | Tên, logo, số chỗ, dung lượng | Có | Mở xem | Gói dịch vụ, thanh toán |
| Xuất và đóng tổ chức | Tải dữ liệu tổ chức, đóng, Quản trị nền tảng mở lại; lệnh xóa theo thời hạn cho người vận hành | Có | Bấm thử; lệnh xóa chạy trong kiểm thử tự động | |
| Tùy chọn thông báo | Tắt loại thông báo không bắt buộc | Có | Mở xem | |
| Vận hành | Cài đặt, quản trị đầu tiên, sao lưu mã hóa, khôi phục, thử tải | Có | Không có giao diện; đã chạy lệnh trên máy cá nhân | Máy chủ thật |

Mọi trang của người học, giảng viên, quản trị tổ chức và quản trị nền tảng đã được quét tự động với dữ liệu mẫu: bấm từng nút thấy được, tìm nút không phản hồi hoặc bị che, tìm lỗi trong trình duyệt. Trang của giảng viên và hai vai quản trị được đo ở màn 360 px, trang của quản trị tổ chức thêm màn 1920 px: không tràn ngang.

## Điều kiện để có người dùng thật

| Điều kiện | Trạng thái | Ai làm |
|---|---|---|
| Kiểm thử tự động và đóng gói đạt | Đạt | Nhóm phát triển |
| Cài từ bản tải mới trên GitHub | Đạt trên Windows; chưa cài thử trên Linux | Nhóm phát triển |
| Đăng nhập hai bước bắt buộc với quyền nền tảng | Đạt | Nhóm phát triển |
| Sao lưu và khôi phục | Đạt trên máy cá nhân; phải làm lại trên máy đích | Người vận hành |
| Tốc độ với 50 người cùng lúc | Đạt trên máy cá nhân; đăng nhập (755 ms) sát ngưỡng 800 ms; phải đo lại trên máy đích | Người vận hành |
| Máy chủ, tên miền, chứng chỉ HTTPS | Chưa có | Chủ dự án |
| Nhà cung cấp email | Chưa có | Chủ dự án |
| Thời hạn lưu dữ liệu, tuổi tối thiểu, điều khoản | Đang là số tạm, chưa có tư vấn pháp lý | Chủ dự án |
| Kiểm tra xâm nhập độc lập | Chưa làm | Chủ dự án |

**Kết luận:** dùng thử và trình diễn được trên máy cá nhân; **chưa sẵn sàng cho người dùng thật** cho tới khi các dòng "Chưa có" và "Chưa làm" được giải quyết.
