# Đối chiếu Web và Mobile

Ngày 28/11/2026 · Đề xuất triển khai mobile được chủ dự án giao trực tiếp · Phụ thuộc API và quyền hiện hữu của QHS-005, 009, 011, 012–022, 035 và 039.

Phạm vi khảo sát gồm [route](../frontend/src/routes/appRoutes.ts), [AppRouter](../frontend/src/app/AppRouter.tsx), layout và component Customer/Admin, `frontend/src/pages/`, `frontend/src/context/`, [API client](../frontend/src/services/mockApi.js), URL, serializer, WebSocket, dịch vụ và các cổng test backend. Hợp đồng tại [API_CONTRACTS.md](../docs/03_Design/API_CONTRACTS.md). Dữ liệu hoạt động dùng server hiện có. Trạng thái trong bảng ghi cách triển khai, không phải kết quả nghiệm thu trên điện thoại thật.

## Customer

| Web / Route | Phiên bản mobile | Trạng thái |
|---|---|---|
| C01 Trang chủ, nhóm danh mục, hero xoay và tủ giày tương tác | Trang chủ dùng chung vòng xoay của web với ảnh tách nền, đèn rọi, hiệu ứng thu phóng theo vị trí, vuốt ngang và điều khiển trước/sau. Tủ giày/phụ kiện dùng giao diện native, có chọn kệ, phân trang và mở chi tiết | Native + WebView |
| C02–05 Catalog/category, live suggestions, kết quả, filter/sort, phân trang | Tab **Tìm sản phẩm**, ảnh/tên từ API, giá/size/màu/thương hiệu/tồn kho, phân trang; lối vào qua danh mục native | Native |
| C06–09 Chi tiết, ảnh theo màu, giá theo SKU, tồn, size, số lượng, mua ngay, hướng dẫn size, gallery và quick view | Chi tiết, ảnh và mở ảnh lớn native; mua ngay truyền chính xác slug, SKU và số lượng sang checkout; quick view trong tủ giày và hướng dẫn size mở tại cửa hàng | Native + WebView |
| C10–12 Thương hiệu, FAQ, liên hệ/hỗ trợ; bài viết ngoài manifest C | Lối mở tương ứng trong **Tài khoản** và điều hướng web; contact form web đang mô phỏng | WebView; gửi liên hệ thật chưa có ở backend |
| C13–14 Đăng nhập, tạo tài khoản, đăng xuất/refresh | Biểu mẫu Customer mở trong tab Tài khoản. Đăng nhập thường đưa Customer về Trang chủ hoặc đích mua sắm đang chờ. Cổng Admin có trang riêng và dùng chung API JWT. Mỗi thiết bị có phiên riêng | WebView |
| C15–17 Quên, đặt lại mật khẩu, xác minh email | Route web có thể xem trong app. Không có dịch vụ gửi/xác minh/reset thật ở backend hiện tại | Chưa có nghiệp vụ thật ở Web |
| C18–22 Thêm/xóa/đổi số lượng, giỏ khách, merge khi đăng nhập, voucher, báo giá, checkout COD, mua ngay và trang thành công | Luồng giỏ hàng và checkout dùng đúng web trong app. Django xác nhận giá, tồn, phí, voucher và idempotency. Nút thêm giỏ từ màn native mở chi tiết web để chọn lại biến thể | WebView, có điểm vào mua ngay native |
| C23 Thanh toán sandbox | Route web ghi chưa kích hoạt, app dùng COD | Chưa có nghiệp vụ thật ở Web |
| C24–28 AI thử đồ, consent, upload/process/result | Route web là mô phỏng/giới thiệu. App không đưa ra kết quả suy luận giả | Chưa có nghiệp vụ thật ở Web |
| C29–33, C39 Hồ sơ, avatar, địa chỉ, đổi mật khẩu | Các mục **Tài khoản** mở đúng màn. API ownership và validation do Django thực hiện | WebView |
| C34–36 Lịch sử, lọc/trạng thái, chi tiết đơn, hủy và xác nhận | **Đơn hàng của tôi** mở nguyên luồng. Route `/track-order` web là tra cứu mô phỏng; dùng đơn cá nhân để xem dữ liệu thật | WebView; tra cứu khách chưa có nghiệp vụ thật |
| C37–38 Đánh giá, avatar, ảnh biến thể đã mua, sao, phản hồi | Danh sách đọc native. Viết/reply và nút từ đơn hoàn thành dùng web; kiểm quyền theo order item ở server. Route lịch sử độc lập phụ thuộc giao diện web hiện có | Native + WebView |
| Ngoài manifest C, chat sản phẩm và inbox | Mở chi tiết web để gắn sản phẩm khi chat. Gửi/nhận, typing, receipt và reconnect theo giao thức WebSocket gốc | WebView; cần cùng tiến trình ASGI |
| C40 Wishlist, C41 voucher cá nhân, C42 thông báo | C41 hướng dẫn dùng voucher thật qua giỏ. Wishlist và thông báo hiện vẫn dùng nội dung mẫu trên web | C41 WebView; C40/C42 chưa có nghiệp vụ thật |
| S01–05 404, 403, lỗi hệ thống, offline và xác nhận | WebView giữ các route trạng thái. Native có loading, rỗng, báo lỗi, retry và pull-to-refresh | Native + WebView |

