# Phần B — Trần Ngọc Xuân Hiền

Tài khoản, bảo mật và CSDL chung cho web quản lý thu chi cá nhân.
React/Vite + Node.js/Express + MySQL Server. Nhóm dùng một CSDL `quan_ly_thu_chi` cho đồ án web và môn Hệ quản trị CSDL.

## Bản này có gì?

- Đăng ký bằng email hoặc SĐT, tự đăng nhập sau đăng ký, hướng dẫn sử dụng.
- Đăng nhập, đăng xuất, hồ sơ, đổi mật khẩu.
- Danh sách phiên đăng nhập và thu hồi phiên; phiên bị thu hồi tự về đăng nhập.
- Khóa tạm khi đăng nhập sai nhiều lần, nhật ký bảo mật, mã hóa mật khẩu.
- Luồng khôi phục mật khẩu bằng OTP email/SMS đã tích hợp; gửi/nhận thật trên máy Hiền chưa được xác nhận.
- Dashboard hiển thị tổng thu/chi theo tháng/quý/năm, số dư ví, biểu đồ theo danh mục và so sánh kỳ trước qua `GET /api/dashboard`.
- Node khởi tạo 20 danh mục thu/chi mặc định theo cách idempotent; quản lý danh mục, ví và CRUD giao dịch được nối vào React qua API có xác thực.
- Tiền nhập hỗ trợ số thuần hoặc dấu phân cách kiểu Việt Nam; VND hiển thị thống nhất dạng `1.000.000 ₫`, giữ tối đa hai chữ số lẻ.
- CSDL chung: 21 bảng, 2 view; dữ liệu giả lập 2 tài khoản và 236 giao dịch.

Giao diện React có đăng nhập, dashboard, trang ví/danh mục/giao dịch/báo cáo và chatbot AI nổi ở góc dưới bên phải. Node.js cung cấp các API tài khoản, ví, danh mục, giao dịch và proxy `/api/ai` tới AI service. `backend/expense_api` vẫn là Flask API độc lập cho các chức năng định kỳ và một số API mở rộng; không dùng nó làm nguồn dữ liệu song song cho các màn React đã nối Node.

## Các thư mục

| Thư mục  | Nội dung                                                                                        |
| -------- | ----------------------------------------------------------------------------------------------- |
| backend  | API tài khoản/bảo mật/ngân sách (Node), API ví/thu chi độc lập (Flask), test và script kiểm tra |
| frontend | Giao diện tài khoản của phần B                                                                  |
| database | Cấu trúc CSDL, dữ liệu mẫu, kiểm tra và truy vấn nhóm                                           |
| docs     | Hợp đồng API, quy ước CSDL và sơ đồ ERD                                                         |

## 1. Chuẩn bị

Cài Node.js 22.12 trở lên hoặc Node.js 24, MySQL Server 8.0.16 trở lên và MySQL Workbench; dùng MySQL 8.0 như nhóm. Mở thư mục PHAN_B_HIEN bằng VS Code. MySQL Server phải đang chạy.

Nếu đang dùng bản cũ: giữ nguyên CSDL; dừng backend/frontend cũ; copy backend/.env cũ sang backend/.env ở thư mục này. Không chạy đồng thời hai bản.

## 2. Nhập CSDL bằng Workbench

1. Kết nối MySQL trên máy mình.
2. File → Open SQL Script → database/INSTALL_ALL.sql.
3. Bấm Ctrl + Shift + Enter chạy toàn bộ. Script tạo bảng còn thiếu và nâng cấp các cột, gồm OTP email/SMS. Không xóa database hay bảng dữ liệu.
4. Nếu muốn dữ liệu phát triển: mở database/DU_LIEU_MAU.sql, chạy toàn bộ.
5. Mở database/KIEM_TRA.sql, chạy để xem cấu trúc và số liệu mẫu.

Nếu có lỗi đỏ, đọc lỗi đầu tiên trong Action Output trước khi tiếp tục. Với database cùng tên nhưng cấu trúc đã bị sửa khác, cần đối chiếu định nghĩa; CREATE TABLE IF NOT EXISTS không tự sửa mọi cấu trúc bất kỳ.

Dữ liệu mẫu chỉ tạo tài khoản chưa tồn tại. Chạy lại không nhân đôi giao dịch, không đổi mật khẩu và không sửa tài khoản mẫu đã có. Nếu một tài khoản mẫu đã tồn tại nhưng thiếu dữ liệu, script bỏ qua tài khoản đó.

Hai tài khoản mẫu:

- demo.hien@example.test
- demo.khac@example.test
- Mật khẩu khởi tạo: Demo@2026; chỉ dùng phát triển, đổi khi đưa lên môi trường dùng thật.

