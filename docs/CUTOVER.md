# Chuyển link từ các subdomain cũ sang microsite (bước R2)

**CHƯA THỰC HIỆN.** Chỉ làm khi: production microsite đã chạy ổn ≥ 14 ngày, tên miền đã duyệt (D1), có danh sách link đại sứ + QR đang lưu hành (C14), và người phụ trách đồng ý từng site.

Mỗi lần chỉ chuyển **một** site, cách nhau ít nhất 1 tuần, bắt đầu từ site ít lead nhất. Site cũ vẫn để nguyên trên Netlify để quay lại ngay khi cần.

## Bảng ánh xạ URL

| URL cũ | URL mới |
|---|---|
| `ileadonline.ismart.edu.vn/` | `/ilead/` |
| `ileadonline.ismart.edu.vn/chuong-trinh/ilead-N/` | `/ilead/chuong-trinh/ilead-N/` |
| `ipass.ismart.edu.vn/` | `/ipass/` |
| `ipass.ismart.edu.vn/chuong-trinh/ipass-N/` | `/ipass/chuong-trinh/ipass-N/` |
| `iglobal.ismart.edu.vn/` | `/iglobal/` |
| `iglobal.ismart.edu.vn/chuong-trinh/iglobal-N/` | `/iglobal/chuong-trinh/iglobal-N/` |
| `online.ismart.edu.vn/` (hub cũ, nếu đã từng chạy) | `/` |

Netlify tự giữ query string (`?ref=…&utm_…`) khi redirect.

## Các bước cho một site (ví dụ iPASS)

1. Hạ TTL bản ghi DNS của `ipass.ismart.edu.vn` xuống 300 giây, chờ 1 tuần.
2. Thêm vào cuối `netlify.toml` của repo này (thay `<DOMAIN>` bằng tên miền đã duyệt):

   ```toml
   [[redirects]]
     from = "https://ipass.ismart.edu.vn/*"
     to = "https://<DOMAIN>/ipass/:splat"
     status = 301
     force = true
   [[redirects]]
     from = "http://ipass.ismart.edu.vn/*"
     to = "https://<DOMAIN>/ipass/:splat"
     status = 301
     force = true
   ```

3. Gỡ domain `ipass.ismart.edu.vn` khỏi site Netlify cũ, thêm làm **domain alias** của site microsite production. Chờ HTTPS cấp xong.
4. Kiểm tra mọi URL trong bảng + mọi dạng link đại sứ + QR: 301 một bước, đúng trang, giữ `?ref`.
5. Theo dõi 14 ngày: lead/ngày, lỗi 404, `attr_reason`.
6. Sau 2 tuần ổn định và chỉ khi Search Console cho thấy subdomain cũ có traffic tự nhiên đáng kể: Search Console → Change of Address.
7. Giữ redirect **vô thời hạn** (QR đã in).

## Quay lại

Gỡ alias khỏi site microsite, gắn lại vào site cũ, xoá 2 khối `[[redirects]]` vừa thêm, deploy. Site cũ chưa bị xoá nên chạy lại ngay.
