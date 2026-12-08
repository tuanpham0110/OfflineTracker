# OFFLINE TRACKER – 24 HOURS, YOUR STORY.

Website đồng hành cùng thử thách 24 giờ tạm rời mạng xã hội của tạp chí OFFLINE.
Mặc định không tài khoản, không máy chủ, không thu thập dữ liệu: mọi ghi nhận nằm trong trình duyệt của người dùng. Có thể bật **đăng nhập (Firebase)** để người dùng đồng bộ nhật ký giữa các thiết bị — xem mục *Đăng nhập và đồng bộ*.

## Chạy trên máy tính

Cần Node.js 18+ (không phải cài thêm gói nào):

```bash
npm start            # hoặc: node tools/serve.mjs 5173
# mở http://127.0.0.1:5173/
```

Server chỉ nghe trên `127.0.0.1`. Muốn thử bằng điện thoại trong cùng mạng LAN: `node tools/serve.mjs 5173 --host 0.0.0.0` (khi đó máy khác trong mạng truy cập được, nhưng server vẫn không phục vụ file ngoài thư mục dự án hay file/thư mục bắt đầu bằng dấu chấm như `.git`).

Không có Node? Dùng `python3 -m http.server 5173` trong thư mục này. (Mở trực tiếp file `index.html` cũng chạy, nhưng PWA/offline chỉ hoạt động khi chạy qua http.)

## Deploy công khai

Đây là website tĩnh, không có bước build.

**Netlify (nhanh nhất):** vào https://app.netlify.com/drop → kéo thả cả thư mục `offline-tracker` → nhận URL dạng `https://ten-ban-chon.netlify.app/`. Đổi tên site trong *Site settings → Change site name*.

**Netlify CLI:** `npx netlify-cli deploy --prod --dir .`

**Vercel:** `npx vercel --prod` trong thư mục dự án (Framework preset: *Other*, Output directory: `.`), hoặc đẩy lên GitHub rồi Import trên vercel.com.

**GitHub Pages:** đẩy lên một repo → Settings → Pages → Deploy from branch `main` / root. GitHub Pages không đọc `_headers`, nên site chạy được nhưng **không có** CSP/HSTS/cache header như trên Netlify/Vercel.

HTTPS là bắt buộc để service worker (dùng offline) hoạt động — cả ba nền tảng trên đều có sẵn.

**Trước mỗi lần deploy:** chạy `npm run sync` (xem mục *Version tài nguyên và header* bên dưới). `npm run sync:check` báo lỗi nếu còn file chưa đồng bộ, dùng được trong CI.

**Deploy ở thư mục con** (vd. GitHub Pages dạng `https://user.github.io/ten-repo/`): app (`index.html`, `sw.js`, manifest) dùng đường dẫn tương đối nên vẫn chạy. Riêng `404.html` cố ý dùng đường dẫn tuyệt đối (`/css/...`, `/`) vì host trả trang này ở mọi độ sâu URL (`/a/b/c`), nơi đường dẫn tương đối sẽ trỏ sai. Khi deploy ở thư mục con, thêm tiền tố `/ten-repo` vào mọi đường dẫn bắt đầu bằng `/` trong `404.html` (icon, CSS, logo và hai nút) rồi chạy `npm run sync`.

## Đăng nhập và đồng bộ (Firebase, không bắt buộc)

Khi `js/firebase-config.js` để `null` (mặc định), web không hiện nút đăng nhập và chạy như cũ. Để bật:

1. Vào https://console.firebase.google.com → **Add project** (Google Analytics: không cần).
2. **Build → Authentication → Get started → Sign-in method**: bật **Google** và **Email/Password**.
3. **Authentication → Settings → Authorized domains**: thêm tên miền đã deploy (vd. `ten-ban-chon.netlify.app`). `localhost` có sẵn.
4. **Build → Firestore Database → Create database** (chế độ *production*, chọn vùng `asia-southeast1`). Tab **Rules**: dán nội dung file `firestore.rules` → **Publish**.
5. **Project settings (bánh răng) → Your apps → Web (`</>`)** → đặt tên → copy object `firebaseConfig` vào `js/firebase-config.js`:
   ```js
   window.OT_FIREBASE = { apiKey: '…', authDomain: 'ten-project.firebaseapp.com', projectId: 'ten-project', appId: '…' };
   ```
