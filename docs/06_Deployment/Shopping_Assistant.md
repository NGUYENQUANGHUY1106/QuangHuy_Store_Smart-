# Trợ lý mua sắm Quang Huy Sport

QHS-038 · FR-AI-001 / FR-CAT-001 / FR-ORD-001 · QHS-038-AC1 catalog và ngữ cảnh; AC2 COD và phân quyền; AC3 Admin, Expo và vận hành. Dùng catalog QHS-009, giỏ QHS-012, checkout P0 và vai trò Django. Quy tắc voucher theo DEC-015. Các chính sách cửa hàng cần được nhập và duyệt bởi quản trị viên trước khi công bố.

## Chạy trên máy phát triển

1. Thêm `SHOP_ASSISTANT_GEMINI_KEY` và `SHOP_ASSISTANT_GEMINI_MODEL` vào `backend/.env` nếu cần bật Gemini. Model phải hỗ trợ Function Calling. Giữ khoá ở backend, dùng hạn mức của tài khoản Google và không đưa khoá vào `.env` của Web hay Mobile.
2. Từ thư mục gốc chạy `npm.cmd ci --prefix frontend` và `npm.cmd ci --prefix mobile` nếu chưa có dependencies. Từ `backend/` chạy `..\.venv\Scripts\python.exe manage.py migrate`.
3. Từ root chạy `npm run dev:backend` trong terminal thứ nhất và `npm run dev:all` trong terminal thứ hai. Khởi động lại backend nếu trước đó vẫn chạy bản cũ. Web dùng nút trợ lý ở góc dưới; Expo dùng giao diện React Native. Admin vào **Trợ lý mua sắm** trong sidebar.
4. Trên Web hoặc Expo, bật **Dùng Gemini để hiểu yêu cầu và tư vấn**. Thử `có Nike size 43 ko`
   rồi hỏi `mẫu thứ hai còn màu nào`. Khi Gemini lỗi hoặc thiếu cấu hình,
   Django vẫn hỗ trợ tìm catalog và tiếp tục checkout cục bộ.

## Hoạt động và dữ liệu

### Đặt hàng bằng tin nhắn

Hỏi mẫu giày, màu và size, rồi nhắn `Lấy cho tôi 2 đôi`. Trợ lý hỏi tiếp số lượng hoặc thông tin còn thiếu. Nếu có địa chỉ mặc định, trợ lý đưa thẳng vào bản xem trước. Nếu có nhiều địa chỉ và chưa đặt mặc định, chọn số thứ tự hoặc dùng nút trong chat. Khi chưa có địa chỉ, trợ lý hỏi các trường còn thiếu. Kiểm tra thẻ xem trước COD, rồi bấm **Xác nhận đặt hàng** hoặc gửi cùng nội dung. Bot dùng checkout Django để tạo đơn, gửi phiếu xác nhận COD và liên kết theo dõi trong chat. Có thể nhập `ghi chú: …`, `voucher: MÃ` hoặc `đổi địa chỉ` trước khi xác nhận. Khách cần đăng nhập. Các câu trả lời dùng để thu thập địa chỉ được che khỏi lịch sử chat và xử lý tại Django. Phiếu này phục vụ xác nhận đơn, chưa có phát hành hóa đơn điện tử hay gửi email.

Khi bot hỏi thông tin giao hàng, bạn có thể gửi chung theo mẫu `Tên: Nguyễn Văn A; SĐT: 09xxxxxxxx; địa chỉ: số nhà, đường, tỉnh/thành` bằng số điện thoại của người nhận. Nếu tồn kho giảm, bot hỏi lại số lượng và dùng lại địa chỉ đã nhập. Nếu giá thay đổi, bot yêu cầu lấy báo giá mới và xác nhận lại. Sau khi đặt hàng, nút **Theo dõi đơn hàng** trong Expo mở chi tiết qua luồng tài khoản cửa hàng.

- `GET /shopping-assistant` đọc hội thoại của tài khoản hoặc lấy hội thoại khách qua `X-Assistant-Conversation`. `POST /shopping-assistant` tiếp nhận lượt chat, tạo hội thoại mới hoặc chọn mẫu. Tài khoản đăng nhập có thể mở lịch sử gần nhất trên Web và Expo. Khách được xem catalog. Checkout và yêu cầu nhân viên cần đăng nhập.
- Gemini có thể trả lời kiến thức chung, giữ bốn lượt hỏi/đáp gần nhất và
  gọi nhiều công cụ Gemini Function Calling. Django kiểm chứng đầu vào và
  truy vấn công khai cho catalog (tìm, lọc giá/màu/size, xem chi tiết, tồn kho,
  so sánh và gợi ý), voucher theo mã và chính sách đã công bố.
