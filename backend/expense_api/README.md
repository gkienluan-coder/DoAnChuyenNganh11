# Backend/API: Ví, Thu chi, Danh mục và Định kỳ

Đồ án: *Xây dựng website quản lý thu chi cá nhân* (Nhóm 7). Flask + SQLAlchemy + MySQL (SQLite để chạy thử).

## Chạy dự án

```bash
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                   # sửa DATABASE_URL cho MySQL
flask --app run.py run                                 # hoặc: python run.py
pytest                                                 # chạy kiểm thử
```

Bảng được tạo tự động khi khởi động (`db.create_all()`). Với MySQL, tạo trước database:
`CREATE DATABASE expense_db CHARACTER SET utf8mb4;`

## Quy ước chung

- Xác thực bằng **session cookie**. Mọi yêu cầu `POST/PUT/PATCH/DELETE` (trừ register/login) phải gửi header
  `X-CSRF-Token` với token nhận được từ `/api/auth/register`, `/api/auth/login` hoặc `/api/auth/me`.
- JSON vào/ra. Số tiền trả về dạng **chuỗi** `"1150000.00"` (tránh sai số float), nhận vào là số hoặc chuỗi, tối đa 2 chữ số thập phân.
- Ngày dạng `YYYY-MM-DD`, tháng dạng `YYYY-MM`.
- Lỗi luôn có dạng `{"error": {"code": "...", "message": "...", "details": {"field": "..."}}}`
  với mã: 400 JSON sai · 401 chưa đăng nhập · 403 CSRF · 404 không thuộc về bạn/không tồn tại · 409 xung đột · 422 dữ liệu không hợp lệ.
- `PUT` và `PATCH` giống nhau: chỉ cập nhật các trường được gửi.
- Bản ghi của người khác luôn trả **404** (không lộ sự tồn tại).

## Endpoint

| Nhóm | Method + đường dẫn | Mô tả |
|---|---|---|
| Auth | `POST /api/auth/register`, `/login`, `/logout` · `GET /api/auth/me` | Bản tối thiểu để API chạy độc lập |
| Ví | `GET /api/wallets` | Danh sách ví + `balance` từng ví + `total_balance` |
| | `POST /api/wallets` `{name, initial_balance?}` | Tạo ví |
| | `GET/PATCH/DELETE /api/wallets/<id>` | Xem/sửa/xóa. Xóa → 409 nếu ví còn giao dịch hoặc quy tắc định kỳ |
| Danh mục | `GET /api/categories?type=income\|expense` | Danh sách |
| | `POST /api/categories` `{name, type}` | Tạo |
| | `GET/PATCH/DELETE /api/categories/<id>` | Xóa hoặc đổi loại → 409 nếu đang được dùng |
| Giao dịch | `GET /api/transactions` | Lọc: `month`, `type`, `category_id`, `wallet_id`, `q` (từ khóa ghi chú); phân trang `page`, `per_page` (≤100). Kèm `summary` thu/chi/chênh lệch của **toàn bộ** kết quả lọc |
| | `POST /api/transactions` `{type, wallet_id, category_id, amount, occurred_on?, note?}` | Thêm (mặc định ngày hôm nay) |
| | `GET/PATCH/DELETE /api/transactions/<id>` | Xem/sửa/xóa |
| Định kỳ | `GET /api/recurring?is_active=true\|false` | Danh sách quy tắc |
| | `POST /api/recurring` `{type, wallet_id, category_id, amount, frequency, interval?, start_date, end_date?, note?}` | `frequency`: `daily/weekly/monthly/yearly`; `interval` mặc định 1. Nếu `start_date` ≤ hôm nay thì sinh giao dịch ngay (`generated_count`) |
| | `POST /api/recurring/run` | Sinh các giao dịch đã đến hạn của người dùng hiện tại (chạy lại không sinh trùng) |
| | `GET/PATCH/DELETE /api/recurring/<id>` | Tạm dừng/tiếp tục bằng `{"is_active": false/true}`. Xóa quy tắc **giữ lại** giao dịch đã sinh |

## Giao dịch định kỳ: cách hoạt động

- Quy tắc lưu `start_date`, `frequency`, `interval`, `end_date`. Mỗi lần đến hạn, hệ thống tạo một **giao dịch thật** (có `recurring_id`),
  nên số dư, báo cáo, ngân sách đều tính như giao dịch thường.
- Lịch hằng tháng tính từ `start_date` nên không bị trôi: bắt đầu 31/01 → 28/02 → 31/03 → 30/04.
- Không sinh trùng: ràng buộc duy nhất `(recurring_id, occurred_on)` + khóa dòng khi chạy.
- Bỏ lỡ nhiều kỳ (lâu không mở web) sẽ được sinh bù, tối đa 366 giao dịch mỗi lần chạy.
- Tạm dừng rồi tiếp tục: **bỏ qua** các kỳ đã lỡ, không sinh bù.
- Quy tắc đã sinh giao dịch thì không đổi `frequency/interval/start_date` (→ 409), chỉ sửa được số tiền, ghi chú, danh mục, ví, `end_date`, `is_active`.
- Nơi kích hoạt: (1) frontend gọi `POST /api/recurring/run` khi người dùng mở trang Tổng quan/Giao dịch;
  (2) cron/Task Scheduler chạy mỗi ngày: `flask --app run.py run-recurring`.

## Quy tắc nghiệp vụ đã áp dụng (theo mục 3.2–3.4 của đề tài)

- Số dư ví = số dư ban đầu + tổng thu − tổng chi, tính lại từ giao dịch mỗi lần xem.
- Ví và danh mục của giao dịch phải thuộc người dùng đang đăng nhập; danh mục thu chỉ cho khoản thu, danh mục chi chỉ cho khoản chi
  (kiểm tra cả khi sửa giao dịch).
- Ví/danh mục đang được dùng không bị xóa tùy tiện.
- Tên ví không trùng trong cùng người dùng; tên danh mục không trùng trong cùng loại.

## Cấu trúc

```
app/
  models.py            User, Wallet, Category, Transaction, RecurringTransaction
  validation.py        kiểm tra & chuẩn hóa dữ liệu đầu vào
  security.py          login_required, CSRF, kiểm tra quyền sở hữu
  errors.py            định dạng lỗi JSON
  routes/              auth, wallets, categories, transactions, recurring
  services/
    balances.py        tính số dư
    schedule.py        tính ngày định kỳ (thuần Python)
    recurring.py       sinh giao dịch đến hạn
tests/                 test_schedule.py (logic lịch), test_api.py (API end-to-end)
```

## Ghép với phần của thành viên khác

- `routes/auth.py` là bản tối thiểu; nếu bạn phụ trách tài khoản đã có bản riêng, chỉ cần giữ nguyên session key `user_id`
  và hàm `issue_csrf_token()`.
- Ngân sách và Báo cáo có thể dùng lại `Transaction` (lọc theo `category_id`, `type`, `occurred_on`) và `services/balances.py`.