6. `npm run sync` rồi deploy lại.

Cách hoạt động (`js/account.js`):

- Nhật ký vẫn lưu trong localStorage như cũ; tài khoản giữ một bản sao ở Firestore `users/{uid}` (`data`: chuỗi JSON, `updatedAt`). Đọc/ghi qua REST API của Firestore; chỉ SDK Firebase Auth (tự host trong `js/vendor/`) được tải, và chỉ khi đã cấu hình.
- **Đăng nhập** gộp dữ liệu trên máy với tài khoản (`OT.merge()` trong `js/store.js`): bên sửa sau giữ hành trình hiện tại, lịch sử là hợp của hai bên. Dữ liệu trên máy được đánh dấu thuộc tài khoản nào (`offline-tracker:v1:owner`), nên không bao giờ gộp nhầm dữ liệu của người khác.
- Mỗi thay đổi được gửi lên sau ~1 giây; bản trên tài khoản được đọc lại khi mở lại tab, mỗi phút và khi có mạng trở lại. Mất mạng thì thay đổi vẫn nằm trên máy và được gửi lại sau.
- **Đăng xuất** xóa nhật ký khỏi thiết bị (vẫn còn trên tài khoản). **Xóa toàn bộ dữ liệu** khi đang đăng nhập xóa cả bản trên tài khoản.
- CSP trong `tools/headers.json` cho phép thêm các tên miền Google cần cho đăng nhập (`apis.google.com`, `*.firebaseapp.com`, `identitytoolkit`/`securetoken`/`firestore.googleapis.com`, ảnh đại diện `*.googleusercontent.com`); `Cross-Origin-Opener-Policy` là `same-origin-allow-popups` để cửa sổ đăng nhập Google hoạt động. Nếu dùng `authDomain` riêng (không phải `*.firebaseapp.com`), thêm nó vào `frame-src`.
- Kiểm thử: `tests/e2e/account.spec.mjs` thay Firebase bằng bản giả (module Auth giả + Firestore trong bộ nhớ), không cần project thật.

## Sau khi deploy: gắn tên miền thật (SEO)

```bash
node tools/set-domain.mjs https://ten-ban-chon.netlify.app/
```

Lệnh này ghi `canonical`, `og:url`, `og:image` tuyệt đối và `url` trong JSON-LD vào `index.html`, tạo `sitemap.xml` và thêm (hoặc thay) dòng `Sitemap:` trong `robots.txt`, giữ nguyên các dòng khác. URL được kiểm tra bằng `new URL()` (phải là `https://`, không phải localhost, không có `?query`/`#fragment`) và được escape theo từng chỗ ghi. Chạy `npm run sync` rồi deploy lại sau khi chạy.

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

Script từ chối URL không hợp lệ, không phải `https://`, trỏ tới localhost/loopback hoặc có tên đăng nhập; URL (kể cả có `&` trong query) được escape trước khi ghi vào SVG. Bộ mã hóa QR (`tools/qr.mjs`) viết sẵn, không phụ thuộc thư viện.
Để có poster PNG: mở file SVG poster trong trình duyệt/Figma/Illustrator rồi xuất PNG. Khi đưa đi in, hãy chuyển chữ thành outline (font: Open Sans) và quét thử bản in trước khi chốt.

## Cấu trúc

