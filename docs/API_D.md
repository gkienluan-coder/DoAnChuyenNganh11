# API khối D: ngân sách và tiết kiệm

## Xuất tùy chỉnh `/exports`

| Method và đường dẫn | Body hoặc kết quả |
|---|---|
| POST `/exports/preview` | Body `CustomExportConfig`; trả `{counts, total, maxRows}` để xem số bản ghi dự kiến. |
| POST `/exports/xlsx` | Cùng body; trả file Excel `.xlsx` với một sheet cho mỗi loại được chọn. |

`CustomExportConfig` có dạng:

```json
{
  "dataTypes": ["income", "expense", "budget", "category", "wallet"],
  "from": "2026-10-01",
  "to": "2026-10-31",
  "fields": ["date", "amount", "category", "note", "type", "wallet"],
  "filters": {
    "categoryId": "12",
    "walletId": "3",
    "type": "expense",
    "minAmount": "100000",
    "maxAmount": "5000000"
  },
  "sortBy": "date",
  "sortDirection": "desc",
  "fileName": "bao-cao-thang-10"
}
```

`dataTypes` hỗ trợ `income`, `expense`, `budget`, `category`, `wallet`; `fields` chỉ áp dụng cho sheet giao dịch. Sheet ngân sách có kỳ, danh mục, hạn mức, đã chi, tiền tệ và ngưỡng cảnh báo; sheet danh mục/ví có các trường đặc thù tương ứng. Ngày giao dịch lọc theo `[from 00:00:00, ngày sau to 00:00:00)` theo ngày lịch; ngân sách lấy các tháng giao nhau với khoảng ngày; danh mục và ví không lọc ngày. Bộ lọc danh mục/ví/loại/số tiền và sắp xếp áp dụng cho sheet giao dịch. Giao dịch phân trang không bị áp dụng trong xuất.

Mọi endpoint bắt buộc có Bearer token; quyền sở hữu chỉ lấy từ JWT ở server. Trường sắp xếp và dữ liệu được whitelist/validate, các giá trị SQL dùng placeholder. Tối đa 10.000 bản ghi mỗi lần; route giới hạn 10 yêu cầu/phút mỗi IP. Nội dung văn bản Excel được xử lý để tránh formula injection. ExcelJS tạo header có màu, bộ lọc, cố định dòng đầu, định dạng ngày/tiền và tổng thu/chi khi cột số tiền được chọn. Phiên bản hiện tại chỉ xuất Excel; PDF/CSV/JSON chưa được bật.

Preset của giao diện được lưu trong localStorage của trình duyệt, tách theo `profile.id`; preset không đồng bộ giữa thiết bị. Không lưu JWT vào preset.

## Dashboard

| Method và đường dẫn                                  | Body hoặc kết quả                                              |
| ---------------------------------------------------- | -------------------------------------------------------------- |
| GET /dashboard?period=month&month=YYYY-MM            | Thu/chi theo tháng; `month` tùy chọn, mặc định tháng hiện tại. |
| GET /dashboard?period=quarter&year=YYYY&quarter=1..4 | Thu/chi theo quý.                                              |
| GET /dashboard?period=year&year=YYYY                 | Thu/chi theo năm.                                              |

Dashboard trả `income`, `expense`, `balance` theo từng loại tiền; `timeline`, `categories` (kèm tỷ lệ), `recentTransactions`, `budgetWarnings` và `comparison` với kỳ liền trước. `balance` là số dư hiện tại, không bị thay đổi theo bộ lọc kỳ. Kỳ không có giao dịch trả danh sách biểu đồ/giao dịch rỗng và tổng thu/chi bằng 0.

Số dư bao gồm số dư ban đầu, thu/chi và chuyển ví; các loại tiền được trả riêng, không tự quy đổi. Cần token đăng nhập hợp lệ.

## Giao dịch `/transactions`

| Method và đường dẫn       | Body hoặc kết quả                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| GET /transactions         | Danh sách phân trang; lọc bằng `type`, `categoryId`, `walletId`, `from`, `to`, `minAmount`, `maxAmount`, `search`, `page`, `limit` (tối đa 100). |
| GET /transactions/options | Ví và danh mục mà tài khoản được phép sử dụng.                                                                                                   |
| POST /transactions        | `{type:"income"                                                                                                                                  | "expense", amount, walletId, categoryId?, date:"YYYY-MM-DD", note?}`; trả 201 + `transaction`. |
| PUT /transactions/:id     | Thay thông tin giao dịch với cùng cấu trúc body.                                                                                                 |
| DELETE /transactions/:id  | Xóa giao dịch thuộc tài khoản hiện tại.                                                                                                          |

Mọi thao tác lấy user từ JWT. Ví phải thuộc user; danh mục phải là của user hoặc danh mục mặc định và phải cùng loại với giao dịch. Tiền tệ giao dịch khớp với tiền tệ ví.

## Ví `/wallets`

| Method và đường dẫn | Body hoặc kết quả                                                    |
| ------------------- | -------------------------------------------------------------------- | ------ | --------- | ------------------------ | --------------------------------------------- |
| GET /wallets        | Danh sách ví và số dư đã tính từ số dư đầu kỳ, giao dịch, chuyển ví. |
| POST /wallets       | `{name, type?:"cash"                                                 | "bank" | "ewallet" | "other", currency?:"VND" | "USD", initialBalance?}`; trả 201 + `wallet`. |

## Danh mục `/categories`

