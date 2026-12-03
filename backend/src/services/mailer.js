import nodemailer from "nodemailer";

export function mailConfigured() {
  return Boolean(process.env.EMAIL_USER && process.env.EMAIL_APP_PASSWORD);
}
export function createMailer(config = process.env) {
  const port = Number(config.SMTP_PORT || 465);
  return nodemailer.createTransport({
    host: config.SMTP_HOST || "smtp.gmail.com",
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: {
      user: config.EMAIL_USER,
      pass: config.EMAIL_APP_PASSWORD?.replace(/\s/g, ""),
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}
export async function sendResetMail(to, otp) {
  const result = await createMailer().sendMail({
    from: process.env.EMAIL_USER,
    to,
    subject: "Sổ Thu Chi — Mã OTP đặt lại mật khẩu",
    text: `Mã OTP của bạn là ${otp}. Mã có hiệu lực 10 phút và chỉ dùng một lần. Không chia sẻ mã này. Nếu bạn không yêu cầu, hãy bỏ qua email.`,
  });
  if (!result.accepted?.length) throw new Error("SMTP_DELIVERY_REJECTED");
}
