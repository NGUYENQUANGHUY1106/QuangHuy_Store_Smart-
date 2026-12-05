# Rà soát bảo mật và sẵn sàng Production

QHS-041 · NFR-SEC-001/002 · FR-AUTH-001, FR-ADM-001, FR-ORD-001 · 05/12/2026.

Bản rà soát dựa trên `master` tại `8cd1bbb` và thay đổi trên nhánh `feature/QHS-041-production-readiness`. Phạm vi gồm React 19/Vite 8, Django 5.2 LTS/DRF với PostgreSQL/Django ORM, ASGI Daphne/Channels, SePay Test mode, trợ lý mua sắm và Expo Router/React Native. Web và Mobile dùng một API; các màn hình giao dịch và Admin của Expo sử dụng WebView giới hạn origin. Giỏ, đơn, tồn và hội thoại trợ lý lưu PostgreSQL. Bản Production dự kiến dùng Python 3.13.18, cần kiểm build trên Render. [Bản vá Python](https://www.python.org/downloads/release/python-31318/).

| Mức độ | Phát hiện và vị trí | Xử lý |
| --- | --- | --- |
| High | Báo cáo Gitleaks phát hiện một `backend/.env` trong commit lịch sử `bec0dc9`. Thông tin xác thực cũng xuất hiện trong ảnh chụp IDE trước đó. | Repo hiện theo dõi các file mẫu. Chủ dự án cần đổi Django secret, mật khẩu PostgreSQL và Admin, thu hồi Gemini key đã lộ. Dùng khóa mới cho Production. Lịch sử Git giữ nguyên để chủ dự án quyết định xử lý sau khi xoay khóa. Hai cảnh báo còn lại trỏ vào đường dẫn file thiết kế Figma. Rà quyền chia sẻ tài liệu đó nếu chứa thông tin nội bộ. |
| High | DRF 3.16.1 và Pillow 12.3.0 có cảnh báo dependency. Expo kéo phiên bản `minimatch` có cảnh báo. | Cập nhật DRF 3.18.3, Pillow 13.0.0 và `minimatch` 11.0.10. `pip-audit` và `npm audit` đạt, bổ sung CI. Các phiên bản stubs tiếp tục tương thích với Django 5.2, được kiểm bằng mypy. |
| High | `apps/orders/views.py` trước đây chấp nhận phương thức demo và có thể đánh dấu đơn đã trả tiền dù website public. | `APP_ENV=production` luôn tắt các phương thức mô phỏng, từ API đến giao diện checkout. SePay Test chỉ chạy ở môi trường phát triển/thử nghiệm. Dữ liệu lịch sử có thể còn đơn đã thanh toán qua phương thức mô phỏng. |
| Medium | Luồng đăng nhập, đăng ký và refresh chưa giới hạn tần suất. Sau khi đổi mật khẩu, access và refresh cũ vẫn có thể dùng. | Giới hạn theo IP, đăng nhập thêm giới hạn theo email đã băm, cache Redis tùy chọn và dừng xác thực nếu cache hỏng. Django kiểm tra password claim với access và refresh. Người đang dùng token phát hành trước thay đổi phải đăng nhập lại. |
| Medium | `apps/product_chat/store.py` lưu chat trực tiếp vào bộ nhớ của một tiến trình, có giới hạn và TTL. | Một tiến trình Daphne cho bản thử nghiệm. Chat mất khi restart, redeploy hoặc Free Service ngủ. Dùng PostgreSQL cho lịch sử và Redis để phân phối sự kiện nếu cần vận hành bền vững. Phần thay đổi cơ chế giữ lịch sử còn mở. Lịch sử trợ lý mua sắm có lưu PostgreSQL theo chính sách riêng. |
| Medium | `apps/identity/serializers.py` có lớp đổi mật khẩu nhưng chưa có hành trình đổi/khôi phục đầy đủ qua API thực tế. | Admin có thể đổi thông qua Django khi cần hỗ trợ. Chốt phương án email xác minh/khôi phục trước khi mở bán. |
| Medium | Chính sách giữ dữ liệu khách hàng, quy trình khôi phục với dữ liệu vận hành, liên hệ hỗ trợ và quyền ảnh catalog cho web công khai cần chủ dự án chốt. | Chuẩn bị DB mới chỉ nhập danh mục được phép xuất bản. Dùng một tài khoản Admin mới và xác minh quy trình backup, hỗ trợ, quyền ảnh trước khi công khai. |
| Low | Hai danh sách đơn truy vấn bản ghi thanh toán riêng cho từng đơn SePay. Bảng Admin thiếu phân trang. | Nạp bản ghi SePay cùng truy vấn danh sách; response giữ cấu trúc cũ. Theo dõi P95 catalog/checkout và chi phí truy vấn, ưu tiên phân trang khi có số liệu. Build Vite ghi nhận chunk JS chính 485,39 KB / 140,64 KB gzip và chunk tra địa chỉ tải theo nhu cầu 407,20 KB / 115,36 KB gzip. |

## Kiểm soát được rà soát

- API Admin do Django xác thực role. Địa chỉ, giỏ hàng, chi tiết đơn và các luồng đánh giá áp dụng phạm vi người sở hữu. Backend kiểm tra giá, tồn, trạng thái thanh toán và dữ liệu ghi qua serializers, Django ORM và giao dịch PostgreSQL. Kiểm thử có quyền, phiên và tranh chấp kho.
- SePay Test xác thực HMAC, mã thanh toán, tài khoản, số tiền và xử lý giao dịch lặp. Live vẫn cần tích hợp/thẩm định riêng. Xác nhận COD và xác nhận thanh toán là các trạng thái độc lập.
- CORS chỉ cho phép origin cấu hình. JWT Web sống trong phiên trình duyệt hoặc WebView; luồng native hiện không nhận JWT qua bridge. WebView giới hạn origin tin cậy. WebSocket kiểm tra origin và quyền qua JWT trên kết nối, log lỗi phía server dùng mã tham chiếu.
- Trợ lý lấy giá và tồn từ catalog, bị giới hạn lượt, yêu cầu người dùng chốt trước khi tạo đơn COD. Production mặc định tắt AI provider trong Blueprint. Nếu bật, cấu hình Redis riêng, provider ở backend, và rà thời hạn giữ hội thoại. Kiểm thử provider bằng phản hồi dựng sẵn không chứng minh chất lượng hoặc hạn mức Gemini thật.
- `check --deploy --fail-level WARNING` đạt với profile Production, dùng hostname thử nghiệm và kiểm cấu hình. PostgreSQL TLS đến Supabase và proxy header của Render cần xác minh tại môi trường đích.

## Trạng thái

**Review.** Kiểm tra local và cấu hình CI/CD ghi tại [CI/CD](CI_CD_GUIDE.md). Nghiệm thu iPhone, tải đồng thời, cloud, giao dịch thật và khôi phục từ bản sao vận hành còn mở. [Checklist](PRODUCTION_CHECKLIST.md).