Mỗi tài khoản mới có 118 giao dịch tháng 08–10/2026, tổng thu 36.000.000 VND và chi 15.190.000 VND. Email .test không nhận OTP. AI sử dụng collection ChromaDB hiện có tại `AI/rag/vectorstore`; không chạy ingest lại nếu không có tài liệu mới.

## 3. Cấu hình backend

Nếu chưa có backend/.env, copy backend/.env.example thành backend/.env. Điền:

```env
PORT=5000
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=MAT_KHAU_MYSQL_TREN_MAY_BAN
DB_NAME=quan_ly_thu_chi
JWT_SECRET=CHUOI_NGAU_NHIEN_RIENG
JWT_EXPIRES_IN=7d
```

Đây là giá trị mẫu, thay mật khẩu và JWT_SECRET thật trên máy bạn. Tạo JWT_SECRET bằng:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Giữ nguyên các dòng cấu hình email/SMS nếu đã thiết lập. Không gửi .env thật, Auth Token, App Password hoặc mật khẩu MySQL trong ZIP bàn giao.

## 4. Chạy AI, backend và frontend trên Windows (Git Bash)

Cài Python 3.11 trở lên, Node.js 22.12 trở lên hoặc Node.js 24, MySQL Server 8.0.16 trở lên và Ollama. Trong Ollama, tải model dùng trong dự án:

```bash
ollama pull qwen2.5:3b
```

Trước tiên cấu hình `backend/.env` theo mục 3, đảm bảo MySQL đang chạy. Từ thư mục gốc `PHAN_B_HIEN`, mở **ba cửa sổ Git Bash**. Chỉ cần cài dependency một lần:

```bash
# Cửa sổ 1: AI RAG
cd AI
python -m venv .venv  # bỏ qua nếu AI/.venv đã tồn tại
source .venv/Scripts/activate
export PYTHONUTF8=1
python -m pip install --upgrade pip
pip install -r requirements.txt
python app.py
```

```bash
# Cửa sổ 2: backend Node.js
cd backend
npm install
npm run dev
```

```bash
# Cửa sổ 3: frontend React/Vite
cd frontend
npm install
npm run dev
```

Nếu đã cài dependency trước đó, những lần chạy sau chỉ cần kích hoạt `.venv` và chạy `python app.py` trong cửa sổ AI; chạy `npm run dev` trong hai cửa sổ còn lại. AI dùng `AI_SERVICE_URL=http://127.0.0.1:8000` mặc định; chỉ đặt biến này trong `backend/.env` nếu cần đổi địa chỉ. Không cấu hình Ollama hay khóa bí mật trong frontend.

Mở địa chỉ Vite hiện trong terminal, thường là http://localhost:5173. Kiểm tra backend tại http://localhost:5000/api/health và AI tại http://127.0.0.1:8000/api/health. Sau khi đăng nhập, bấm nút chat ở góc dưới bên phải để hỏi AI. Nếu AI/Ollama chưa chạy, website và các API không liên quan vẫn hoạt động; chatbot sẽ báo lỗi dịch vụ.

Các câu hỏi về số dư, thu/chi, danh mục và so sánh kỳ được tính từ MySQL qua Backend API đã xác thực. `POST /api/ai/chat` chuyển câu hỏi cá nhân tới Flask bằng danh tính HMAC ngắn hạn; Flask gọi API nội bộ `POST /api/ai/internal/finance`. API nội bộ chỉ chấp nhận danh tính do Backend ký, không tin `user_id` từ nội dung gửi lên. Truy vấn dùng tham số SQL, giới hạn theo tài khoản, lọc ngày bắt đầu (bao gồm) đến ngày kết thúc (không bao gồm), bỏ qua giao dịch `transfer`; tiền từng currency được cộng riêng. Ollama chỉ diễn đạt kết quả có cấu trúc từ MySQL, không tự sinh SQL. Ngày nghiệp vụ được hiểu theo múi giờ `Asia/Ho_Chi_Minh`. Chuyển tiền giữa ví chỉ ảnh hưởng số dư từng ví, không tính là thu nhập/chi tiêu; giao dịch đã xóa không còn trong dữ liệu để thống kê. Câu hỏi kiến thức tài chính vẫn dùng AI/RAG. Phần này không yêu cầu migration hay thay đổi `.env`.

Chạy kiểm tra sau khi lấy thay đổi:

```powershell
cd backend
npm.cmd test
cd ..\frontend
npm.cmd run build
```

