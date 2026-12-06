# Triển khai chuyển khoản VietQR qua SePay Live

QHS-032.1 triển khai yêu cầu Live của chủ dự án ngày 06/12/2026, dựa trên FR-PAY-001, BR-006 và UC-M08-01. Phạm vi là tài khoản MBBank chính đã kết nối SePay. Luồng giữ chính sách trạng thái và VND hiện có. Các khoản sai số tiền hoặc đến sau khi đơn đã hủy cần đối soát thủ công.

## Cấu hình theo thứ tự

1. Trên SePay Live, tìm **Cấu trúc mã thanh toán** và bật nhận diện. Tạo hoặc kiểm tra cấu trúc đang hoạt động với tiền tố `QHS`, hậu tố tối thiểu 8, tối đa 8, loại **Số nguyên**. [Hướng dẫn cấu hình mã](https://developer.sepay.vn/vi/sepay-webhooks/cau-hinh-ma-thanh-toan)
2. Sao lưu PostgreSQL và áp dụng migration Django `orders.0003_sepay_live` trước khi deploy API. Nếu deploy thủ công, dùng thông tin kết nối Supabase theo [hướng dẫn triển khai](DEPLOYMENT.md) rồi chạy `python manage.py migrate --noinput` và `python manage.py migrate --check`. Deploy API trước và giao diện sau, cùng phiên bản đã kiểm tra.
3. Trên SePay **Webhooks tùy chỉnh**, tạo webhook gửi đến `https://qhs-sport-api.onrender.com/payments/webhooks/sepay-live`. Chọn **Tiền vào**, **JSON**, tài khoản MBBank chính, **HMAC-SHA256** và bật **Tự động gửi lại khi server trả lỗi**. Có thể lọc theo tiền tố `QHS` sau khi xác nhận SePay nhận diện đúng mã. [Hướng dẫn tạo webhook](https://developer.sepay.vn/vi/sepay-webhooks/tao-webhook)
4. Trên Render, mở **qhs-sport-api → Environment**. Thêm `SEPAY_LIVE_ACCOUNT_NUMBER` (giữ số 0 đầu), `SEPAY_LIVE_ACCOUNT_HOLDER` và `SEPAY_LIVE_WEBHOOK_SECRET` (Secret Key của webhook Live). Giữ `SEPAY_LIVE_CHECKOUT_ENABLED=false` trong khi kiểm tra đường nhận webhook. Lưu giá trị trực tiếp trong Render.
5. Gửi webhook thử từ SePay và kiểm tra lịch sử gửi. Mẫu thử có JSON hợp lệ, chữ ký đúng sẽ nhận HTTP 200 với `{"success":true}`. Mẫu thử chỉ kiểm tra đường gửi, chữ ký và phản hồi. Khi đã sẵn sàng kiểm tra đơn thật, đặt `SEPAY_LIVE_CHECKOUT_ENABLED=true`. Đặt một đơn kiểm thử đã được chủ shop duyệt, kiểm tra mã QR trong app ngân hàng, chuyển đúng số tiền và nội dung. Xác nhận SePay trích đúng mã, chi tiết đơn Web/Admin hiện **Đã thanh toán** và trình tự xử lý đơn tuân theo trạng thái hiện có.

## Hành vi và đối soát

- `POST /checkout/quote` trả `sepay_live_available`. `POST /checkout/orders` nhận `SEPAY_LIVE` khi bật, giữ idempotency và chụp tài khoản nhận, tên người nhận, mã thanh toán cùng đơn `UNPAID`. API đọc đơn theo quyền hiện có trả `sepay.code`, `account_number`, `bank_name`, `account_holder`, `qr_url` cho đơn Live. QR do VietQR tạo từ số tiền trong đơn, mã riêng và tài khoản thụ hưởng. [Định dạng VietQR](https://developer.sepay.vn/vi/tien-ich-khac/tao-qr-code)
- `POST /payments/webhooks/sepay-live` xác thực HMAC trên body gốc và timestamp. Chỉ giao dịch tiền vào khớp đơn Live, mã, tài khoản, tổng tiền và VND mới cập nhật `PAID`. Endpoint trả 401 khi chữ ký sai hoặc hết hạn, 400 khi JSON không hợp lệ và 200 khi đã ghi kết quả hoặc bỏ qua sự kiện không khớp.
- Biên nhận Live có khóa duy nhất theo ID giao dịch trong `orders_sepaylivereceipt`. Đối chiếu lịch sử gửi trên SePay và các kết quả `amount_mismatch`, `cancelled_order`, `already_paid` trước khi xử lý khoản ngoại lệ. Không đánh dấu thanh toán dựa vào ảnh chuyển khoản. Đơn đã hủy không được mở lại tự động.
- Khi cần dừng nhận đơn SePay mới, đặt `SEPAY_LIVE_CHECKOUT_ENABLED=false` và giữ khóa webhook Live để tiếp tục nhận giao dịch cho đơn đã phát hành QR. Giữ migration và biên nhận để phục vụ đối soát. Khi đã có đơn Live, dùng bản vá tiến tới thay vì quay lại phiên bản chưa hỗ trợ đơn Live.
