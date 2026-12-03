import "dotenv/config";
import { createMailer, mailConfigured } from "../src/services/mailer.js";
if (!mailConfigured()) {
  console.error(
    "Chưa điền EMAIL_USER và EMAIL_APP_PASSWORD trong backend/.env.",
  );
  process.exitCode = 1;
} else {
  try {
    await createMailer().verify();
    console.log("Kết nối SMTP thành công. Có thể thử Quên mật khẩu trên web.");
  } catch (e) {
    console.error("SMTP chưa kết nối được:", e.code || e.name);
    process.exitCode = 1;
  }
}