Các kiểm thử backend mặc định dùng dữ liệu SQL giả lập, kiểm tra lọc theo người dùng, khoảng ngày/tháng, tách tiền tệ, chuyển ví, số liệu rỗng và lời khuyên tiết kiệm. Để đối chiếu truy vấn AI với dữ liệu MySQL hiện có, từ PowerShell chạy kiểm thử tích hợp chỉ đọc:

```powershell
cd backend
$env:RUN_MYSQL_AI_TESTS = "1"
node --test test/ai-finance.mysql.test.js
Remove-Item Env:RUN_MYSQL_AI_TESTS
```

Kiểm thử này yêu cầu cấu hình `backend/.env`, ít nhất hai tài khoản có tổng chi khác nhau và có giao dịch chi tháng 10/2026; nó chỉ chạy `SELECT`, không thêm/sửa/xóa dữ liệu. `backend/test/mysql.integration.js` là bộ kiểm thử riêng cho MySQL thử nghiệm cổng 13306; không chạy bộ đó trên database cá nhân. Muốn kiểm tra giao diện, khởi động các dịch vụ như trên, đăng nhập tài khoản có giao dịch rồi hỏi chatbot.

Nếu Python package cài lỗi trên phiên bản Python đang dùng, cài Python 3.12, tạo môi trường mới bằng phiên bản đó sau khi lưu/đổi tên `.venv` cũ; không xóa môi trường cũ khi chưa cần. Nếu backend báo không kết nối được MySQL, khởi động MySQL Server, kiểm tra cấu hình DB trong `backend/.env`, rồi mở lại `http://localhost:5000/api/health`. Nếu thông báo nói thiếu database/bảng, chạy `database/INSTALL_ALL.sql` trong MySQL Workbench.

Nếu chatbot báo `HTTP 404`, hãy dừng rồi khởi động lại Node.js backend trong thư mục `backend` để nạp route `/api/ai` mới. Nếu báo `ECONNREFUSED`, xác nhận AI đang chạy tại `http://127.0.0.1:8000/api/health` và backend có `AI_SERVICE_URL=http://127.0.0.1:8000` (hoặc đúng URL đang dùng). Xem cửa sổ backend để biết đường dẫn lỗi, HTTP status và nguyên nhân kết nối; xem cửa sổ AI để biết lỗi ChromaDB/Ollama.

Nếu `/api/health` hoặc đăng nhập báo không kết nối được MySQL, hãy khởi động MySQL Server, kiểm tra `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` và `DB_NAME` trong `backend/.env`, rồi mở lại `http://localhost:5000/api/health`. Nếu thông báo nói thiếu database/bảng, chạy `database/INSTALL_ALL.sql` trong MySQL Workbench.

## 5. OTP email và SMS

Các chức năng tài khoản khác chạy được khi chưa cấu hình gửi OTP. Không có OTP demo trả về API.

### Email

