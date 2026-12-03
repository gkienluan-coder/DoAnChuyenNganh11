import "dotenv/config";
import { smsConfigured } from "../src/services/sms.js";
if (!smsConfigured()) {
  console.error(
    "Chưa đủ cấu hình SMS. Điền TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN và TWILIO_SMS_FROM hoặc TWILIO_MESSAGING_SERVICE_SID trong .env.",
  );
  process.exitCode = 1;
} else {
  try {
    const sid = process.env.TWILIO_ACCOUNT_SID.trim();
    const r = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}.json`,
      {
        headers: {
          Authorization:
            "Basic " +
            Buffer.from(
              `${sid}:${process.env.TWILIO_AUTH_TOKEN.trim()}`,
            ).toString("base64"),
        },
        signal: AbortSignal.timeout(15000),
        redirect: "error",
      },
    );
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.status !== "active") throw Error("not_active");
    console.log(
      "Xác thực tài khoản Twilio thành công. Chưa gửi SMS; cần kiểm tra sender được duyệt, quyền gửi Việt Nam và số dư trong Console.",
    );
  } catch {
    console.error(
      "Không xác thực được dịch vụ SMS. Kiểm tra thông tin Twilio và kết nối mạng.",
    );
    process.exitCode = 1;
  }
}
