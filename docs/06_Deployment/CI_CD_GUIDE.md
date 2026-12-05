# CI/CD với GitHub Actions và Render

`master` là nhánh phát hành. Tạo nhánh theo task và merge qua Pull Request khi kiểm tra đạt. Các job cần đặt thành required checks là `backend`, `frontend`, `mobile`, `security`. Có thể giữ quy tắc review hiện tại và thêm các context mới sau lần workflow đầu thành công. [GitHub branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches).

## CI

- Push và PR chạy `Foundation checks`. Backend chạy Ruff, mypy, Django settings, kiểm migration, compile, pytest PostgreSQL, Redis và hai smoke test Chrome. Web chạy lint, Prettier, TypeScript, Vitest và Vite build. Mobile chạy TypeScript, test logic native, Metro export Android/iOS. Ca Mobile gọi catalog thật được chạy riêng khi có origin kết nối được.
- Security chạy pip-audit, npm audit ở Web/Mobile và Gitleaks trên commits mới. Scan full history vẫn có một finding secret cần xoay và hai tham chiếu Figma cần rà quyền chia sẻ. Lệnh `gitleaks git --log-opts="--all" --redact=100` phù hợp cho đánh giá lịch sử riêng.
- Workflow mã hóa backup schema `public` do Django quản lý trước khi chạy migration. Docker chỉ dùng PostgreSQL client trong bước backup, backend được Render build như Python Web Service.

## Bật tự động triển khai

1. Chuẩn bị Render và Supabase theo [Deploy lần đầu](DEPLOYMENT.md), hoàn tất smoke thử nghiệm và tắt auto-deploy trực tiếp ở Render. Xác nhận service IDs của hai dịch vụ và origin HTTPS tương ứng.
2. Tạo GitHub Environment `production` giới hạn nhánh `master`, dùng approval nếu gói repo hỗ trợ và chủ dự án muốn giữ bước duyệt. Thêm Secrets sau trực tiếp trong Environment. Không gửi giá trị qua chat.

   | Secret | Nguồn |
   | --- | --- |
   | `RENDER_API_TOKEN` | Render API key của tài khoản được ủy quyền quản lý hai dịch vụ. |
   | `PROD_POSTGRES_HOST`, `PROD_POSTGRES_PORT`, `PROD_POSTGRES_DB`, `PROD_POSTGRES_USER`, `PROD_POSTGRES_PASSWORD` | Kết nối PostgreSQL riêng cho backup/migration, TLS bắt buộc. |
   | `PROD_DJANGO_MANAGEMENT_KEY` | Chuỗi ngẫu nhiên mạnh dành cho Django management trong CI. |
   | `PROD_BACKUP_PASSPHRASE` | Khóa ngẫu nhiên dài từ 32 ký tự, giữ thêm một bản an toàn ngoài GitHub để phục hồi. |

