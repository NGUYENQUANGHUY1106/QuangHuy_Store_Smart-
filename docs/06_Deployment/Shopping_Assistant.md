# Trợ lý mua sắm Quang Huy Sport

QHS-038 · FR-AI-001 / FR-CAT-001 / FR-ORD-001 · QHS-038-AC1 catalog và ngữ cảnh; AC2 COD và phân quyền; AC3 Admin, Expo và vận hành. Dùng catalog QHS-009, giỏ QHS-012, checkout P0 và vai trò Django. Quy tắc voucher theo DEC-015. Các chính sách cửa hàng cần được nhập và duyệt bởi quản trị viên trước khi công bố.

## Chạy trên máy phát triển

1. Thêm `SHOP_ASSISTANT_GEMINI_KEY` và `SHOP_ASSISTANT_GEMINI_MODEL` vào `backend/.env` nếu cần bật Gemini. Model phải hỗ trợ Function Calling. Giữ khoá ở backend, dùng hạn mức của tài khoản Google và không đưa khoá vào `.env` của Web hay Mobile.
2. Từ thư mục gốc chạy `npm.cmd ci --prefix frontend` và `npm.cmd ci --prefix mobile` nếu chưa có dependencies. Từ `backend/` chạy `..\.venv\Scripts\python.exe manage.py migrate`.
3. Từ root chạy `npm run dev:backend` trong terminal thứ nhất và `npm run dev:all` trong terminal thứ hai. Khởi động lại backend nếu trước đó vẫn chạy bản cũ. Web dùng nút trợ lý ở góc dưới; Expo dùng giao diện React Native. Admin vào **Trợ lý mua sắm** trong sidebar.
4. Muốn gọi Gemini, bật lựa chọn trong cửa sổ trợ lý trước khi hỏi về sản phẩm. Khi thiếu cấu hình hoặc Gemini lỗi, Django vẫn tìm catalog bằng tên, biến thể và ngữ cảnh.

## Hoạt động và dữ liệu

### Đặt hàng bằng tin nhắn

Hỏi mẫu giày, màu và size, rồi nhắn `Lấy cho tôi 2 đôi`. Trợ lý hỏi tiếp số lượng hoặc thông tin còn thiếu. Bạn có thể dùng địa chỉ đã lưu hoặc nhập tên, điện thoại và địa chỉ lần lượt. Sau khi bot báo tổng COD, nhắn `Xác nhận đặt hàng`. Bot dùng checkout Django để tạo đơn, gửi phiếu xác nhận COD và liên kết theo dõi trong chat. Có thể nhập `ghi chú: …`, `voucher: MÃ` hoặc `đổi địa chỉ` trước khi xác nhận. Khách cần đăng nhập. Các câu trả lời dùng để thu thập địa chỉ được che khỏi lịch sử chat và xử lý tại Django. Phiếu này phục vụ xác nhận đơn, chưa có phát hành hóa đơn điện tử hay gửi email.

Khi bot hỏi thông tin giao hàng, bạn có thể gửi chung theo mẫu `Tên: Nguyễn Văn A; SĐT: 09xxxxxxxx; địa chỉ: số nhà, đường, tỉnh/thành` bằng số điện thoại của người nhận. Nếu tồn kho giảm, bot hỏi lại số lượng và dùng lại địa chỉ đã nhập. Nếu giá thay đổi, bot yêu cầu lấy báo giá mới và xác nhận lại. Sau khi đặt hàng, nút **Theo dõi đơn hàng** trong Expo mở chi tiết qua luồng tài khoản cửa hàng.

