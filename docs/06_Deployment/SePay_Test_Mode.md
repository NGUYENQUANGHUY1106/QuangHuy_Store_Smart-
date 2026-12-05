# Thử thanh toán SePay trên máy

QHS-032 · FR-PAY-001 · UC-M08-01 · BR-006 · TC-010.

- QHS-032-AC1. Checkout SePay dùng tổng VND từ server, tạo một mã `QHS` và 8 chữ số cho mỗi đơn chờ. Gửi lại checkout với cùng khóa trả về cùng mã.
- QHS-032-AC2. Django xác thực HMAC-SHA256 trên body gốc với sai lệch timestamp tối đa 5 phút. Chỉ giao dịch tiền vào khớp tài khoản, mã và tổng đơn mới được xác nhận. PostgreSQL khóa đơn và chặn trùng ID giao dịch.
- QHS-032-AC3. Web tải lại trạng thái đơn cho đến khi thanh toán hoặc hủy. Đơn SePay đã trả tiền cần đối soát ngoài luồng hủy thông thường. Giao dịch đúng mã đến sau khi đơn bị hủy được ghi nhận để đối soát và đơn vẫn hủy.

## Cấu hình

1. Trong SePay Test mode, dùng tài khoản ngân hàng sandbox và webhook **Nhận qua SePay CLI**, **Tiền vào**, **JSON**, **HMAC-SHA256**. Nếu đã lưu mà quên Secret Key, chỉnh webhook và tạo khóa mới.
2. Điền `SEPAY_TEST_ACCOUNT_NUMBER` và `SEPAY_TEST_WEBHOOK_SECRET` trong `backend/.env`. Cả hai giá trị phải thuộc Test mode. Chép số tài khoản dạng chuỗi, giữ các số 0 ở đầu. Giữ khóa bí mật trên máy.
3. Chạy `python manage.py migrate` từ `backend/` với môi trường ảo của dự án. Khởi động lại backend và mở Web.
4. Cài SePay CLI theo [hướng dẫn SePay](https://developer.sepay.vn/vi/agents/cli/bat-dau-nhanh), chạy `sepay login` và dùng đúng công ty có Test mode. Dán lệnh trong hộp thoại SePay và thay phần sau `--forward` bằng `http://127.0.0.1:8000/payments/webhooks/sepay-test`. Giữ terminal đó mở.
5. Trên Web, đăng nhập và đặt một đơn bằng **SePay Test mode**. Từ màn hình **Chờ thanh toán SePay**, lấy tổng VND và mã thanh toán. Trong **Mô phỏng giao dịch** của SePay, chọn đúng tài khoản test, nhập số tiền và mã đó vào nội dung. Chờ Web hiện **Đã thanh toán** và xác nhận CLI nhận phản hồi HTTP 200.

## Contract

- `POST /checkout/quote` thêm `sepay_available`. `POST /checkout/orders` nhận `payment_method: SEPAY_SANDBOX` khi đã cấu hình. Trạng thái ban đầu là `UNPAID`.
- API đọc đơn có trường `sepay` gồm `code` và `account_number` cho đơn SePay; các đơn khác trả `null`. Quyền xem theo quyền hiện có của đơn.
- `POST /payments/webhooks/sepay-test` nhận JSON có hai header chữ ký SePay. Phản hồi 200 với `{"success": true}` sau xử lý hoặc bỏ qua giao dịch không khớp. Lỗi xác thực trả 401. Backend lưu ID, số tiền và kết quả khớp để đối soát; thông tin người chuyển và nội dung thô không được lưu.

Sandbox dùng giao dịch mô phỏng. Giao diện hiện tại hiển thị mã, số tiền và tài khoản thử để nhập trong dashboard. QR nhận tiền thật, cấu hình Live, hoàn tiền, hết hạn tự động và đối soát định kỳ nằm ngoài lần tích hợp này. Khi cần dừng tạo đơn và xử lý webhook thử, xóa hai biến môi trường SePay rồi khởi động lại Django. Giữ migration và dữ liệu đối soát đã ghi.

## Kiểm chứng ngày 05/12/2026

Môi trường Windows, Python 3.13.3, PostgreSQL 18.6, working tree có thay đổi QHS-032.

| Kiểm tra | Kết quả |
|---|---|
| `python manage.py sqlmigrate orders 0002` và `python manage.py migrate orders 0002 --noinput` | PASS · SQL thêm hai bảng và khóa, áp dụng migration thành công |
| `python manage.py check` và `python manage.py makemigrations --check --dry-run` | PASS · Không lỗi cấu hình Django hoặc schema thiếu migration |
| `python -m pytest -q` | PASS · 77 test, gồm hai kết nối đồng thời gửi cùng giao dịch, chữ ký sai, timestamp cũ, sai số tiền/tài khoản, đọc đơn người khác và đơn đã hủy |
| `npx vitest run` | PASS · 33 test, gồm chuyển trạng thái trên Web sau khi API báo đã thanh toán |
| `npm run typecheck`, `npm run build`, `npm run lint` | PASS · Lint có cảnh báo hiện hữu |
| Giao dịch mô phỏng từ SePay CLI qua tài khoản chủ dự án | PASS · PostgreSQL ghi đúng một biên nhận `paid` và đơn `QHS24982003` có trạng thái `PAID`, số tiền 3.290.000 VND. Xác minh bằng truy vấn chỉ đọc qua `python manage.py shell` |
| Quan sát trạng thái trong tab trình duyệt của chủ dự án | NOT RUN · Backend đã xác nhận giao dịch sandbox. Tự cập nhật giao diện đã kiểm thử qua Vitest |
| QHS-021-AC1 · Cột Thanh toán trong danh sách đơn Admin | PASS · Vitest hiển thị `PAID` màu xanh, `UNPAID` màu đỏ và nhãn trung tính khi thiếu dữ liệu, độc lập với trạng thái đơn. `npx vitest run` đạt 34/34 và `npm run build` đạt |
