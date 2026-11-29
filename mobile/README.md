# Quang Huy Sport Mobile

Ứng dụng Android/iOS dùng Expo SDK 58, Expo Router và TypeScript. Phần khám phá sản phẩm chạy bằng React Native. Phần giao dịch và quản trị chạy trong một WebView cùng origin, dùng lại phiên đăng nhập và UI web hiện tại. Hai giao diện kết nối Django/ASGI và PostgreSQL của dự án. Xem [bảng đối chiếu](./PARITY.md).

## Chạy trên điện thoại thật

Từ thư mục gốc, cách mặc định là dùng `npm run dev:backend` và `npm run dev:all` ở hai terminal. Các lệnh cài lần đầu, cấu hình mạng và xử lý xung đột cổng nằm trong [README gốc](../README.md#chạy-web-và-mobile). Script tự cấp `EXPO_PUBLIC_API_BASE_URL` và `EXPO_PUBLIC_WEB_BASE_URL` cho Metro.

### Chạy các tiến trình riêng

Chuẩn bị Node.js 22.13 trở lên thuộc dòng LTS tương thích với SDK và [Expo Go cho SDK 58](https://expo.dev/go). Điện thoại và máy Windows cần truy cập được cùng mạng Wi-Fi.

1. Trong PowerShell chạy `ipconfig`, lấy **IPv4 của Wi-Fi**. Ví dụ `192.168.1.20`.
2. Chạy Django và Vite ở hai terminal. Nếu chúng đang chạy với địa chỉ loopback trên cùng cổng, dừng phiên cũ trước khi chạy lệnh dưới đây. Gán đúng IPv4 ở **mỗi** terminal.

   Terminal backend từ root:

   ```powershell
   $qhsIp = '192.168.1.20'
   $env:DJANGO_ALLOWED_HOSTS = "localhost,127.0.0.1,$qhsIp"
   $env:DJANGO_CORS_ALLOWED_ORIGINS = "http://${qhsIp}:5173,http://127.0.0.1:5173"
   $env:PRODUCT_CHAT_ORIGINS = $env:DJANGO_CORS_ALLOWED_ORIGINS
   cd backend
   ..\.venv\Scripts\python.exe manage.py runserver "${qhsIp}:8000" --noreload
   ```

   Terminal frontend từ root:

   ```powershell
   $qhsIp = '192.168.1.20'
   $env:VITE_API_ORIGIN = "http://${qhsIp}:8000"
   cd frontend
   npm.cmd run build
   npm.cmd run preview -- --host $qhsIp --port 5173 --strictPort
   ```

   Dùng trình duyệt trên điện thoại kiểm tra `http://192.168.1.20:8000/health` và `http://192.168.1.20:5173/login` trước khi mở Expo. Bản preview phục vụ các tệp đã build để WebView tải ổn định. Chạy lại `npm.cmd run build` sau khi sửa giao diện web. Nếu không truy cập được, kiểm tra IP Wi-Fi, chế độ cô lập thiết bị trên router và quyền truy cập mạng Private của Windows Firewall. Chạy **cùng một tiến trình Django** cho cả app và web nếu muốn cả hai nhìn thấy cùng phiên chat cục bộ.

3. Trong terminal thứ ba từ root:

   ```powershell
   cd mobile
   npm.cmd ci
   Copy-Item .env.example .env
   ```

   Sửa `mobile/.env` bằng IP thật:

   ```dotenv
   EXPO_PUBLIC_API_BASE_URL=http://192.168.1.20:8000
   EXPO_PUBLIC_WEB_BASE_URL=http://192.168.1.20:5173
   ```

   Rồi chạy:

   ```powershell
   npx.cmd expo start --lan
   ```

   Quét QR bằng Expo Go trên Android hoặc Camera trên iOS. Nếu dùng Git Bash hoặc terminal không chặn shim PowerShell, chạy `npx expo start --lan`. Expo tunnel chuyển kết nối tới Metro, còn Django và Vite vẫn cần IP LAN hoặc URL đã deploy. Biến `EXPO_PUBLIC_*` dành cho URL công khai, không lưu mật khẩu hay token.

   Trang chủ mobile tải vòng xoay giày từ `/mobile/boot-showcase` trên origin `EXPO_PUBLIC_WEB_BASE_URL`. Nếu bản web preview đang dùng build cũ, chạy lại `npm.cmd run build` ở terminal frontend và mở lại app trong Expo Go.

## Sau khi deploy web

Đặt hai biến `EXPO_PUBLIC_*` thành origin HTTPS thật. Web phải được build với `VITE_API_ORIGIN` trỏ về Django, và origin web cần có trong các cấu hình CORS/WebSocket của backend. Android và iOS giữ phiên web riêng với trình duyệt desktop; đăng nhập bằng tài khoản chung. Điều hướng trong WebView giữ một phiên `sessionStorage`. Nếu hệ điều hành đóng tiến trình ứng dụng hoặc renderer, phiên có thể cần đăng nhập lại như khi đóng tab web.

## Kiểm tra

```powershell
npm.cmd run typecheck
npm.cmd test
npx.cmd expo install --check
npx.cmd expo-doctor
npx.cmd expo export --platform android --platform ios
```

Test kết nối trong `npm test` chạy khi đã khai báo `EXPO_PUBLIC_API_BASE_URL` trong môi trường shell và backend có catalog thật. Khi không khai báo, chỉ chạy hai test thuần về URL và lọc ảnh theo biến thể. `expo export` kiểm tra bundle JavaScript hai nền tảng; chưa thay cho kiểm thử runtime trên thiết bị hoặc bản cài riêng.

Khi có thiết bị, kiểm tra lần lượt tìm kiếm, đổi màu và ảnh, mua COD, tải lại đơn trên web, tải ảnh avatar, chat hai chiều và truy cập quản trị bằng tài khoản CUSTOMER/ADMIN. Bảng [PARITY.md](./PARITY.md) ghi phạm vi, những luồng dùng WebView và việc còn chờ nghiệm thu.
