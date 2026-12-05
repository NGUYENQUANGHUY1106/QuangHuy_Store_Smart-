# Triển khai Quang Huy Sport

Phương án khởi điểm là Render Free Static Site cho Vite, một Render Free Web Service chạy Django ASGI/Daphne và Supabase Free PostgreSQL chung cho Web và Mobile. Dùng domain do Render cấp và để AI provider tắt lúc đầu. Các dịch vụ miễn phí có giới hạn tài nguyên và có thể ngủ. Với checkout và hỗ trợ khách hàng thật, đo thời gian đánh thức và xác nhận quy trình xử lý khi hệ thống gián đoạn. [Render Free](https://render.com/docs/free) · [Supabase Free](https://supabase.com/pricing).

## Thiết lập lần đầu

1. Xác nhận dự án và khu vực hosting. Ưu tiên dịch vụ có vùng gần nhau. Tạo Supabase riêng cho môi trường thử nghiệm trước. Chọn endpoint PostgreSQL direct hoặc Session Pooler để migration và sao lưu, kiểm tra quyền schema và TLS. Tắt **Enable Data API** trong phần Data API của Supabase, vì Web và Mobile đi qua Django. Kiểm tra các quyền cấp sẵn trên schema và giữ thông tin kết nối trong dashboard hoặc secret manager. [Kết nối Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Tắt Data API](https://supabase.com/docs/guides/api/securing-your-api#disable-the-data-api).
2. Áp dụng schema Django bằng `python manage.py migrate --noinput` với biến môi trường của DB đích được đặt qua secret manager. Sau đó kiểm tra `python manage.py migrate --check`. DB do Django quản lý. Nếu import catalog đang có, xuất riêng các bản ghi thương hiệu, danh mục, sản phẩm, biến thể, ảnh và tồn kho đã duyệt để giữ quan hệ FK. Catalog và avatar có dữ liệu ảnh trong PostgreSQL. Đơn hàng, người dùng, chat, JWT blacklists và voucher thử nghiệm cần loại khỏi dữ liệu công khai. Khởi tạo admin mới bằng `python manage.py createsuperuser` sau khi nạp schema.
3. Sau khi PR Production được duyệt và đã có trên `master`, dùng `render.yaml` để tạo hai dịch vụ Render kết nối repo. Blueprint Sync có thể tạo dịch vụ và khởi động lần đầu. Chỉ bấm sau khi DB và env đã sẵn sàng. Giữ Auto-Deploy ở Off tại Render. Chọn HTTPS cho mọi domain và subdomain mình vận hành dưới host API trước khi dùng header HSTS của cấu hình này. Không gửi tên miền vào preload nếu chưa sẵn sàng.
4. Backend đặt `APP_ENV=production`, `DJANGO_DEBUG=false`, `DJANGO_TRUST_PROXY_HTTPS=true` trên ingress quản lý, `POSTGRES_SSLMODE=require` hoặc `verify-full` khi đã cấu hình CA. `DJANGO_ALLOWED_HOSTS` chứa hostname của API, không kèm scheme. `DJANGO_CORS_ALLOWED_ORIGINS`, `DJANGO_CSRF_TRUSTED_ORIGINS` và khi cần `PRODUCT_CHAT_ORIGINS` dùng HTTPS origin của web. Blueprint tin `CF-Connecting-IP` vì ingress công khai Render ghi đè header này. Tắt `AUTH_TRUST_CLOUDFLARE_CLIENT_IP` khi chạy local hoặc đổi sang ingress chưa kiểm chứng. Khi khởi động, kiểm tra TLS, HSTS, CORS, WebSocket và rate limit từ hai mạng khác nhau. [IP thật phía Render](https://render.com/articles/host-pocketbase-on-render#making-pocketbase-see-the-real-client-ip).
5. Điền `VITE_API_ORIGIN` bằng HTTPS origin của API và build lại web. Mobile đặt `EXPO_PUBLIC_API_BASE_URL` và `EXPO_PUBLIC_WEB_BASE_URL` thành origin HTTPS tương ứng. Cả ba giá trị được công khai trong bundle. Giữ Expo Go/dev build cho thử nghiệm. Các thay đổi native cần bản build mới; EAS Update chỉ phù hợp với JS/assets tương thích runtime khi đã thiết lập EAS và kênh. [Expo runtime versions](https://docs.expo.dev/eas-update/runtime-versions/).
6. Thử các mục trong [checklist nghiệm thu](PRODUCTION_CHECKLIST.md) và cấu hình cổng GitHub tại [CI/CD](CI_CD_GUIDE.md). Luồng nhận tiền thật chỉ mở sau khi xác nhận ngân hàng, webhook Live, chính sách đối soát và thử nghiệm riêng.

## Biến nhạy cảm

| Nơi đặt | Tên | Phạm vi |
| --- | --- | --- |
| Render backend | `DJANGO_SECRET_KEY`, `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Kết nối runtime; dùng role ứng dụng ít quyền nếu nền tảng hỗ trợ. |
| Render backend, nếu bật AI hoặc Redis | `GEMINI_API_KEY`, `REDIS_URL`, `AUTH_REDIS_URL` | Giữ ở backend. Cấu hình `AI_TRUSTED_PROXY_HOPS` và `AUTH_TRUSTED_PROXY_HOPS` chỉ khi đã xác minh số proxy tin cậy. |
| Môi trường sandbox riêng | `SEPAY_TEST_ACCOUNT_NUMBER`, `SEPAY_TEST_WEBHOOK_SECRET` | Chỉ SePay thử nghiệm. |
| GitHub Production | Xem [CI/CD](CI_CD_GUIDE.md) | Role có quyền backup/migration. Giữ khóa Django dành cho lệnh quản trị riêng với khóa runtime. |

Không đính kèm `.env`, file dump rõ, khóa, token hoặc mật khẩu lên GitHub, chat hay log. Xoay thông tin từng xuất hiện trong ảnh hoặc lịch sử Git trước khi đưa hệ thống lên mạng.

## Vận hành

Theo dõi `/health` qua HTTPS, số lỗi 5xx, độ trễ checkout/catalog, RAM/CPU Render, kết nối/dung lượng Supabase và quota Gemini nếu được bật. Dùng log của hosting và thông báo GitHub Actions; giữ mã tham chiếu lỗi để đối soát. Chọn chu kỳ backup theo mức dữ liệu cửa hàng có thể chấp nhận mất; sao lưu được mã hóa có thể tải về khi run thành công và lưu ở nơi tách khỏi repo. Phục hồi sang DB cách ly rồi xác minh ảnh, kho, đơn và migrations trước khi đổi kết nối. Sau khi có dữ liệu khách thật, cần lịch backup riêng với các lần deploy. [Supabase Backup](https://supabase.com/docs/guides/platform/backups).