- `GET /shopping-assistant` đọc hội thoại của tài khoản hoặc lấy hội thoại khách qua `X-Assistant-Conversation`. `POST /shopping-assistant` tiếp nhận lượt chat, tạo hội thoại mới hoặc chọn mẫu. Tài khoản đăng nhập có thể mở lịch sử gần nhất trên Web và Expo. Khách được xem catalog. Checkout và yêu cầu nhân viên cần đăng nhập.
- Gemini chỉ được chọn một công cụ phân tích bộ lọc catalog. Django giới hạn trường, độ dài, số lượt và thời gian chờ. Django tự đọc catalog công khai và trả thẻ từ PostgreSQL. Địa chỉ, báo giá, đơn hàng, nội dung chính sách và lịch sử nhân viên nằm trong Django. Câu hỏi có dấu hiệu chứa thông tin liên hệ được xử lý local. Lựa chọn Gemini gửi phần câu hỏi catalog sang Google, vì vậy tránh nhập dữ liệu riêng vào ô chat. [Tài liệu Function Calling](https://ai.google.dev/gemini-api/docs/function-calling)
- Mua ngay dùng cùng `/checkout/quote` và `/checkout/orders`. Checkout chat hiện dùng COD, nhận voucher và thông tin người nhận qua form riêng. Backend xác thực báo giá, đối chiếu tồn kho trong giao dịch và xử lý cùng `Idempotency-Key` một lần. Ghi nhận đơn trong lịch sử hội thoại nằm cùng transaction với tạo đơn.
- Admin quản lý tại `/admin/shopping-assistant`. Có lời chào, câu hỏi gợi ý, chính sách, hàng chờ hỗ trợ, lịch sử, phản hồi và số liệu trong thời gian giữ dữ liệu. Khách thấy phản hồi khi khung chat tải lại định kỳ. Admin trên điện thoại có thể quản lý qua giao diện quản trị Web hiện tại.
- Phiên trợ lý native đăng nhập qua JWT của Django và giữ token trong bộ nhớ của phiên Expo. Tài khoản cùng email sẽ đọc cùng lịch sử trên Web. Phiên native và phiên trong WebView của cửa hàng cần xác thực riêng.
- Mặc định giữ 30 ngày kể từ lần cập nhật cuối, đổi bằng `SHOP_ASSISTANT_RETENTION_DAYS`. Lập lịch chạy `python manage.py purge_shopping_assistant` hằng ngày để xóa vật lý hội thoại đã hết hạn. Cơ sở dữ liệu thay đổi bằng `shopping_assistant.0001_initial`; migration này tạo ba bảng mới. Khi rollback ứng dụng, giữ bảng để bảo toàn lịch sử.
- Giới hạn 20 lượt gửi/phút theo tài khoản hoặc IP dùng Django cache. Khi chạy nhiều tiến trình, cấu hình cache dùng chung để hạn mức áp dụng trên toàn bộ instance.

## Kịch bản kiểm thử

- Backend PostgreSQL: `python -m pytest -q` gồm chính tả, thiếu mẫu, đổi mẫu, size/màu hết hàng, dữ liệu mới sau đổi tồn, timeout Gemini mô phỏng, lọc thông tin liên hệ, phân quyền hội thoại, quyền Admin, lưu giữ và checkout COD gửi lặp.
- Web: `npx vitest run`, `npm run build`. Có thể chạy E2E riêng với `VITE_API_ORIGIN=http://127.0.0.1:8103` cho Vite cổng `5276`, `DJANGO_CORS_ALLOWED_ORIGINS=http://127.0.0.1:5276` cho pytest, rồi `python -m pytest -q e2e/test_shopping_assistant.py --liveserver=127.0.0.1:8103` từ `backend/`.
- Expo: `npm run typecheck` và `npx expo export --platform android --platform ios`. Kiểm trên thiết bị thật bằng cùng tài khoản trên Web và Expo, chọn một SKU, báo giá COD và xem phản hồi nhân viên.

## Tệp triển khai

- Backend mới tại `backend/apps/shopping_assistant/` gồm `catalog.py`, `provider.py`, `models.py`, `views.py`, `urls.py`, `migrations/0001_initial.py` và lệnh `purge_shopping_assistant`. Luồng đơn cập nhật ở `backend/apps/orders/views.py` và `serializers.py`, khai báo app ở `backend/config/settings.py`, `urls.py` và mẫu cấu hình tại `backend/.env.example`.
- Web thêm `ShoppingAssistant.tsx`, `AssistantCheckout.tsx`, `shoppingAssistant.css` và `AdminAssistantPage.tsx`. Điểm vào thay đổi ở `CustomerLayout.tsx`, `AdminLayout.tsx`, `AppRouter.tsx`; dùng lớp gọi API tại `mockApi.js` và hiển thị ghi chú ở `AdminPages.tsx`, `OrdersPages.tsx`.
- Expo thêm `NativeShoppingAssistant.tsx` và `services/assistant.ts`; kết nối từ `app/_layout.tsx` và đồng bộ `package.json`/`package-lock.json`.
- Kiểm thử mới tại `backend/tests/test_shopping_assistant.py` và `backend/e2e/test_shopping_assistant.py`.