- Dữ liệu giỏ, tổng tiền, đơn và địa chỉ được xử lý cục bộ. Công cụ có thể
  chuẩn bị bản nháp COD, thêm biến thể đã xác thực vào giỏ của người đăng nhập, mở trang theo dõi/hủy đơn và đưa khách đến giỏ để sửa/xóa. Thẻ sản phẩm gắn thao tác thêm giỏ, xem chi tiết và mua ngay.
  Đặt COD cần xác nhận cuối qua nút hoặc tin nhắn. Đơn đã tạo chỉ có thể hủy
  theo nghiệp vụ hiện tại trên trang đơn hàng.
- Khi bật Gemini, câu hỏi tư vấn và phần lịch sử AI giới hạn được gửi Google.
  Luồng nhập thông tin giao hàng, nhân viên và kết quả đọc dữ liệu cá nhân
  giữ ở Django. Bộ lọc email, số điện thoại và từ khóa thông tin riêng tư có
  giới hạn. Tránh gửi dữ liệu nhạy cảm trong hội thoại tư vấn.
- Mỗi lượt gọi tối đa 3 yêu cầu Gemini, tối đa 4 công cụ mỗi lần và 800 token
  đầu ra mỗi yêu cầu. `SHOP_ASSISTANT_AI_REQUESTS_PER_DAY` mặc định 60 lượt
  gọi provider trên cửa sổ 24 giờ của Django cache, đặt 0 để tắt. Dùng cache
  chia sẻ và hạn mức cứng bên Google khi triển khai nhiều worker.
  [Tài liệu Gemini Function Calling](https://ai.google.dev/gemini-api/docs/function-calling).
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


## Phạm vi hiện tại

- Phản hồi theo từng lượt với Markdown cơ bản (chữ đậm và mã nội dòng).
  Tìm kiếm web trực tiếp và streaming chưa được cấu hình.
- Chatbot dùng COD, phát phiếu xác nhận trong chat và liên kết đơn hàng.
  Không phát hành hóa đơn điện tử hay gửi email. Không có migration mới
  cho bản cập nhật Gemini nhiều công cụ.


## Bằng chứng 04/12/2026

Baseline `6dff1ec`, nhánh `feature/QHS-038-shopping-assistant`, Windows,
PostgreSQL 18.6. FR-AI-001 / FR-CAT-001 / FR-CART-001 / FR-CHK-001 /
FR-ORD-001, QHS-038-AC1/AC2/AC3.

| Kiểm tra | Kết quả |
| --- | --- |
| Django `python -m ruff check .`, `python -m mypy config apps tests`, `python manage.py makemigrations --check --dry-run` | PASS, không đổi schema |
| `python -m pytest -q` | PASS 65/65, gồm công cụ nhiều lượt, lịch sử và từ chối báo giá cũ |
| `python -m pytest -q e2e/test_shopping_assistant.py --liveserver=127.0.0.1:8103` | PASS 1/1 trong Chrome, mô phỏng mất phản hồi tạo đơn và gửi lại cùng khóa |
| Web `npm run lint`, `npm run typecheck`, `npx vitest run`, `npm run build` | PASS, Vitest 32/32, lint còn cảnh báo có sẵn |
| Expo `npm run typecheck`, `npx expo export --platform android --platform ios` | PASS, xuất cả hai bundle |
| Expo `npm test` với `EXPO_PUBLIC_API_BASE_URL` trỏ vào Django qua địa chỉ LAN | PASS 4/4, gồm API catalog và ảnh thật |
| Gemini cấu hình backend, câu hỏi thử về Nike size 43 qua `assistant_turn` | PASS, hai HTTP 200 và ba thẻ từ catalog PostgreSQL |
| Expo trên iPhone/Android vật lý | NOT RUN |


## QHS-038 — Ghi nhớ biến thể và mua hàng qua chat

Trước đây mỗi lượt có thể ghi đè bộ lọc màu/size từ kết quả catalog.
Web và Expo lưu lựa chọn trên thẻ ở client nên backend không biết khách
vừa chọn gì. Tên model đôi khi chứa cả chuỗi `size 43` do Gemini gộp vào
`query`, dẫn đến không tìm thấy SKU dù catalog có hàng.

- Trạng thái hiện lưu sản phẩm, màu/size, SKU đã đối chiếu, số lượng,
  danh sách vừa gợi ý, giỏ, bước checkout, địa chỉ và phương thức giao/thu
  khi có. Bản nháp dùng khóa báo giá và chỉ thành đơn sau xác nhận.
- `POST /shopping-assistant` nhận lựa chọn thẻ bằng `product`, `variant_id`,
  `quantity`. Backend kiểm quan hệ sản phẩm–biến thể. Response có
  `selection` và `selection_card` để hai client cập nhật thẻ hiện tại.
  Địa chỉ lựa chọn/xem trước chỉ xuất hiện trong response khách sở hữu;
  lịch sử nhân viên và payload Gemini không chứa các trường đó.
- Thử lần lượt `Tôi muốn mua Nike Phantom`, `Màu đen`, `Size 42 nhé`,
  `Lấy hai đôi`, `Thêm vào giỏ hàng`. Chức năng thêm từ tin nhắn cần đăng nhập.
- Với COD, nói `Lên đơn cho tôi`, kiểm tra tổng và địa chỉ rồi nhắn
  `Đặt luôn đi` hoặc bấm xác nhận. Với thanh toán online, trợ lý mở
  checkout hiện có để khách tự chọn. DEC-006 vẫn giới hạn thanh toán thật.

| Tình huống nghiệm thu | Kiểm tra |
| --- | --- |
| 1. Nhớ màu và size, ra đúng SKU Đen/42 | PostgreSQL integration, có cả SKU Cam/42 để đối chứng |
| 2. Thêm giỏ qua tin nhắn | PostgreSQL kiểm cart, Chrome kiểm số lượng trên header |
| 3. Có địa chỉ mặc định | Integration kiểm báo giá tự điền địa chỉ và tạo đơn sau xác nhận |
| 4. Thiếu địa chỉ | Integration kiểm từng bước hỏi tên, điện thoại, địa chỉ |
| 5. Chọn trên Product Card | Chrome chọn biến thể, backend test trao đổi lựa chọn rồi tiếp tục đặt |
| 6. Đổi size, giữ màu/số lượng | Integration kiểm SKU mới và số lượng |
| 7. Tiếng Việt có dấu | Gemini thật với câu hỏi không dấu và các thông báo fallback trong integration |
| 8. Ghi đơn vào PostgreSQL | Integration kiểm bản ghi, API/luồng đơn hiện có và kiểm thử hồi quy |
| 9. Gửi lại sau lỗi mạng | Chrome mô phỏng mất phản hồi và gửi lại cùng khóa, integration kiểm báo giá cũ |
| 10. Câu hỏi mới và nhiều ý | Gemini thật cho câu kiến thức mới, kiểm thử giao thức nhiều công cụ và câu nối tiếp |

Kết quả tại Windows/PostgreSQL 18.6, nhánh
`feature/QHS-038-shopping-assistant`, baseline `6dff1ec`:

- PASS `python -m pytest -q` 68/68, gồm 12 ca trong
  `tests/test_shopping_assistant.py`. PASS E2E 1/1 trong Chrome bằng lệnh
  ở trên. Ruff, mypy và `manage.py makemigrations --check --dry-run` đạt.
- PASS Web `npm run lint` (còn cảnh báo có sẵn), `npm run typecheck`,
  `npx vitest run` 32/32 và `npm run build`.
- PASS Expo `npm run typecheck`, `npm test` 4/4 với Django chạy qua LAN
  và `npx expo export --platform android --platform ios`.
- PASS Gemini thật qua HTTP 200 với truy vấn Nike size 43 (ba mẫu) và
  câu ngoài catalog về lý do giày cùng size có độ ôm khác nhau (có dấu).
  Đối chiếu trực tiếp catalog local xác định đúng Nike Phantom GX 2 Pro TF
  Đen / 42, tồn 12 tại thời điểm đọc. Các thử nghiệm tạo đơn dùng DB test.
- NOT RUN thiết bị Expo thật và thanh toán online đầu cuối. Chat mở
  checkout hiện có khi khách chọn online. Rollback bằng mã nguồn; giữ
  các bảng hội thoại và đơn hàng đã có.
