# API khối B

Base URL: http://localhost:5000/api. JSON UTF-8. Các API bảo vệ nhận `Authorization: Bearer <token>`. Không gửi mật khẩu/OTP vào URL.

| Method và đường dẫn | Body hoặc kết quả |
|---|---|
| GET /health | Kiểm tra kết nối MySQL |
| POST /auth/register | `{fullName,registerBy:"email",email,password}` hoặc `{fullName,registerBy:"phone",phone,password}`; trả token, user, next |
| POST /auth/login | `{identifier,password}`; identifier là Email hoặc SĐT; trả token, user, next |
| POST /auth/logout | Bảo vệ; thu hồi phiên hiện tại |
| POST /auth/forgot-password | `{identifier,channel:"email"}` hoặc `{identifier,channel:"sms"}`; mặc định email; trả `{message,requestId}`, không trả raw OTP |
| POST /auth/reset-password | `{requestId,otp,newPassword}`; OTP giữ dạng chuỗi 6 số để không mất số 0 đầu |
| GET /profile | Bảo vệ; trả user công khai, không password_hash |
| PUT /profile | Bảo vệ; `{fullName,email,phone,currency,language}`; fullName 1–100 ký tự, email tối đa 190 ký tự; currency VND/USD, language vi/en |
| PUT /profile/password | Bảo vệ; `{currentPassword,newPassword}`; thu hồi mọi phiên |
| PUT /profile/onboarding | Bảo vệ; `{completed:true}` hoặc `{skipped:true}` |
| GET /security/sessions | Bảo vệ; danh sách phiên và cờ current |
| DELETE /security/sessions/:id | Bảo vệ; thu hồi một phiên khác của cùng tài khoản |
| POST /security/sessions/revoke-others | Bảo vệ; thu hồi mọi phiên khác, giữ hiện tại |
| GET /security/audit-logs | Bảo vệ; 50 sự kiện gần nhất của tài khoản |
| GET /security/events | Bảo vệ; SSE qua fetch với Authorization header; nhận session_revoked |

`requireAuth` gán req.user.id và req.user.jti. Khối C/D/E phải sử dụng req.user.id khi lọc, không lấy user_id trong body làm quyền sở hữu. Trước khi thao tác ví/danh mục/mục tiêu, kiểm tra chúng thuộc user hoặc là danh mục mặc định được phép dùng.

401: phiên hết hạn/thu hồi → xóa token và về đăng nhập. 409: Email/SĐT trùng. 423: tài khoản khóa tạm. 429: quá nhiều yêu cầu. 503 ở Quên mật khẩu: thiếu cấu hình hoặc lỗi gửi email/SMS. 429: gồm đổi kênh trong cooldown, yêu cầu trước chưa gửi/đã dùng, hoặc đạt 5 SMS trong 24 giờ.

Gửi lại dưới 60 giây trả cùng requestId của yêu cầu gần nhất, không gửi thêm email. Với tài khoản không tồn tại hoặc không có email, trả thông báo chung và requestId không dùng để đặt mật khẩu được.

Giới hạn IP hiện nằm trong bộ nhớ của một tiến trình backend. Nếu triển khai nhiều máy chủ, cần thay bằng kho giới hạn dùng chung. SSE đẩy tức thời trên một tiến trình; kiểm tra phiên mỗi 15 giây và khi quay lại tab là lớp dự phòng.

SMS gửi đến phone_normalized đang lưu trong tài khoản, hiện chỉ nhận số di động Việt Nam. Khi chuyển kênh, phải chờ cooldown của tài khoản; gửi lại sau 60 giây vô hiệu mã trước của mọi kênh. Cột password_reset_otps.delivery_channel lưu email/sms; mã cũ được mặc định email. Provider chấp nhận SMS không chứng minh điện thoại nhận được tin. Xem mục OTP email và SMS trong README.md ở thư mục gốc.
