# Checklist trước khi mở Production

**Trạng thái QHS-041: Review.** Có cấu hình tham khảo và cổng CI/CD. Chờ môi trường đích và nghiệm thu vận hành.

| Cổng | Trạng thái | Điều kiện hoàn tất |
| --- | --- | --- |
| CI hiện có trên master | PASS | PR #7, commit merge `8cd1bbb`, bốn checks đạt. |
| Workflow mở rộng | Review | Kiểm tra local và syntax; cần run GitHub và thiết lập required checks. |
| Hạ tầng miễn phí | BLOCKED | Chủ dự án xác nhận Supabase, hai dịch vụ Render, URLs và phạm vi sử dụng. |
| Secrets và quyền | BLOCKED | Đổi khóa và mật khẩu đã xuất hiện trong ảnh/lịch sử, tạo Admin mới, giới hạn quyền DB và GitHub Environment. |
| Schema và dữ liệu | Review | Tạo DB riêng, tắt Supabase Data API, kiểm TLS và quyền role, chạy migration rồi nạp catalog, ảnh và tồn kho được duyệt. Kiểm restore và cách quay về release trước. |
| Backend và Web public | NOT RUN | Kiểm HTTPS, CORS, JWT, Admin/Customer, đơn COD, ảnh sản phẩm, tải trực tiếp route và báo sự cố. |
| Thanh toán thật | Review | SePay Live dành cho MBBank theo yêu cầu 06/12/2026. Cần cấu hình, áp migration và nghiệm thu giao dịch thật theo [hướng dẫn SePay Live](SePay_Live.md). |
| Chat và trợ lý | Review | Xác nhận chính sách lưu lịch sử và thử cold start. Nếu dùng AI, duyệt provider, Redis, quota, nội dung gửi và fallback. |
| Expo | Review | Bundle Android và iOS. Cần nghiệm thu trên thiết bị thật với API HTTPS, kiểm Expo Go và xác định kế hoạch phát hành/EAS nếu muốn. |
| Chịu tải và giám sát | NOT RUN | Đo P95, lỗi/giây, cold start, phân bổ quota, và diễn tập alert/rollback ở staging. |
| Điều kiện mở bán | BLOCKED | Công bố thông tin liên hệ, chính sách dữ liệu/đổi trả, luồng hỗ trợ tài khoản và kiểm quyền ảnh được phép công khai. |

Chi tiết rủi ro tại [Security audit](SECURITY_AUDIT.md). Các biến triển khai tại [Deployment](DEPLOYMENT.md) và [CI/CD](CI_CD_GUIDE.md).
