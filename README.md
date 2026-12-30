# Trợ Lý Dịch & Nghe Sách Tinh Hoa AI

Ứng dụng đọc và nghe sách tinh hoa với giao diện **Warm Book Paper** dịu mắt, chạy được cả **online ngay trên GitHub Pages** lẫn **cục bộ trên máy tính (`http://localhost:8688`)**.

## Dùng ngay trên trình duyệt (GitHub Pages)
- **Trang web trực tuyến:** https://phbac1604-camau.github.io/sach-tinh-hoa-ai/
- **Mã nguồn GitHub:** https://github.com/phbac1604-camau/sach-tinh-hoa-ai
- Tự động chạy chế độ trình duyệt (`Web Speech API` đọc karaoke từng câu, lưu tiến độ/Sổ Tay bằng `localStorage`, tóm tắt 1 phút, xuất Word/PDF/HTML di động và thêm sách `.txt`/`.md`).

## Tính năng chính
- **Khởi động im lặng (Silent Start):** Chỉ cất tiếng khi bạn chủ động bấm nút **Nghe**.
- **Giọng đọc Tiếng Việt AI tự nhiên (Miễn phí, không cần API Key):** Sử dụng `Edge Neural TTS` (`vi-VN-HoaiMyNeural`, `vi-VN-NamMinhNeural`) với 3 sắc thái giọng (`Nữ miền Bắc nhẹ nhàng`, `Nữ miền Nam ấm áp`, `Nam trầm ấm`) và dự phòng `gTTS`.
- **Karaoke đồng bộ từng câu:** Tự động tô sáng câu đang đọc, bấm vào câu bất kỳ để nhảy đến nghe ngay.
- **Chế độ Song ngữ (Gốc + Việt):** Bật/tắt dễ dàng ngay trên thanh công cụ đọc.
- **Chế độ Đĩa than (Chỉ nghe):** Ẩn chữ để thư giãn nghe sách bằng tai.
- **Chế độ Nền tối dịu mắt (Night Mode):** Bảo vệ mắt khi đọc ban đêm.
- **Tóm tắt Tinh túy 1 phút:** Hoạt động cả offline (tóm tắt trích lọc thông minh) và nâng cao khi có khóa AI.
- **Sổ Tay Tâm Đắc:** Lưu lại những câu trích dẫn yêu thích và xuất ra file Word (`.docx`).
- **Hẹn giờ tắt ngủ êm dịu:** Đếm ngược `15/30/45/60 phút` hoặc hẹn theo giờ đồng hồ, tự nhỏ dần âm lượng trong 10 giây cuối và tự lưu vị trí.
- **Thêm sách mới:** Kéo thả `.pdf` (có chữ), `.docx`, `.epub`, `.txt`, thư mục ảnh trang sách (cần Gemini Key để OCR), hoặc liên kết Google Drive. Hỗ trợ checkpoint làm tiếp khi đang xử lý dở.
- **Xuất tài liệu & Tặng bạn bè (1-Click):** Xuất bản Word (`.docx`), PDF Unicode tiếng Việt chuẩn đẹp, Word Song ngữ, hoặc đóng gói `.zip` chứa trình nghe HTML offline `Nghe_Sach_Di_Dong.html` đã làm sạch 100% thông tin cá nhân.
- **Nghe trên Điện thoại (Mã QR):** Quét mã QR qua mạng Wi-Fi nội bộ để mở ngay trên điện thoại (hỗ trợ điều khiển màn hình khóa Media Session).

## Cách khởi động
1. Cách nhanh nhất: Nhấp đúp vào tệp `start.bat`.
2. Hoặc mở terminal tại thư mục dự án và chạy:
   ```powershell
   python app.py
   ```
3. Mở trình duyệt tại: `http://localhost:8688`

## Vị trí lưu dữ liệu
Toàn bộ sách, tiến độ nghe, sổ tay tâm đắc và bản MP3 đệm được lưu cục bộ tại:
`Kho_Sach_Tinh_Hoa_AI/`

## Khóa AI dự phòng (Tùy chọn)
Bấm **⚙️ Khóa AI dự phòng** trên thanh trên cùng nếu bạn muốn:
- Dịch song ngữ tự động cho sách tiếng Anh mới tải lên.
- Quét chữ OCR từ ảnh trang sách (Gemini Vision).
- Viết bản tóm tắt 1 phút bằng AI nâng cao.
Khóa chỉ được lưu trong trình duyệt (`localStorage`) của máy bạn.