## Admin

| Web / Route | Phiên bản mobile | Trạng thái |
|---|---|---|
| A01–02 Login admin và dashboard | **Tài khoản → Khu vực quản trị** mở portal toàn màn hình, với header và menu riêng. Django trả role và kiểm quyền API. Theo dõi báo cáo, lọc ngày/kỳ, top SKU | WebView |
| A03–07 Sản phẩm, CRUD, màu/size, SKU và upload/đổi ảnh | React Admin qua WebView, giữ validation, optimistic revision và API media. Xuất nhập ảnh qua chọn tệp của WebView; cần test picker OS thật | WebView |
| A08–09 Tồn và giao dịch kho | React Admin dùng inventory balances/movements/adjust | WebView |
| A10–12 Đơn hàng, lọc, chi tiết, chuyển trạng thái | React Admin dùng order list/detail/transition | WebView |
| A13–17 Danh mục, thương hiệu, người dùng | React Admin qua WebView, lưu/thay đổi qua API đã phân quyền | WebView |
| A18–19 Báo cáo doanh thu, top sản phẩm | Dữ liệu thật có trong dashboard A02; route báo cáo riêng rơi vào màn admin mẫu | Dashboard WebView; trang riêng chưa có nghiệp vụ mới |
| A20–21 Voucher | Quản lý voucher hiện tại, dùng cùng quy tắc/giá trị phía Django | WebView |
| A22–23 Review admin | Kiểm duyệt và trả lời thật tại A22. Route chi tiết A23 riêng dùng màn mẫu; chi tiết nghiệp vụ xem ngay trong A22 | A22 WebView |
| Ngoài manifest A, tin nhắn quản trị | `/admin/messages` dùng chat WebSocket gốc, chung inbox và trạng thái trong cùng tiến trình backend | WebView |
| A24–30 Tác vụ AI, audit, cài đặt, banner, thông báo/jobs | Route WebView tương ứng theo React Router. Source web đang dùng AdminGenericPage, chưa có API nghiệp vụ cho các màn này | Chưa có nghiệp vụ thật ở Web |

## Kiến trúc và giới hạn

- Native đọc `/categories`, `/brands`, `/products`, `/products/{slug}`, `/search/suggestions` và `/products/{slug}/reviews`. Django vẫn chịu trách nhiệm giá, tồn và phân quyền. Sau khi sản phẩm thay đổi trên web, kéo xuống để tải lại dữ liệu từ server.
- WebView chỉ nạp origin được cấu hình. Bridge chỉ đồng bộ tên hiển thị và trạng thái vai trò để trình bày menu native. JWT tiếp tục nằm trong phiên web. Django xác minh quyền. Một số màn quản trị nhiều cột còn phụ thuộc bố cục responsive của React Admin và cần kiểm trên thiết bị thật.
- Chat hiện dùng bộ nhớ tiến trình, có TTL theo cấu hình backend. App và web chia sẻ lịch sử khi cùng kết nối một backend đang chạy; restart backend không giữ lịch sử.
- Các mock page của web vẫn có thể nhìn thấy qua điều hướng web. Chúng không được tính là nghiệp vụ thật. Chưa đạt nghiệm thu UI native tương đương cho toàn bộ Customer/Admin.
- Mã app nằm dưới `mobile/`. Bản chỉnh ngày 29/11/2026 thêm lớp trình bày web riêng cho WebView và đồng bộ trạng thái tài khoản với app. Không thay backend hoặc database schema.

## Kiểm chứng local

| Lệnh / kiểm tra | Kết quả |
|---|---|
| `npm test` với hai origin LAN | **PASS 4/4**, gồm URL cùng origin, tham số mua ngay, ảnh theo màu và kết nối catalog/ảnh/review thật |
| `npm run typecheck`, `npx expo install --check`, `npx expo-doctor` | **PASS**, Expo Doctor 20/20 |
| `npx expo export --platform android --platform ios` | **PASS**, sinh hai bundle Hermes |
| `npm audit --omit=dev` | **PASS**, npm báo 0 lỗ hổng |
| `pytest` với PostgreSQL 18.6, `npx vitest run`, `npm run build` của web | **PASS** 56/56 backend, 28/28 frontend và build web |
| Chrome 390 px qua origin LAN | **PASS** ảnh sản phẩm tải từ API, khách vào admin được chuyển đăng nhập, API đơn admin trả 401 |
| Expo Go SDK 58, Android 35 Emulator | **PASS** khởi động từ Metro localhost qua ADB, điều hướng Trang chủ/Tìm sản phẩm/Cửa hàng/Tài khoản, cuộn đến mục quản trị và hiển thị lỗi cấu hình đúng khi thiếu origin. Ảnh tại `%LOCALAPPDATA%/QuangHuySport/mobile-android/android-home.png`. |
| `npx expo start --lan` trong phiên công cụ | **BLOCKED**. Trình chạy lệnh từ chối khởi động chế độ LAN với thông báo `blocked by policy`. Metro localhost đã phản hồi `packager-status:running`; chạy LAN từ terminal máy phát triển theo README. |
| Nghiệm thu app trên điện thoại thật | **NOT RUN**. Cần kiểm quyền bằng hai tài khoản, mua COD, upload/avatar và chat trong WebView trên Android/iOS |