```
index.html              4 bước: #welcome, #journey, #log, #summary + trang #history (+ menu, breadcrumb, tab bar)
css/styles.css          Design system: token → component → trang (xem mục lục đầu file)
js/store.js             Danh sách lựa chọn, lưu trữ localStorage, tính thống kê
js/ui.js                Component dùng chung: icon, stat, fact, empty, state, bars, cols,
                        choiceGroup, errorSummary, setLoading, toast, dialog, confirm
js/export.js            Định dạng ngày giờ, xuất ảnh PNG, PDF (tự dựng, không thư viện), JSON
js/app.js               Điều hướng, đồng hồ, form check-in, nhật ký, biểu đồ, phản tư, lịch sử
js/account.js           Đăng nhập Firebase + đồng bộ Firestore (chỉ chạy khi js/firebase-config.js có cấu hình)
js/vendor/              Firebase Auth SDK tự host
firestore.rules         Luật bảo mật Firestore: mỗi người chỉ đọc/ghi nhật ký của mình
fonts/                  Open Sans (woff2 latin + vietnamese) và giấy phép OFL
sw.js, manifest.webmanifest, icons/   PWA – mở lại được khi mất mạng (kể cả font, ngay từ lần đầu)
404.html, robots.txt, og-image.jpg     SEO
netlify.toml, vercel.json, _headers    HTTPS, header bảo mật (CSP, HSTS…), cache — SINH TỰ ĐỘNG, đừng sửa tay
tools/                  headers.json (nguồn duy nhất của header), sync.mjs (version + sinh file header),
                        serve.mjs (chạy local), make-qr.mjs + qr.mjs (QR), set-domain.mjs (SEO), url.mjs (kiểm tra/escape URL)
qr/                     File QR và poster
tests/                  Kiểm thử: unit/ (node:test), e2e/ (Playwright + axe), helpers/
```

## Chuẩn giao diện

- **Font:** Open Sans tự host trong `fonts/` (variable font, trục độ đậm 400–800, subset `latin` + `vietnamese`, khoảng 64KB, giấy phép SIL OFL 1.1 trong `fonts/OFL.txt`), `font-display: swap`, 1 họ chữ, thang cỡ cố định `--fs-xs … --fs-3xl`. Không tải gì từ máy chủ bên thứ ba.
- **Màu:** chỉ 6 mã trong brief, khai báo ở `:root`. Riêng viền ô nhập và chip dùng `--control` (màu `--deep` ở độ đậm 60%) để đạt tương phản 3:1 theo WCAG 1.4.11.
- **Khoảng cách:** lưới 4px (`--s1 … --s16`), vùng chạm tối thiểu 44–48px.
- **Thiết kế di động ở 390px**, kiểm tra thêm 360px, 768px, 1366px: không có thanh cuộn ngang.
- **Component:** mỗi phần lặp lại (nút, thẻ, thống kê, trạng thái trống, mục nhật ký, form chọn, thông báo, sheet) có đúng một khối CSS và một hàm trong `js/ui.js` (riêng mục nhật ký `entry()` nằm trong `js/app.js`). Thêm giao diện mới thì dùng lại các lớp `.btn`, `.btn--secondary`, `.card`, `.stat`, `.empty`, `.alert`… thay vì viết CSS riêng.
- **Không dùng `style="…"`** trong HTML hay trong chuỗi HTML của JS: CSP chặn style nội tuyến. Khoảng cách lẻ dùng class tiện ích (`.mt-8`, `.mb-16`…, cuối `css/styles.css`); giá trị tính lúc chạy thì gán qua `el.style.… = …` (như `UI.sizeCharts()`).

## Bảo mật và hiệu năng

