# COIT - English Mission

Trang luyện đề Tiếng Anh lớp 12, thiết kế để triển khai trên GitHub Pages.

## Chạy thử

Mở thư mục này bằng VS Code và chạy với một máy chủ tĩnh (ví dụ Live Server). Không mở `index.html` bằng `file://`, vì trình duyệt sẽ chặn tải dữ liệu đề.

## Đưa lên GitHub Pages

1. Tạo một repository GitHub mới và tải toàn bộ nội dung thư mục này lên nhánh `main`.
2. Trong **Settings → Pages**, chọn **GitHub Actions** nếu Pages chưa được bật.
3. Workflow `.github/workflows/pages.yml` sẽ triển khai website sau mỗi lần cập nhật nhánh `main`.

Tệp nguồn, âm thanh và dữ liệu hiện có trong thư mục dự án. Không cần thêm khóa API hay bí mật vào repository.

## Giới hạn bảo mật

Đây là website tĩnh: dữ liệu đáp án phải được gửi tới trình duyệt để tự chấm, nên người dùng có thể tìm thấy đáp án trong dữ liệu công khai. GitHub Pages không chạy mã chấm điểm phía máy chủ; CSP và ghi nhận chuyển tab chỉ là biện pháp giảm rủi ro/nhắc nhở, không thể giấu đáp án, xác minh gian lận hay ngăn sửa mã. Kết quả chỉ tồn tại trong phiên trình duyệt, không được gửi lên máy chủ.

Muốn giữ kín đáp án thực sự cần một backend riêng (chẳng hạn API có xác thực) và nơi lưu kết quả; không đưa đáp án vào thư mục public.

## Nguồn đề

Website chỉ đưa mã 1201 và 1202 vào danh sách. Bộ đề giữa kỳ có 40 câu, đề cuối kỳ có 32 câu theo tài liệu và đáp án đã gửi. Phần điền từ của hai đề giữa kỳ được trình bày thành câu hỏi chọn từ trong ngân hàng từ gốc để thuận tiện luyện tập.
