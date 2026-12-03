# CSDL MySQL dùng chung

| Nhóm | Bảng |
|---|---|
| B Tài khoản và bảo mật | users, user_sessions, auth_audit_logs, password_reset_tokens (mã cũ), password_reset_otps (OTP mới) |
| C Ví và giao dịch | wallets, categories, transactions, wallet_transfers, recurring_transactions, recurring_executions |
| D Ngân sách và tiết kiệm | budgets, saving_goals, saving_goal_entries, alerts |
| E Thống kê | Truy vấn trực tiếp dữ liệu nghiệp vụ; không lưu một bản sao tổng thu chi |
| A AI Agent và RAG | ai_conversations, ai_messages, rag_documents, rag_chunks, ai_agent_logs |
| Nhật ký nghiệp vụ | audit_logs |

## Quy ước bàn giao

- ID: BIGINT UNSIGNED. Tiền: DECIMAL(18,2), không dùng FLOAT. Đọc DECIMAL từ mysql2 dưới dạng chuỗi và dùng phép toán decimal chính xác cho nghiệp vụ.
- Tất cả dữ liệu cá nhân phải được lọc qua user_id lấy từ JWT đã xác thực. Khóa ngoại đơn hiện có không tự bảo đảm ví và giao dịch cùng chủ; C phải kiểm tra quyền sở hữu trong API.
- wallets.initial_balance là số dư ban đầu, không phải số dư hiện tại. Số dư = initial_balance + thu - chi + chuyển vào - chuyển ra. Dùng wallet_transfers làm nguồn chuyển tiền; không đồng thời cộng cả wallet_transfers và giao dịch transfer cũ.
- Chuyển khác tiền tệ: from_amount, to_amount, exchange_rate là tỷ giá đã chốt tại giao dịch. Không tự dùng một tỷ giá giả; lưu giá trị thực tế người dùng xác nhận. Chuyển cùng loại tiền có exchange_rate=1 và hai amount bằng nhau.
- Tiết kiệm: saving_goal_entries lưu deposit/withdraw. Tiến độ = tổng deposit - tổng withdraw. Nếu trích tiền ví, D và C thống nhất tạo đúng một khoản chi nguồn; không chỉ gán wallet_id rồi mặc định số dư đã giảm.
- budgets.month là ngày đầu tháng. Lọc giao dịch bằng khoảng [đầu tháng, đầu tháng kế tiếp), cùng user, category, currency.
- recurring_executions có unique(recurring_id,due_date) để tránh chạy hai lần cùng kỳ. C phải tạo giao dịch và bản ghi thực thi trong cùng transaction.
- Các cột JSON embedding lưu vector và tên mô hình. Đây không phải chỉ mục vector; A thực hiện tìm kiếm ngữ nghĩa trong dịch vụ RAG. FULLTEXT chỉ phục vụ tìm từ khóa. Khi tài liệu user_id NULL thì dùng chung; tài liệu riêng phải lọc theo người dùng.
- ai_agent_logs có FK kép để cuộc chat và nhật ký thuộc cùng user. Không đưa mật khẩu, JWT, OTP hoặc khóa API vào request_data/result_data.
- language lưu tùy chọn vi/en. Giao diện B hiện bằng tiếng Việt; chưa dịch toàn bộ sang tiếng Anh.

## Kiểm tra trong Workbench

```sql
USE quan_ly_thu_chi;
SHOW TABLES;
SHOW CREATE TABLE password_reset_otps;
SHOW CREATE TABLE ai_conversations;
SHOW CREATE TABLE budgets;
SELECT id, user_id, attempts, delivery_status, expires_at, used_at
FROM password_reset_otps ORDER BY created_at DESC LIMIT 10;
SELECT id, user_id, revoked_at, expires_at FROM user_sessions ORDER BY id DESC;
```

Không đưa password_hash, otp_hash, JWT hay App Password vào ảnh báo cáo. Các gói demo cũ trong database chỉ dùng đọc/kiểm tra; không dùng để thay database đang chạy.

password_reset_otps.delivery_channel: email/sms, mặc định email cho dữ liệu cũ. Cài mới INSTALL_ALL đã bao gồm cột; nâng cấp bản trước SMS bằng UPGRADE_SMS.sql. Không đổi tên DB hay tạo database thứ hai.