- HTTPS tự bật trên Netlify/Vercel; `Strict-Transport-Security` buộc trình duyệt luôn dùng HTTPS.
- `Content-Security-Policy` chỉ cho chạy script và CSS của chính site (không script/style inline, không bên thứ ba), chặn nhúng iframe (`frame-ancestors 'none'`), kèm `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`.
- Không cookie, không analytics: mọi tài nguyên (kể cả font và Firebase SDK) đều nằm trên cùng tên miền. Dữ liệu chỉ rời trình duyệt khi người dùng tự đăng nhập (gửi tới Firebase của chính site); ghi chú người dùng luôn được escape trước khi hiển thị.
- Script `defer`, CSS/JS có `?v=<hash nội dung>` để cache 1 năm (`immutable`); host nén gzip/brotli và phân phối qua CDN.
- Ảnh: icon PNG đã nén (2–7 KB), ảnh chia sẻ `og-image.jpg` 1200×630 (~45 KB), mọi ảnh khai báo kích thước để không xô lệch bố cục.
- Xuất file: trên máy tính, file PNG/PDF/JSON được tải xuống bình thường. Trên iPhone/iPad (nơi tải blob không ổn định, nhất là khi cài thành app) file đi qua bảng chia sẻ của hệ thống (“Lưu vào Tệp”, AirDrop…); nếu hệ thống đòi một lần chạm mới, app hiện nút “Lưu file” để thử lại.

### Version tài nguyên và header

`npm run sync` (`tools/sync.mjs`) là bước bắt buộc sau khi sửa bất kỳ file nào của app:

1. Ghi `?v=<8 ký tự đầu SHA-256 của file>` vào mọi tham chiếu `css/…`, `js/…` trong `index.html`, `404.html`, `sw.js`. Hash chỉ đổi khi nội dung file đổi, nên trình duyệt (cache `immutable` 1 năm) luôn tải đúng bản mới.
2. Ghi `CACHE` trong `sw.js` theo hash của toàn bộ file trong `SHELL` → service worker mới được cài và cache cũ bị xóa mỗi khi app shell đổi.
3. Sinh `_headers` (Netlify, Cloudflare Pages) và `vercel.json` từ `tools/headers.json`. `netlify.toml` chỉ còn phần build: Netlify đọc cả `_headers`, khai báo ở cả hai nơi sẽ gửi header hai lần. Muốn đổi CSP hay cache rule: sửa `tools/headers.json` rồi chạy lại `npm run sync`. `tools/serve.mjs` đọc trực tiếp file này nên chạy local cũng cùng header.

Lệnh chạy lại nhiều lần cho cùng kết quả; `npm run sync:check` không ghi gì, thoát mã 1 nếu còn file lệch.

## Kiểm thử

Web app không có dependency nào; chỉ phần kiểm thử dùng 2 devDependency (`@playwright/test`, `@axe-core/playwright`).

```bash
npm install          # chỉ cần cho test trình duyệt
npm test             # unit test (node:test, không cần cài gì): store, định dạng, PDF, ngắt dòng, tools/
npm run test:e2e     # trình duyệt: 360×800, 390×844, 1366×768 — luồng chính, bố cục, quét axe WCAG 2.1 AA
npm run test:all     # sync:check + cả hai
```

- `npm test` chạy các file `tests/unit/*.test.mjs`: nạp `js/store.js` và `js/export.js` vào một `window` giả (không cần DOM), chạy các script trong `tools/` trên bản sao tạm của site (không đụng file thật).
- `npm run test:e2e` tự bật `tools/serve.mjs` ở cổng 5180 và dùng Google Chrome đã cài trên máy. Muốn dùng Chromium của Playwright: `npx playwright install chromium` rồi đặt `PW_CHANNEL=chromium`. Kết quả chi tiết (ảnh chụp header, số đo, file axe) ở `playwright-report/` (`npx playwright show-report`).
- E2E dùng đồng hồ giả của Playwright (`page.clock`) để "tua" tới lúc bắt đầu/kết thúc hành trình, nên không phải chờ thật.

## Chỉnh sửa nội dung và giao diện

