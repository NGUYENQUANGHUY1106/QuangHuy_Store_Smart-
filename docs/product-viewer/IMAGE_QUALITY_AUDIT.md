# Audit chất lượng Product Viewer

Theo yêu cầu ngày 28/11/2026, trang chi tiết đã trở về gallery ảnh gốc với một ảnh lớn và dải thumbnail. Nội dung bên dưới lưu kết quả của bản thử trước khi hoàn nguyên giao diện.

QHS-011.1-AC8 · FR-CAT-001 · UC-M02-01 · NFR-UX-001
Mẫu kiểm: Mizuno Monarcida Neo III Select, `real-mizuno-monarcida-neo-iii-select`.
Ngày kiểm: 28/11/2026. Phụ thuộc QHS-009, QHS-011 và DEC-014.

## Dữ liệu gốc

API `GET /products/{slug}` trả ảnh và `variant_id`. Viewer chọn ảnh qua liên kết UUID biến thể và màu catalog, dùng ảnh chung dành cho sản phẩm nếu có. API ảnh đọc nguyên bytes WebP đã lưu trong PostgreSQL. Xem [serializer](../../backend/apps/catalog/serializers.py#L112), [endpoint ảnh](../../backend/apps/catalog/image_views.py#L11) và [thiết kế dữ liệu](../03_Design/DATABASE_DESIGN.md#3-identitycatalogcart).

| Phối màu | Số ảnh | Kích thước mỗi ảnh | Góc có trong catalog |
|---|---:|---|---|
| Trắng/Hồng | 5 | 1700 × 1700 | Má ngoài, má trong, mặt trên, mặt đế, gót |
| Đen/Trắng | 3 | 1600 × 1600 | Má ngoài, mặt trên, gót |

Tám ảnh WebP là ảnh vuông, có nền studio, không có alpha. Không phát hiện hash pixel trùng, ảnh lỗi, độ phân giải thấp, outlier khung hoặc điểm nét thấp theo ngưỡng sàng lọc. Điểm phương sai biên nằm trong khoảng 266,38–1460,03. Đây là phép sàng lọc, hình ảnh được kiểm trực quan riêng. Catalog chưa có ảnh chính diện cho hai màu, má trong và mặt đế cho màu Đen/Trắng, hoặc chuỗi góc xoay đã đo.

## Điều tra bản thử 3D

Bản thử được chụp lại trước khi sửa. Tệp GLB đối chiếu bằng SHA-256 với bản xuất cũ. Số dòng của `build_model.py` dưới đây ứng với script dựng mẫu ở thư mục local `%LOCALAPPDATA%/QuangHuySport/mizuno-3d/`.

| Kiểm tra | Kết quả và xử lý |
|---|---|
| Độ phân giải và thumbnail | `build_model.py:13–24` đọc năm WebP 1700 px, crop theo mask. PDP trước sửa dùng ảnh đầy đủ làm poster và GLB cho 3D. Thiếu chi tiết 3D xuất hiện dù ảnh nguồn đủ nét. |
| Tỷ lệ CSS | Gallery cũ dùng `object-fit: contain` trên khung vuông. Khung mới giữ cùng quy tắc. Dùng cùng hệ số trên hai trục khi zoom. [CSS gallery](../../frontend/src/app/styles.css#L1113) |
| Canvas và DPR | Chrome desktop trước sửa có DPR 1, canvas 731 × 731 và vùng CSS 731 × 731. Mũi và đinh vẫn sai ở kích thước khớp này. Hiệu năng render GLB tại DPR khác không được dùng làm tiêu chí xác nhận chất lượng hình học. Viewer đa góc dùng ảnh DOM nguyên bản. |
| Texture và UV | `build_model.py:71–78,95–131` tạo atlas 2048 px, dùng phép chiếu xấp xỉ theo trục và pha năm ảnh theo pháp tuyến. Điểm ngoài mask lấy pixel gần nhất. Điều này giải thích các đường dây và màu mặt đế xuất hiện sai vùng ở bản thử. Không thấy bằng chứng ảnh bị giảm độ phân giải nguồn là nguyên nhân chính, hoặc exporter UV riêng lẻ bị lỗi. |
| Hình học | `build_model.py:20,45–61` lấp lỗ mask, lấy trung bình đường bao hai mặt, dùng đường bao phía trên, ước lượng khoang cổ giày và làm mượt voxel. Mesh làm tròn và dính một số đinh, mô tả sai mũi và độ sâu lòng giày. Đây là nguyên nhân hình học của biến dạng thấy trong ảnh đối chiếu. |
| Depth, displacement và nội suy | `build_model.py:45–61,125–138` có nội suy tọa độ, mặt voxel và màu trong atlas. Material xuất chỉ có base color, roughness và metallic. Bản thử không dùng depth map hoặc displacement map bên ngoài. |
| Chồng ảnh và định danh | GLB là một mesh có texture tổng hợp. Các lớp nhìn như chồng nhau xuất phát từ texture pha và hình học xấp xỉ. Năm input của GLB thuộc đúng màu Trắng/Hồng. Không có GLB đã kiểm duyệt cho màu Đen/Trắng. |

## Phương án triển khai

- **Đa góc** ưu tiên ảnh nguyên bản từ API. Xem bằng nút trước/sau, thumbnail, phím mũi tên, kéo/vuốt, zoom, đặt lại và toàn màn hình. Đổi màu tái khởi tạo từ ảnh đầu; ảnh lỗi chuyển qua ảnh còn tải được của cùng màu hoặc ảnh chung.
- **360°** sẵn sàng nhận bộ 36–72 frame thật có thứ tự và phủ đều một vòng. Danh sách duyệt gắn theo UUID sản phẩm và màu, từng frame phải trỏ tới ảnh catalog thật cùng màu. Bộ kiểm tra cục bộ kiểm product/variant, index, góc và trùng pixel. Kéo, vuốt, bàn phím, tự xoay/tạm dừng và tải trước frame lân cận dùng thử bằng fixture kiểm thử.
- **3D** sẵn sàng nhận GLB đã duyệt. Giữ trình xem Google Model Viewer đã dùng trong bản thử, nạp động khi cần. Nếu model hoặc frame lỗi, trở về ảnh thật. Cấu hình render, độ nét và giới hạn zoom của asset 3D thật phải được duyệt cùng từng GLB, trên vài thiết bị/DPR.
- Pipeline chỉ đọc ảnh từ API, tạo bản sao byte-identical để so sánh, tạo preview thu nhỏ trong RAM để đo và xuất contact sheet. Với mẫu này giữ nền studio và không chạy tách nền, upscale, đổi màu, lật, xoay ảnh hoặc nội suy góc. Ảnh chính/zoom dùng URL gốc, thumbnail là trình bày thu nhỏ tải chậm với cùng URL để tái sử dụng cache. Background khung `#efefeb` giữ nguyên. Không có migration, ghi cơ sở dữ liệu, thay đổi ảnh gốc hoặc hợp đồng public.
- GLB bản thử đã được đưa ra ngoài bundle vào thư mục evidence. Khi cần rollback thay đổi giao diện, khôi phục phần gallery ảnh đã có trước bản thử GLB.

### Dữ liệu để bật các chế độ nâng cao

Với 360° cần bộ ảnh 36–72 khung hình trên bàn xoay, cùng phối màu và SKU, ánh sáng/tâm khung nhất quán, có thứ tự và thông số góc, gồm cả đoạn nối cuối vòng. Với 3D cần GLB từ hãng hoặc bộ ảnh thật chồng lấp quanh sản phẩm ở nhiều cao độ, có dữ liệu mặt đế, mũi, gót và khoang cổ giày. Cần đối chiếu mesh, texture, logo, màu và đinh với ảnh tham chiếu trước khi cấp phép hiển thị. COLMAP có thể dùng ước lượng camera và tái tạo bề mặt, OpenMVS có AGPL-3.0 cần xem điều khoản nếu tích hợp, Blender có thể dùng để kiểm tra và xuất. Các công cụ tái dựng chưa cần cài để hiển thị bộ ảnh này. [Model Viewer](https://modelviewer.dev/docs/) · [COLMAP](https://colmap.github.io/) · [OpenMVS](https://github.com/cdcseacave/openMVS) · [Blender](https://www.blender.org/about/license/)

## Lệnh kiểm chứng

Từ root, với Django và Vite local đã bật:

```powershell
$evidence = Join-Path $env:LOCALAPPDATA 'QuangHuySport/product-viewer'
# Dùng Playwright hiện có hoặc cài Playwright ngoài repository.
# PLAYWRIGHT_MODULE trỏ tới thư mục package nếu không resolve mặc định.
# CHROME_PATH tùy chọn, dùng Chrome hệ thống thay vì Chromium của Playwright.
.venv/Scripts/python.exe scripts/audit_product_viewer_quality.py --output $evidence
```

Có thể truyền `--slug` để audit sản phẩm khác hoặc `--sequence path/to/manifest.json` để kiểm bộ ảnh đã chụp. Manifest gồm `product_id`, `color` và `frames`, mỗi frame có `frame_index`, `angle`, `image_id` và `variant_id`.

Evidence cục bộ gồm `quality-report.json`, `quality-report.html`, `before-after-comparison.png`, ảnh từng góc và `browser-metrics.json` tại `%LOCALAPPDATA%/QuangHuySport/product-viewer/`. Không cần đưa ảnh catalog hoặc GLB cũ vào Git.

## Kết quả xác minh

- **PASS** `../.venv/Scripts/python.exe -m pytest` từ `backend/`, 56/56 test trên PostgreSQL 18.6. SHA-256 của 8/8 phản hồi ảnh khớp cột `webp_data` đọc từ DB.
- **PASS** `npx.cmd vitest run` từ `frontend/`, 33/33 test, gồm điều hướng, zoom/reset, kiểm frame, xoay/tạm dừng và fallback khi frame hoặc model lỗi. `npm.cmd run build` qua typecheck và production build. `npm.cmd run lint` qua với cảnh báo có sẵn. Vite cảnh báo chunk WebGL lớn, chunk này nạp động.
- **PASS** Playwright trên Chrome Windows tại 1440/768/390 px, DPR 1 và 2, dùng API thật. Kiểm tra hai màu, chuột, cảm ứng, bàn phím, zoom, thoát toàn màn hình và đưa focus về nút mở. Khi chặn ảnh đầu, viewer chuyển sang ảnh kế tiếp đúng màu. Không có lỗi console liên quan viewer. Trang local có một 404 `favicon.ico` ngoài phạm vi, được ghi riêng.
- Kiểm ảnh chụp trước/sau và các góc đang có. Bản ảnh mới giữ nét đường may, logo, lỗ dây, mũi, gót và hình từng đinh nhìn thấy được ở ảnh gốc. Không dùng SSIM/PSNR giữa ảnh và GLB vì góc camera không đồng nhất.
- Đo cục bộ trong một lượt Playwright, từ điều hướng tới decode ảnh đầu **1,19–1,83 giây**, thao tác tới decode góc kế **187–433 ms**, gồm đồng bộ thao tác Playwright. Không có request GLB hoặc thư viện WebGL trong ba lượt xem. Không dùng số đo này làm cam kết FPS hoặc tốc độ trên mạng công cộng.
- **NOT RUN** kiểm chất lượng asset 360°/3D thật do chưa có dữ liệu đủ chuẩn. Chủ dự án có thể bổ sung mẫu theo mục dữ liệu ở trên để qua cổng duyệt. Phạm vi thay đổi không cần migration. Working tree được kiểm tại máy local, chưa tạo commit.

## Phạm vi tệp

- Cập nhật `ProductDetailPage.tsx`, `ProductCard.tsx`, `mockApi.js` để nối gallery và ánh xạ variant, `Button.tsx` để đưa focus về nút đã mở viewer, cùng backlog và package/lockfile của trình xem 3D.
- Thêm `ProductViewer.tsx`, `productViewer.css`, `productViewerAssets.ts`, `ProductViewer.test.tsx`, `scripts/audit_product_viewer_quality.py` và `scripts/verify_product_viewer.cjs`. `ProductSpinPreview.tsx` tiếp tục từ bản thử local, nhận GLB đã duyệt. Tệp audit hiện tại ghi kết quả và cách tái lập.
