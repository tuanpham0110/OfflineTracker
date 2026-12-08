# Firebase JS SDK 13.4.0 (app + auth)

Tải nguyên bản từ `https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js` và `firebase-auth.js`, chỉ sửa 2 chỗ:

- `firebase-auth.js` import `./firebase-app.js` thay vì URL gstatic, để mọi script đều nằm trên cùng tên miền (CSP `script-src 'self'`).
- Bỏ dòng `//# sourceMappingURL=` (không kèm file .map).

Chỉ được tải khi `js/firebase-config.js` có cấu hình (xem `js/account.js`). Giấy phép: Apache License 2.0, © Google LLC — https://github.com/firebase/firebase-js-sdk/blob/main/LICENSE

Nâng phiên bản: tải 2 file của bản mới vào thư mục `firebase-<phiên bản>/` (tên thư mục đổi theo phiên bản vì `/js/*` được cache `immutable`), sửa lại 2 chỗ trên, đổi hằng `SDK` trong `js/account.js`, cập nhật đường dẫn trong `tests/e2e/account.spec.mjs`.