- **Câu hỏi check-in, cảm xúc, hoàn cảnh, gợi ý hoạt động thay thế, câu hỏi phản tư:** sửa các mảng `APPS`, `CONTEXTS`, `FEELINGS`, `CHOICES`, `ALTERNATIVES`, `REFLECTIONS` ở đầu `js/store.js`. Giữ nguyên giá trị `v` của mục đã có để dữ liệu cũ vẫn khớp; chỉ đổi `l` (nhãn hiển thị).
- **Văn bản trang (tiêu đề, quy tắc, mô tả):** sửa trực tiếp trong `index.html`.
- **Màu:** biến `--blue`, `--deep`, `--ice`, `--soft`, `--slate` trong `css/styles.css`; màu của file xuất nằm ở hằng `C` trong `js/export.js`.
- **Font:** khối `@font-face` đầu `css/styles.css` (file trong `fonts/`), thẻ `preload` trong `index.html`, danh sách `SHELL` trong `sw.js`, biến `--font` (CSS) và `FAMILY` (js/export.js). File font được cache 1 năm (`immutable`): khi thay font, hãy đặt tên file mới.
- **Thời lượng thử thách:** `DAY_MS` trong `js/store.js` quyết định thời điểm kết thúc và thanh tiến trình. Các câu chữ “24 giờ” (trong `index.html`, `js/app.js`, `js/export.js`) và mốc “giờ thứ … / 24” trên trang Hành trình là chữ cố định: đổi `DAY_MS` thì phải sửa cả những chỗ này. Giới hạn hẹn trước tối đa 7 ngày là `MAX_SCHEDULE_MS` trong `js/app.js`, không phụ thuộc `DAY_MS`.
- Sau khi sửa file, chạy `npm run sync` để cập nhật `?v=` và `CACHE` (không sửa tay) để người dùng cũ nhận bản mới.

## Dữ liệu

- Khóa localStorage: `offline-tracker:v1`. Gồm `challenge` (startAt/endAt dạng timestamp), `checkins` (mỗi bản ghi có `id` UUID và `ts` riêng), `reflection` và `history`.
- **Lịch sử:** khi bấm "Bắt đầu hành trình mới", hành trình hiện tại (kèm check-in và phản tư) được chuyển vào `history` bằng `OT.archive()` thay vì bị xóa. Hành trình đang chạy được đóng tại thời điểm đó (tính là kết thúc sớm); hành trình mới hẹn giờ, chưa bắt đầu thì bị bỏ. Giữ tối đa `HISTORY_MAX` (100) hành trình, mới nhất trước. Trang `#history` cho xem lại, tải PDF/JSON hoặc xóa từng hành trình. "Tải dữ liệu (JSON)" xuất cả lịch sử. Dữ liệu cũ không có `history` vẫn đọc được.
- Đồng hồ luôn tính từ timestamp đã lưu, nên tải lại trang, đóng trình duyệt hay khóa máy đều không làm lệch giờ.
- Nếu dữ liệu đã lưu bị hỏng (JSON không đọc được), app **không ghi đè**: bản gốc được chép sang khóa `offline-tracker:v1:corrupt:<timestamp>`, banner báo cho người dùng và có nút tải bản gốc về. Nếu không chép được (bộ nhớ đầy), app tạm ngừng lưu cho tới khi người dùng xóa dữ liệu. "Xóa toàn bộ dữ liệu" xóa cả các bản sao lưu này.
- Giá trị lựa chọn (`app`, `context`, `feeling`, `choice`, `hardest`) được đối chiếu với danh sách trong `js/store.js` khi đọc; giá trị lạ được thay bằng mặc định.
- Giờ của check-in chỉ sửa được trong khoảng của hành trình (từ lúc bắt đầu tới lúc kết thúc, hoặc tới hiện tại nếu đang diễn ra). Check-in mới không được lưu nếu hành trình đã kết thúc trong lúc form đang mở.
- Website **không** phát hiện hay xác minh việc mở TikTok/Facebook/Instagram; mọi số liệu do người dùng tự nhập.
- Khi chưa đăng nhập (hoặc chưa cấu hình Firebase), không có đồng bộ lên máy chủ: dữ liệu chỉ tồn tại trên trình duyệt/thiết bị đã ghi; chế độ ẩn danh sẽ xóa khi đóng cửa sổ.
