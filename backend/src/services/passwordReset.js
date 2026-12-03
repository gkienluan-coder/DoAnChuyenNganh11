import crypto from "node:crypto";
import bcrypt from "bcryptjs";

const strong = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s])\S{8,72}$/;
export const RESET_MESSAGE =
  "Nếu tài khoản có email khôi phục, mã OTP sẽ được gửi tới email đó. Kiểm tra hộp thư và thư rác.";
export class ResetError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function identifierKey(value) {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw))
    return { column: "email", value: raw };
  let phone = raw.replace(/[\s().-]/g, "");
  if (phone.startsWith("00")) phone = "+" + phone.slice(2);
  if (phone.startsWith("0")) phone = "+84" + phone.slice(1);
  if (/^84\d+$/.test(phone)) phone = "+" + phone;
  if (!/^\+[1-9]\d{7,14}$/.test(phone))
    throw new ResetError(400, "Email hoặc số điện thoại không hợp lệ.");
  return { column: "phone_normalized", value: phone };
}
export function createPasswordReset({
  pool,
  sendMail,
  sendSms,
  notify = () => {},
  secret,
}) {
  const otpHash = (id, otp) =>
    crypto.createHmac("sha256", secret).update(`${id}:${otp}`).digest("hex");
  return {
    async request(identifier, channel = "email") {
      if (!["email", "sms"].includes(channel))
        throw new ResetError(400, "Chọn nhận OTP qua email hoặc SMS.");
      const key = identifierKey(identifier);
      const requestId = crypto.randomUUID();
      const response = {
        message:
          channel === "sms"
            ? "Nếu tài khoản có số điện thoại nhận SMS, mã OTP sẽ được gửi tới số đã lưu trong tài khoản."
            : RESET_MESSAGE,
        requestId,
      };
      const [users] = await pool.query(
        `SELECT id,email,phone_normalized,status FROM users WHERE ${key.column}=? LIMIT 1`,
        [key.value],
      );
      const user = users[0];
      const target = channel === "sms" ? user?.phone_normalized : user?.email;
      if (!target || user.status === "disabled") return response;
      const otp = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        // Serialize requests per account, including requests through email and phone aliases.
        await conn.query("SELECT id FROM users WHERE id=? FOR UPDATE", [
          user.id,
        ]);
        const [recent] = await conn.query(
          "SELECT id,delivery_channel,delivery_status,used_at FROM password_reset_otps WHERE user_id=? AND created_at>DATE_SUB(NOW(),INTERVAL 60 SECOND) ORDER BY created_at DESC LIMIT 1",
          [user.id],
        );
        if (recent.length) {
          await conn.rollback();
          if (
            recent[0].delivery_channel !== channel ||
            recent[0].used_at ||
            recent[0].delivery_status !== "sent"
          )
            throw new ResetError(
              429,
              "Vui lòng chờ 60 giây từ yêu cầu trước rồi gửi lại OTP.",
            );
          return { ...response, requestId: recent[0].id };
        }
        if (channel === "sms") {
          const [usage] = await conn.query(
            "SELECT COUNT(*) AS total FROM password_reset_otps WHERE user_id=? AND delivery_channel='sms' AND created_at>DATE_SUB(NOW(),INTERVAL 1 DAY)",
            [user.id],
          );
          if (Number(usage[0].total) >= 5) {
            await conn.rollback();
            throw new ResetError(
              429,
              "Đã đạt giới hạn SMS trong 24 giờ. Hãy dùng email hoặc thử lại sau.",
            );
          }
        }
        await conn.query(
          "UPDATE password_reset_otps SET used_at=NOW() WHERE user_id=? AND used_at IS NULL",
          [user.id],
        );
        await conn.query(
          `INSERT INTO password_reset_otps(id,user_id,otp_hash,delivery_channel,expires_at) VALUES(?,?,?,?,DATE_ADD(NOW(),INTERVAL 10 MINUTE))`,
          [requestId, user.id, otpHash(requestId, otp), channel],
        );
        // Ghi yêu cầu tạo OTP, không ghi mã hoặc địa chỉ nhận vào nhật ký.
        await conn.query(
          "INSERT INTO auth_audit_logs(user_id,event_type,detail) VALUES(?,'password_reset_requested',?)",
          [user.id, `channel=${channel}`],
        );
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
      try {
        if (channel === "sms") await sendSms(target, otp);
        else await sendMail(target, otp);
        await pool.query(
          "UPDATE password_reset_otps SET delivery_status='sent' WHERE id=? AND used_at IS NULL",
          [requestId],
        );
      } catch {
        await pool.query(
          "UPDATE password_reset_otps SET delivery_status='failed',used_at=NOW() WHERE id=?",
          [requestId],
        );
        throw new ResetError(
          503,
          channel === "sms"
            ? "Chưa gửi được OTP SMS. Kiểm tra cấu hình, số gửi, quyền gửi Việt Nam và số dư dịch vụ SMS rồi thử lại sau."
            : "Chưa gửi được OTP. Kiểm tra cấu hình email của hệ thống rồi thử lại sau.",
        );
      }
      return response;
    },
    async complete({ requestId, otp, newPassword }) {
      if (
        typeof requestId !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(requestId) ||
        !/^\d{6}$/.test(otp || "")
      )
        throw new ResetError(
          400,
          "Nhập đúng mã OTP 6 số và gửi yêu cầu trước.",
        );
      if (
        typeof newPassword !== "string" ||
        !strong.test(newPassword) ||
        Buffer.byteLength(newPassword, "utf8") > 72
      )
        throw new ResetError(
          400,
          "Mật khẩu phải có 8–72 ký tự, tối đa 72 byte, có hoa, thường, số và ký tự đặc biệt; không chứa khoảng trắng.",
        );
      const [lookup] = await pool.query(
        "SELECT user_id FROM password_reset_otps WHERE id=?",
        [requestId],
      );
      if (!lookup.length)
        throw new ResetError(400, "OTP không hợp lệ hoặc đã hết hạn.");
      const uid = lookup[0].user_id;
      const newHash = await bcrypt.hash(newPassword, 12);
      const conn = await pool.getConnection();
      let targets = [];
      try {
        await conn.beginTransaction();
        const [users] = await conn.query(
          "SELECT status FROM users WHERE id=? FOR UPDATE",
          [uid],
        );
        const [rows] = await conn.query(
          `SELECT otp_hash,attempts FROM password_reset_otps WHERE id=? AND user_id=? AND used_at IS NULL AND expires_at>NOW() AND delivery_status='sent' FOR UPDATE`,
          [requestId, uid],
        );
        if (!rows[0] || !users[0] || users[0].status === "disabled") {
          await conn.rollback();
          throw new ResetError(400, "OTP không hợp lệ hoặc đã hết hạn.");
        }
        const entry = rows[0];
        const matches = crypto.timingSafeEqual(
          Buffer.from(entry.otp_hash, "hex"),
          Buffer.from(otpHash(requestId, otp), "hex"),
        );
        if (!matches || entry.attempts >= 5) {
          await conn.query(
            "UPDATE password_reset_otps SET attempts=attempts+1,used_at=IF(attempts>=5,NOW(),used_at) WHERE id=?",
            [requestId],
          );
          await conn.commit();
          throw new ResetError(
            400,
            entry.attempts >= 4
              ? "Nhập sai quá 5 lần. Hãy yêu cầu mã mới."
              : "OTP không đúng.",
          );
        }
        [targets] = await conn.query(
          "SELECT token_jti FROM user_sessions WHERE user_id=? AND revoked_at IS NULL",
          [uid],
        );
        await conn.query(
          "UPDATE users SET password_hash=?,password_changed_at=NOW(),failed_login_count=0,status='active',locked_until=NULL WHERE id=?",
          [newHash, uid],
        );
        await conn.query(
          "UPDATE password_reset_otps SET used_at=NOW() WHERE user_id=? AND used_at IS NULL",
          [uid],
        );
        // Invalidate all legacy reset codes too.
        await conn.query(
          "UPDATE password_reset_tokens SET used_at=NOW() WHERE user_id=? AND used_at IS NULL",
          [uid],
        );
        await conn.query(
          "UPDATE user_sessions SET revoked_at=NOW() WHERE user_id=? AND revoked_at IS NULL",
          [uid],
        );
        await conn.query(
          "INSERT INTO auth_audit_logs(user_id,event_type) VALUES(?,'password_reset_completed')",
          [uid],
        );
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
      for (const row of targets) notify(row.token_jti, "password_reset");
      return {
        message:
          "Đặt lại mật khẩu thành công. Hãy đăng nhập bằng mật khẩu mới.",
      };
    },
  };
}
