/* OFFLINE TRACKER — cấu hình Firebase cho tính năng đăng nhập và đồng bộ nhật ký.

   Để null: web chạy như trước (không có nút đăng nhập, dữ liệu chỉ nằm trên trình duyệt).
   Điền cấu hình: nút "Đăng nhập" xuất hiện; người dùng đăng nhập bằng Google hoặc email/mật khẩu
   và nhật ký (kể cả lịch sử) được đồng bộ lên Firestore, mở được trên mọi thiết bị.

   Lấy cấu hình ở Firebase console → Project settings → Your apps → Web app → firebaseConfig.
   Các giá trị này không phải bí mật (chúng luôn nằm trong mã của trang); dữ liệu được bảo vệ
   bằng Firestore Security Rules trong file firestore.rules. Hướng dẫn đầy đủ: README, mục "Đăng nhập". */
window.OT_FIREBASE = null;

/* Ví dụ:
window.OT_FIREBASE = {
    apiKey: 'AIza...',
    authDomain: 'ten-project.firebaseapp.com',
    projectId: 'ten-project',
    appId: '1:1234567890:web:abcdef',
};
*/
