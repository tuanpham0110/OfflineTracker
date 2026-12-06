# OFFLINE TRACKER – 24 HOURS, YOUR STORY.

Website đồng hành cùng thử thách 24 giờ tạm rời mạng xã hội của tạp chí OFFLINE.
Không tài khoản, không máy chủ, không thu thập dữ liệu: mọi ghi nhận nằm trong trình duyệt của người dùng.

## Chạy trên máy tính

Cần Node.js 18+ (không phải cài thêm gói nào):

```bash
npm start            # hoặc: node tools/serve.mjs 5173
# mở http://localhost:5173/
```

Không có Node? Dùng `python3 -m http.server 5173` trong thư mục này. (Mở trực tiếp file `index.html` cũng chạy, nhưng PWA/offline chỉ hoạt động khi chạy qua http.)

## Deploy công khai

Đây là website tĩnh, không có bước build.

**Netlify (nhanh nhất):** vào https://app.netlify.com/drop → kéo thả cả thư mục `offline-tracker` → nhận URL dạng `https://ten-ban-chon.netlify.app/`. Đổi tên site trong *Site settings → Change site name*.

**Netlify CLI:** `npx netlify-cli deploy --prod --dir .`

**Vercel:** `npx vercel --prod` trong thư mục dự án (Framework preset: *Other*, Output directory: `.`), hoặc đẩy lên GitHub rồi Import trên vercel.com.

**GitHub Pages:** đẩy lên một repo → Settings → Pages → Deploy from branch `main` / root.

HTTPS là bắt buộc để service worker (dùng offline) hoạt động — cả ba nền tảng trên đều có sẵn.

## Sau khi deploy: gắn tên miền thật (SEO)

```bash
node tools/set-domain.mjs https://ten-ban-chon.netlify.app/
```

Lệnh này ghi `canonical`, `og:url`, `og:image` tuyệt đối vào `index.html`, tạo `sitemap.xml` và thêm dòng `Sitemap:` vào `robots.txt`. Deploy lại sau khi chạy.

## Tạo lại mã QR sau khi deploy

```bash
node tools/make-qr.mjs https://ten-ban-chon.netlify.app/
```

Lệnh ghi vào thư mục `qr/`:

| File | Nội dung |
|---|---|
| `offline-tracker-qr.svg` | QR vector, #2563EB trên nền trắng, vùng trắng 4 module |
| `offline-tracker-qr.png` | QR ~2000 px, 300 dpi |
| `offline-tracker-qr-poster.svg` | Bố cục cho tạp chí (tỷ lệ A5) |
| `qr-url.txt` | URL được mã hóa + thông số QR |

Script từ chối URL không phải `https://` hoặc `localhost`. Bộ mã hóa QR (`tools/qr.mjs`) viết sẵn, không phụ thuộc thư viện.
Để có poster PNG: mở file SVG poster trong trình duyệt/Figma/Illustrator rồi xuất PNG. Khi đưa đi in, hãy chuyển chữ thành outline (font: Open Sans) và quét thử bản in trước khi chốt.

## Cấu trúc

```
index.html              4 trang: #welcome, #journey, #log, #summary (+ menu, breadcrumb, tab bar)
css/styles.css          Design system: token → component → trang (xem mục lục đầu file)
js/store.js             Danh sách lựa chọn, lưu trữ localStorage, tính thống kê
js/ui.js                Component dùng chung: icon, stat, fact, empty, state, bars, cols,
                        choiceGroup, errorSummary, setLoading, toast, dialog, confirm
js/export.js            Định dạng ngày giờ, xuất ảnh PNG, PDF (tự dựng, không thư viện), JSON
js/app.js               Điều hướng, đồng hồ, form check-in, nhật ký, biểu đồ, phản tư
sw.js, manifest.webmanifest, icons/   PWA – mở lại được khi mất mạng
404.html, robots.txt, og-image.jpg     SEO
netlify.toml, vercel.json, _headers    HTTPS, header bảo mật (CSP, HSTS…), cache
tools/                  serve.mjs (chạy local), make-qr.mjs + qr.mjs (QR), set-domain.mjs (SEO), headers.json
qr/                     File QR và poster
```