3. Thêm Variables vào Environment. `RENDER_BACKEND_SERVICE_ID`, `RENDER_FRONTEND_SERVICE_ID`, `PROD_API_ORIGIN`, `PROD_WEB_ORIGIN`, `PROD_API_HOST`. Origin gồm `https://`, host dùng cho Django chỉ có hostname. Sau khi xác nhận đích, đặt **repository variable** `QHS_DEPLOY_ENABLED=true`. Tạo PR nhỏ và merge qua checks để chạy.
4. Job Production chỉ nhận push `master` sau khi toàn bộ CI đạt. Nó xác minh SHA, khóa một job chạy mỗi lần, mã hóa backup, tải artifact, áp migration rồi yêu cầu Render build đúng SHA. Khi backend live, kiểm DB health, catalog qua CORS và quyền anonymous đối với API Admin, rồi deploy frontend và kiểm tra trang chính cùng route trực tiếp. Mỗi deploy ID nằm trong Actions summary. [Render Deploy API](https://api-docs.render.com/reference/create-deploy).

## Khi phát hành lỗi

- Bật thông báo Actions của repo. Mở run lỗi, đối chiếu SHA, deployment ID và log Render. Dừng release kế tiếp bằng `QHS_DEPLOY_ENABLED=false` nếu sự cố cần điều tra.
- Trước khi quay về phiên bản trước, kiểm tra migration mới có tương thích với backend cũ. Nếu tương thích, dùng Render rollback đến deploy ID ổn định của dịch vụ liên quan rồi chạy lại health/API/UI. Nếu DB hoặc schema không tương thích, dừng ghi, giữ dữ liệu và duyệt kế hoạch khôi phục.
- Lấy artifact `qhs-db-encrypted-<sha>` trong vòng 7 ngày. Dùng khóa GPG đang lưu ngoài repo, kiểm tra bằng `pg_restore --list` rồi khôi phục vào DB mới bằng `pg_restore --exit-on-error --no-owner --no-acl`. So sánh đơn, tồn, ảnh và schema trước khi chuyển kết nối. Không tự động chạy reverse migration.

## Kiểm chứng

PR #7 đạt bốn checks của workflow CI cũ và đã merge vào `master`. Workflow mở rộng được kiểm tĩnh bằng actionlint và các bước tương ứng được chạy local. Job Render chưa chạy trên GitHub hoặc với tài khoản Production. Chốt trạng thái sau khi có service IDs, origin, Secrets và run đầu trên đích đã duyệt.

| Phạm vi | Lệnh / môi trường | Kết quả 05/12/2026 |
| --- | --- | --- |
| Backend · QHS-041-AC1/AC2 | `python -m pytest -q --liveserver=127.0.0.1:8103 tests e2e/test_p0_smoke.py e2e/test_shopping_assistant.py e2e/test_shopping_assistant_redis.py`; Windows, Python 3.13.3, PostgreSQL 18.6, Redis 7.4 container, Chrome, Vite local | **PASS 89/89** ở lần chạy cuối (70,73 giây). Bao gồm checkout COD khi mất phản hồi, hủy đơn và hoàn kho, CRUD địa chỉ, Admin, trợ lý và Redis. |
| Backend config · QHS-041-AC1/AC3 | `ruff check .`, `ruff format --check .`, `mypy config apps tests`, `python manage.py makemigrations --check --dry-run`, `python manage.py check --deploy --fail-level WARNING` | **PASS**. Không có migration mới và Django deploy check không cảnh báo. Smoke HTTP trên Daphne local trả 200 cho health/catalog và 401 cho Admin vô danh. |
| Web · QHS-041-AC2 | `npm run lint`, `npm run format:check`, `npm run typecheck`, `npx vitest run`, `npm run build` | **PASS 35/35**. Lint exit 0 với cảnh báo đang có trong frontend, gồm component Animate UI. |
| Mobile · QHS-041-AC2 | `npm run typecheck`, `npm test` với API qua LAN, `npx expo export --platform android --platform ios` | **PASS 4/4** khi kiểm kết nối thật cục bộ. Export Android/iOS đạt. Kiểm trên điện thoại thật **NOT RUN**. |
| Dependency và bí mật · QHS-041-AC2 | `pip-audit -r backend/requirements.txt` (56 packages), `npm audit` tại frontend và mobile, Gitleaks diff và lịch sử Git | **PASS** dependency, 0 cảnh báo sau cập nhật. Diff mới quét không phát hiện secret; lịch sử còn finding đã ghi tại [báo cáo bảo mật](SECURITY_AUDIT.md). |
| Backup/restore · QHS-041-AC3 | `pg_dump -Fc --no-owner --no-acl`, GPG AES256, `pg_restore --exit-on-error`, PostgreSQL 18.7 container cách ly | **PASS**. Khôi phục trùng 43 bản ghi migration và 35 bảng công khai với DB thử nghiệm. DB chính chỉ được đọc khi kiểm catalog/health. |
| Release config · QHS-041-AC3 | `actionlint .github/workflows/foundation.yml`, Render JSON Schema, diễn tập control flow bằng HTTP phản hồi dựng sẵn | **PASS** tĩnh và kiểm thứ tự deploy, SHA sai dừng, kiểm API/CORS. Deploy Render, HTTPS công khai và rollback Production **NOT RUN**. |

Mẫu đo local trong một tiến trình Daphne với 4 client đồng thời sau warmup. `/health` đạt 24/24 HTTP 200, P50 73,9 ms, P95 166,9 ms. `/products` đạt 24/24 HTTP 200, P50 197,9 ms, P95 266,3 ms và response tối đa 9.234 byte. Đây là số đo cục bộ, tải thực và cold start cloud chưa được đo.
