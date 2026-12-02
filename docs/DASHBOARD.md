# Trang xem số liệu qua link bí mật

Hai trang, không cần tài khoản hay đăng nhập. Ai có link thì xem được, nên link phải được gửi riêng.

| | Trang đại sứ | Trang tổng hợp (quản lý) |
|---|---|---|
| Ai dùng | Từng đại sứ | Lãnh đạo, Marketing |
| Thấy gì | Lead **được ghi nhận** cho mã của mình: ngày, **tên phụ huynh đầy đủ**, **số điện thoại che một phần** (`0912 xxx 678`), chương trình, lớp, tình trạng tư vấn; tổng theo chương trình, 6 tháng | Chỉ **số tổng**: lead theo tháng × chương trình, 12 tuần, nguồn lead, phễu tư vấn, bảng xếp hạng đại sứ, sức khoẻ đồng bộ |
| Không thấy | Lead của đại sứ khác, lead bị loại (trùng, tự giới thiệu, hết hạn…), spam | Tên, số điện thoại, tên con của phụ huynh |

Chi tiết từng lead đầy đủ vẫn chỉ xem trong Google Sheets bằng tài khoản công ty.

## Cách tạo link (menu iSMART Leads)

- **Tạo bộ link cho đại sứ (cách nhanh nhất)**: ở tab `codes`, bấm vào dòng của đại sứ → menu **Tạo bộ link cho đại sứ**. Hộp thoại hiện:
  1. Link giới thiệu cho trang chung + từng chương trình (mã gắn chương trình thì chỉ có link chương trình đó), mỗi link có nút Copy và **mã QR** (chuột phải → Lưu hình ảnh).
  2. Link xem kết quả: dùng lại link đang chạy của mã đó, chưa có thì tự tạo.
  3. Tin nhắn mẫu gửi qua Zalo, đã điền sẵn 2 link; chọn link chính ở mục 1, sửa lời chào rồi bấm Copy.
  Cần điền `site_url` trong tab `config` (địa chỉ website: staging là địa chỉ netlify.app, production là tên miền đã chốt).
- **Tạo link xem cho đại sứ…**: nhập giá trị cột `code` trong tab `codes`. Một đại sứ có nhiều mã thì cách nhau dấu phẩy (`kol008@ilead, kol008@ipass`). Hộp thoại hiện link để copy.
- **Đổi link xem của đại sứ…**: dùng khi link bị lộ. Link cũ chết ngay, gửi link mới.
- **Tạo link trang tổng hợp (quản lý)…**: ghi chú link dành cho ai.
- Thu hồi bằng tay: tab `view_links`, đổi `status` thành `revoked`. Có hiệu lực ngay (khoá được kiểm tra trước bộ nhớ đệm).

Tab `view_links` ghi lần xem gần nhất và số lượt xem của từng link. Link xem lạ tăng đột biến là dấu hiệu bị chuyển tiếp: đổi link.

## Nguyên tắc an toàn

1. **Khoá xem không phải mã giới thiệu.** Mã `?ref=` công khai trên link quảng bá. Khoá xem là chuỗi ngẫu nhiên 40 ký tự.
2. Trang quản lý không chứa dữ liệu cá nhân, nên dùng link là đủ an toàn.
3. Trang đại sứ che số điện thoại: lead được tính cho đại sứ có thể là người họ không quen (link bị chuyển tiếp), và link có thể lọt ra ngoài.
4. Trang không có link ra ngoài và đặt `no-referrer`, khoá xem không bị gửi kèm sang trang khác.

## Kỹ thuật

- `apps-script/Dashboard.gs`: hàm thuần tính số liệu (test: `tests/dashboard.test.js`).
- `apps-script/Web.gs`: `doGet`, tab `view_links`, menu. `apps-script/DashboardPage.html`: giao diện.
- Số liệu được lưu đệm 5 phút cho mỗi link. Số lead "được ghi nhận" theo cột `attr_reason` (tự tính lại ngay sau mỗi lần đồng bộ có lead mới, thêm một lần lúc 02:00 hằng đêm, hoặc menu "Tính lại"). Lead mới gửi hiện trên trang trong khoảng 10 phút (5 phút đồng bộ + 5 phút đệm).
- Web app chạy dưới quyền chủ script (Execute as Me), chỉ đọc sheet, ghi duy nhất 2 cột lượt xem ở `view_links`.
- Triển khai / cập nhật: `docs/DEPLOY.md` bước 9. **Cập nhật bản deploy cũ, không tạo deployment mới** (đổi địa chỉ thì mọi link đã gửi hỏng).