| Method và đường dẫn                  | Body hoặc kết quả                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- | ---------------------------------- |
| GET /categories?type=income\|expense | Danh mục của user và danh mục mặc định.                                                           |
| POST /categories                     | `{name, type:"income"                                                                             | "expense"}`; trả 201 + `category`. |
| PUT /categories/:id                  | `{name, type}`. Không đổi loại khi đang được giao dịch, ngân sách hoặc giao dịch định kỳ sử dụng. |
| DELETE /categories/:id               | Xóa danh mục chưa được sử dụng; trả 409 nếu còn tham chiếu.                                       |

Node khởi tạo 20 danh mục mặc định (8 thu, 12 chi) vào `categories` khi khởi động. Việc khởi tạo dùng MySQL advisory lock và kiểm tra tên/loại nên chạy lặp không tạo bản sao. Nếu user đã có danh mục riêng trùng tên với mặc định, danh mục riêng được ưu tiên hiển thị; dữ liệu cũ không bị đổi. Danh mục mặc định dùng chung chỉ đọc; danh mục cá nhân có thể sửa và xóa khi không còn được giao dịch/ngân sách/định kỳ tham chiếu.

## Quy ước tiền

API lưu số tiền trong các cột `DECIMAL`, không lưu chuỗi đã phân cách hàng nghìn. Backend nhận chuỗi chuẩn như `1000000.50` và chuỗi nhập kiểu Việt Nam như `1.000.000` hoặc `1.250.000,5`; tối đa hai chữ số thập phân, số âm và định dạng sai bị từ chối. Giao diện hiển thị VND kiểu `1.000.000 ₫`, giữ phần lẻ khác 0 (ví dụ `1.250.000,5 ₫`).

Base URL: http://localhost:5000/api. JSON UTF-8. Mọi API cần `Authorization: Bearer <token>`. `user_id` luôn lấy từ JWT (`req.user.id`), không nhận từ body. Tiền gửi và nhận dạng chuỗi ("2500000.00"), tối đa 2 chữ số thập phân, tiền tệ VND hoặc USD.

## Ngân sách `/budgets`

| Method và đường dẫn                     | Body hoặc kết quả                                                                                                                                                           |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET /budgets?month=YYYY-MM&currency=VND | Danh sách ngân sách của tháng (mặc định tháng hiện tại). Mỗi mục có `spent`, `remaining`, `usedPercent`, `status` (ok / near / exceeded). Có tạo cảnh báo nếu near/exceeded |
| POST /budgets                           | `{categoryId, month:"2026-10", limitAmount, currency?:"VND", warningPercent?:80}`; trả 201 + `budget`                                                                       |
| GET /budgets/:id                        | Một ngân sách kèm mức dùng                                                                                                                                                  |
| PUT /budgets/:id                        | `{limitAmount?, warningPercent?}`. Không đổi được danh mục, tháng, tiền tệ                                                                                                  |
| DELETE /budgets/:id                     | Xóa ngân sách                                                                                                                                                               |

Quy tắc: danh mục phải là danh mục **chi** của user hoặc danh mục mặc định. Mỗi (danh mục, tháng, tiền tệ) chỉ có một ngân sách (409 nếu trùng). Chi tiêu = tổng giao dịch `expense` cùng user, danh mục, tiền tệ, trong [đầu tháng, đầu tháng kế tiếp). `near` từ `warningPercent` (mặc định 80%); `exceeded` khi chi > hạn mức (đúng 100% vẫn là `near`).

## Mục tiêu tiết kiệm `/saving-goals`

| Method và đường dẫn            | Body hoặc kết quả                                                                                           |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| GET /saving-goals              | Danh sách mục tiêu kèm `saved`, `percent` (tối đa 100), `remaining`, `status` (active / achieved / overdue) |
| POST /saving-goals             | `{name, targetAmount, deadline?:"YYYY-MM-DD", currency?:"VND"}`; trả 201                                    |
| GET /saving-goals/:id          | Mục tiêu + 100 lần nộp/rút gần nhất                                                                         |
| PUT /saving-goals/:id          | `{name?, targetAmount?, deadline?}` (deadline null/"" để xóa hạn). Không đổi được tiền tệ                   |
| DELETE /saving-goals/:id       | Xóa mục tiêu và các lần nộp/rút                                                                             |
| GET /saving-goals/:id/entries  | Lịch sử nộp/rút (200 dòng gần nhất)                                                                         |
| POST /saving-goals/:id/entries | `{entryType:"deposit"\|"withdraw", amount, walletId?, note?}`; trả 201 + `goal` đã cập nhật                 |

Tiến độ = tổng deposit − tổng withdraw. Rút không được vượt số đã tiết kiệm (400). `walletId` (nếu có) phải là ví của user và cùng tiền tệ với mục tiêu; **chỉ ghi nguồn tham khảo, không tự trừ số dư ví và không tự tạo giao dịch chi**. Cần thống nhất với khối C nếu muốn trừ ví thật.

## Cảnh báo `/alerts`

| Method và đường dẫn   | Body hoặc kết quả                               |
| --------------------- | ----------------------------------------------- |
| GET /alerts?unread=1  | `{unreadCount, alerts}` (100 cảnh báo gần nhất) |
| PUT /alerts/:id/read  | Đánh dấu một cảnh báo đã đọc                    |
| POST /alerts/read-all | Đánh dấu tất cả đã đọc                          |

Cảnh báo `budget_near` / `budget_exceeded` được tạo khi gọi `GET /budgets`, mỗi ngân sách và mỗi loại chỉ tạo một lần.

## Mã lỗi

400: dữ liệu không hợp lệ. 401: chưa đăng nhập hoặc phiên hết hạn. 404: không tồn tại hoặc không thuộc user. 409: ngân sách trùng (danh mục, tháng, tiền tệ). Thông báo lỗi dạng `{ "message": "..." }` giống khối B.