## Chuẩn giao diện

- **Font:** Open Sans (Google Fonts CDN, `display=swap`), 1 họ chữ, thang cỡ cố định `--fs-xs … --fs-3xl`.
- **Màu:** chỉ 6 mã trong brief, khai báo ở `:root`.
- **Khoảng cách:** lưới 4px (`--s1 … --s16`), vùng chạm tối thiểu 44–48px.
- **Thiết kế di động ở 390px**, kiểm tra thêm 360px, 768px, 1366px: không có thanh cuộn ngang.
- **Component:** mỗi phần lặp lại (nút, thẻ, thống kê, trạng thái trống, mục nhật ký, form chọn, thông báo, sheet) có đúng một khối CSS và một hàm trong `js/ui.js`. Thêm giao diện mới thì dùng lại các lớp `.btn`, `.btn--secondary`, `.card`, `.stat`, `.empty`, `.alert`… thay vì viết CSS riêng.

## Bảo mật và hiệu năng

- HTTPS tự bật trên Netlify/Vercel; `Strict-Transport-Security` buộc trình duyệt luôn dùng HTTPS.
- `Content-Security-Policy` chỉ cho chạy script của chính site (không script inline, không bên thứ ba), chặn nhúng iframe (`frame-ancestors 'none'`), kèm `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`.
- Không cookie, không analytics, không gửi dữ liệu ra ngoài; ghi chú người dùng luôn được escape trước khi hiển thị.
- Script `defer`, CSS/JS có `?v=N` để cache 1 năm (`immutable`); host nén gzip/brotli và phân phối qua CDN.
- Ảnh: icon PNG đã nén (2–7 KB), ảnh chia sẻ `og-image.jpg` 1200×630 (~45 KB), mọi ảnh khai báo kích thước để không xô lệch bố cục.

## Chỉnh sửa nội dung và giao diện

- **Câu hỏi check-in, cảm xúc, hoàn cảnh, gợi ý hoạt động thay thế, câu hỏi phản tư:** sửa các mảng `APPS`, `CONTEXTS`, `FEELINGS`, `CHOICES`, `ALTERNATIVES`, `REFLECTIONS` ở đầu `js/store.js`. Giữ nguyên giá trị `v` của mục đã có để dữ liệu cũ vẫn khớp; chỉ đổi `l` (nhãn hiển thị).
- **Văn bản trang (tiêu đề, quy tắc, mô tả):** sửa trực tiếp trong `index.html`.
- **Màu:** biến `--blue`, `--deep`, `--ice`, `--soft`, `--slate` trong `css/styles.css`; màu của file xuất nằm ở hằng `C` trong `js/export.js`.
- **Font:** đường dẫn Google Fonts trong `index.html`, biến `--font` (CSS) và `FAMILY` (js/export.js).
- **Thời lượng thử thách:** `DAY_MS` trong `js/store.js`.
- Sau khi sửa file, tăng số `?v=` trong `index.html` và `sw.js`, đồng thời tăng `CACHE` trong `sw.js` để người dùng cũ nhận bản mới.

## Dữ liệu

- Khóa localStorage: `offline-tracker:v1`. Gồm `challenge` (startAt/endAt dạng timestamp), `checkins` (mỗi bản ghi có `id` UUID và `ts` riêng), `reflection`.
- Đồng hồ luôn tính từ timestamp đã lưu, nên tải lại trang, đóng trình duyệt hay khóa máy đều không làm lệch giờ.
- Website **không** phát hiện hay xác minh việc mở TikTok/Facebook/Instagram; mọi số liệu do người dùng tự nhập.
- Không có đồng bộ lên máy chủ. Dữ liệu chỉ tồn tại trên trình duyệt/thiết bị đã ghi; chế độ ẩn danh sẽ xóa khi đóng cửa sổ.
