# SEO backlog — đề xuất chưa làm

Kiểm tra ngày 02/12/2026 trên thư mục `site/` (19 trang). **Trạng thái: CHƯA SỬA, chờ duyệt.**
Khi muốn làm, nói: *"làm SEO backlog"* (hoặc chọn từng mục theo số).

## Đã đạt (không cần làm)

- 19/19 trang có title riêng (< 65 ký tự), có meta description, đúng 1 H1, `lang="vi"`.
- Canonical trỏ domain mới (`site.config.json` → `npm run seo`), có `sitemap.xml` (19 URL) và `robots.txt`.
- Không link nội bộ/ảnh gãy, không `noindex` lạc, 100% ảnh có `alt`, có trang 404 riêng.

## Đề xuất (theo mức ảnh hưởng)

### 1. Giảm dung lượng trang — ảnh hưởng lớn nhất
- Hiện trạng (tổng tài nguyên nếu tải hết): hub ~6,4 MB (2 video nền), iLEAD ~9,3 MB, iGLOBAL ~9,2 MB, iPASS ~4,8 MB.
- 49 file PNG/JPG > 500 KB, cộng ~78 MB; chưa có file WebP nào.
- Việc làm: chuyển ảnh nặng sang WebP (giữ bản gốc làm fallback nếu cần `<picture>`), resize về kích thước hiển thị tối đa; nén 2 video nền của hub và thêm `poster`; `loading="lazy"` cho ảnh dưới màn hình đầu.
- Lý do thêm: giảm băng thông Netlify khi auto-recharge đang tắt (D17).
- Kiểm tra: chạy lại `weight-audit`, so sánh trực quan trước/sau trên staging.

### 2. Dữ liệu cấu trúc (JSON-LD)
- Hiện trạng: 0 trang có JSON-LD.
- Việc làm: `EducationalOrganization` ở hub; `Course` cho từng chương trình (iLEAD, iPASS, iGLOBAL) và các trang chi tiết; `BreadcrumbList` cho trang chi tiết. Sinh tự động từ `site.config.json` trong `tools/build-seo.mjs`.
- Kiểm tra: Rich Results Test.

### 3. Thẻ chia sẻ mạng xã hội (Open Graph)
- iLEAD và iPASS trang chủ: thiếu toàn bộ og:title/description/image/url.
- Trang chi tiết iGLOBAL: thiếu og:image, og:url. Trang chi tiết iPASS: thiếu og:image.
- Việc làm: sinh og + twitter card từ `build-seo.mjs`; ảnh chia sẻ 1200×630, < 300 KB.
- Kiểm tra: dán link vào Zalo/Facebook Sharing Debugger.

### 4. Khai báo kích thước ảnh (giảm CLS)
- 45 thẻ `<img>` thiếu `width`/`height`: iLEAD 18, iPASS 27.
- Việc làm: script đọc kích thước thật của file ảnh rồi điền thuộc tính; không đổi CSS.

### 5. Rút gọn meta description > 160 ký tự
- hub 194, ipass-9 195, ipass-8 186, ipass-3 173, ipass-4 169, ipass-7 169, iglobal-3 163, ilead-3 162.
- Việc làm: viết lại ≤ 155 ký tự, giữ từ khóa chính; cần Marketing duyệt câu chữ.

## Rủi ro ghi nhận (không nằm trong 5 mục)
- iLEAD render bằng React tải từ unpkg: CDN chậm thì cả trang chậm. Cân nhắc tự host bản React đã ghim phiên bản hoặc prerender HTML tĩnh.

## Chưa đo được
- PageSpeed / Core Web Vitals (API hết quota ngày 02/12). Tự đo tại https://pagespeed.web.dev với URL staging, ví dụ `/ilead/`.
- Index, thứ hạng, lỗi thu thập: chỉ có trong Google Search Console sau khi production chạy trên domain thật (bước cutover).

## Phạm vi khi làm
- Chỉ sửa trong repo `microsite_ismart`; không đụng 4 repo cũ.
- Sau khi sửa: `npm test`, `npm run seo -- --check`, deploy staging để so sánh, rồi commit.