Cấu hình backend/.env với Gmail gửi thư của nhóm:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
EMAIL_USER=GMAIL_GUI_THU
EMAIL_APP_PASSWORD=MAT_KHAU_UNG_DUNG_GMAIL
```

Thay bằng thông tin thật. App Password khác mật khẩu Gmail; cần bật xác minh hai bước, tạo tại https://myaccount.google.com/apppasswords. Backend của nhóm dùng tài khoản gửi thư này để gửi tới email của từng người dùng.

Trong thư mục backend, chạy npm.cmd run check-email. Lệnh chỉ kiểm tra kết nối SMTP, chưa xác nhận thư tới hộp thư. Để kiểm tra thật: tài khoản có email nhận thư → Quên mật khẩu → Email → Gửi OTP → kiểm tra hộp thư/thư rác → nhập mã và đặt mật khẩu mới. Tài khoản đăng ký SĐT cần lưu email trong Hồ sơ để dùng kênh Email.

### SMS

Adapter dùng Twilio Programmable Messaging. Cấu hình backend/.env:

```env
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_SMS_FROM=
TWILIO_MESSAGING_SERVICE_SID=
```

Điền SID và Auth Token thật; cần TWILIO_SMS_FROM là người gửi được cấp quyền hoặc Messaging Service SID có người gửi phù hợp. Có Messaging Service thì hệ thống ưu tiên nó. Không tự điền số điện thoại cá nhân vào From.

Với số Việt Nam, Twilio yêu cầu đăng ký tên gửi và mẫu tin; SMS thật có phí và phụ thuộc tuyến gửi/duyệt của nhà cung cấp. Xác minh tài khoản Twilio chưa đủ để web gửi tin. Xem https://www.twilio.com/en-us/guidelines/vn/sms. Cần xác nhận người gửi và mẫu tin được duyệt, bao gồm tên ứng dụng phù hợp trong nội dung OTP, trước khi kiểm thử giao tin thực tế.

npm.cmd run check-sms trong backend chỉ kiểm tra cấu hình/tài khoản, không gửi tin hay xác nhận sender được duyệt. Kiểm thử thật: tài khoản có SĐT Việt Nam → Quên mật khẩu → SMS → nhận mã trên điện thoại → đặt lại mật khẩu. Provider chấp nhận yêu cầu chưa chứng minh điện thoại đã nhận SMS.

OTP 6 số, hạn 10 phút, dùng một lần; sai 5 lần bị vô hiệu. Gửi lại cách nhau ít nhất 60 giây; tối đa 5 yêu cầu SMS/tài khoản/24 giờ. Luồng reset giới hạn 20 yêu cầu/IP trong 15 phút. Khi thấy thao tác quá nhiều lần, ngừng gửi và chờ hết hạn giới hạn.

## 6. Hướng dẫn nhóm ghép phần mình

- Hiền/B: tài khoản, bảo mật, cấu trúc CSDL chung.
- Luân/A: giao diện chung, AI Agent, RAG và dữ liệu.
- An/C: ví, giao dịch, danh mục và định kỳ.
- Huy/D: ngân sách và tiết kiệm.
- Phát/E: dashboard và thống kê từ dữ liệu nghiệp vụ.

Các bạn có thể nhập cùng cấu trúc trên máy riêng để phát triển; dữ liệu không tự đồng bộ giữa các máy. Khi ghép, dùng một backend và một database thống nhất. Không chép đè database của nhau.

Đọc docs/API_B.md để dùng API tài khoản, docs/CSDL_CHUNG.md để hiểu số dư/tỷ giá/quyền sở hữu và docs/ERD.mmd để xem quan hệ. Cấu trúc cột đầy đủ nằm trong database/INSTALL_ALL.sql. database/TRUY_VAN_NHOM.sql là truy vấn tham khảo A–E, chưa thay thế việc đo tối ưu trước/sau trên dữ liệu lớn.

API lấy user_id từ JWT đã xác thực, kiểm tra dữ liệu thuộc đúng người dùng. Tiền dùng DECIMAL, không cộng trực tiếp VND và USD. Thống nhất với Hiền trước khi đổi cấu trúc bảng.

## 7. Kiểm tra và giới hạn bàn giao

Bản sửa đã cài thư viện bằng npm ci cho cả backend và frontend, qua 17 kiểm thử tự động backend, build frontend thành công và toàn bộ kiểm thử tích hợp MySQL 8.0.46 + HTTP. Bao gồm nhật ký yêu cầu OTP không lưu mã bí mật, cấu trúc 21 bảng/2 view, nhập lại migration, OTP một lần, thu hồi phiên SSE, khóa đăng nhập, dữ liệu mẫu 236 giao dịch và truy vấn A–E. Luồng giao diện trên Chromium đã được kiểm tra ở bản trước; lần sửa này frontend không thay đổi. Build có cảnh báo use client từ thư viện, không làm build thất bại.

Có thể chạy npm.cmd test trong backend và npm.cmd run build trong frontend. backend/test/mysql.integration.js chỉ dành cho MySQL thử nghiệm riêng cổng 13306, không chạy trên database cá nhân.

Chưa xác nhận OTP email/SMS tới người nhận trên máy Hiền và chưa kiểm thử tất cả máy Windows của nhóm. Không cam kết không có lỗi trên mọi môi trường; cần điền cấu hình theo máy và kiểm tra khi ghép các module.

### Tệp nâng cấp và nhật ký OTP

Gói chứa một thư mục PHAN_B_HIEN; sau giải nén, mở thư mục này (nơi có backend, frontend, database và README.md). Nếu đổi tên thư mục, mở thư mục tương ứng chứa các mục đó.

database/UPGRADE_SMS.sql được giữ để nâng cấp riêng và phục vụ test tích hợp; cài đầy đủ bằng INSTALL_ALL.sql thì không cần chạy riêng. Nhật ký password_reset_requested ghi một lần khi tạo yêu cầu OTP hợp lệ, lưu user_id và kênh email/sms; không ghi OTP hay token. Đây là sự kiện yêu cầu, không chứng minh tin đã giao tới người nhận.

Giới hạn bảo mật cần nêu khi báo cáo: JWT hiện lưu localStorage nên cần bảo vệ khỏi XSS; CORS mặc định cho localhost:5173–5179, khi triển khai phải sửa origin cho đúng; rate limit ở bộ nhớ một tiến trình; phản hồi tài khoản khóa dùng mã 423 có thể cho biết tài khoản tồn tại.
