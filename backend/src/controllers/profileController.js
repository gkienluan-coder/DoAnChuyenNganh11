import { notifySessionRevoked } from "../realtimeSessions.js";
import bcrypt from "bcryptjs";
import { pool } from "../config/db.js";
const meta = (req) => ({
  ip: (req.ip || req.socket.remoteAddress || "").toString().slice(0, 45),
  ua: (req.headers["user-agent"] || "").slice(0, 500),
});
async function audit(req, eventType, detail = null) {
  const m = meta(req);
  await pool.query(
    "INSERT INTO auth_audit_logs(user_id,event_type,ip_address,user_agent,detail) VALUES(?,?,?,?,?)",
    [req.user.id, eventType, m.ip, m.ua, detail],
  );
}
const emailRx = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const strong = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s])\S{8,72}$/;
function normPhone(v) {
  let p = (v || "").replace(/[\s().-]/g, "");
  if (p.startsWith("00")) p = "+" + p.slice(2);
  if (p.startsWith("0")) p = "+84" + p.slice(1);
  if (/^84\d+$/.test(p)) p = "+" + p;
  return /^\+[1-9]\d{7,14}$/.test(p) ? p : null;
}
const shape = (u) => ({
  id: u.id,
  fullName: u.full_name,
  email: u.email || "",
  phone: u.phone || "",
  avatarUrl: u.avatar_url || "",
  currency: u.currency,
  language: u.language,
  onboardingCompleted: Boolean(u.onboarding_completed),
  onboardingSkipped: Boolean(u.onboarding_skipped),
});
export async function getProfile(req, res) {
  const [r] = await pool.query("SELECT * FROM users WHERE id=?", [req.user.id]);
  if (!r[0])
    return res.status(404).json({ message: "Không tìm thấy tài khoản." });
  res.json({ user: shape(r[0]) });
}
export async function updateProfile(req, res) {
  const { fullName, email, phone, currency, language } = req.body;
  if (
    typeof fullName !== "string" ||
    !fullName.trim() ||
    fullName.trim().length > 100
  )
    return res.status(400).json({ message: "Họ và tên phải có 1–100 ký tự." });
  if (
    (email != null && typeof email !== "string") ||
    (phone != null && typeof phone !== "string")
  )
    return res
      .status(400)
      .json({ message: "Email và số điện thoại phải là chuỗi." });
  const em = (email || "").trim().toLowerCase() || null;
  const pn = (phone || "").trim() ? normPhone(phone) : null;
  if (em && (em.length > 190 || !emailRx.test(em)))
    return res.status(400).json({ message: "Email không hợp lệ." });
  if ((phone || "").trim() && !pn)
    return res.status(400).json({ message: "Số điện thoại không hợp lệ." });
  if (!em && !pn)
    return res
      .status(400)
      .json({ message: "Tài khoản phải có ít nhất email hoặc số điện thoại." });
  if (!["VND", "USD"].includes(currency))
    return res
      .status(400)
      .json({
        message: "Tiền tệ chỉ hỗ trợ VND hoặc USD ở phiên bản hiện tại.",
      });
  if (!["vi", "en"].includes(language))
    return res.status(400).json({ message: "Ngôn ngữ không hợp lệ." });
  try {
    await pool.query(
      "UPDATE users SET full_name=?,email=?,phone=?,phone_normalized=?,currency=?,language=? WHERE id=?",
      [
        fullName.trim(),
        em,
        (phone || "").trim() || null,
        pn,
        currency,
        language,
        req.user.id,
      ],
    );
    await audit(req, "profile_updated");
    return getProfile(req, res);
  } catch (e) {
    if (e.code === "ER_DUP_ENTRY")
      return res
        .status(409)
        .json({
          message: "Email hoặc số điện thoại đã được tài khoản khác sử dụng.",
        });
    throw e;
  }
}
export async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body;
  if (
    !strong.test(newPassword || "") ||
    Buffer.byteLength(newPassword || "", "utf8") > 72
  )
    return res
      .status(400)
      .json({
        message:
          "Mật khẩu mới phải có 8–72 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt; không chứa khoảng trắng.",
      });
  const [r] = await pool.query("SELECT password_hash FROM users WHERE id=?", [
    req.user.id,
  ]);
  if (
    !r[0] ||
    !(await bcrypt.compare(currentPassword || "", r[0].password_hash))
  )
    return res.status(400).json({ message: "Mật khẩu hiện tại không đúng." });
  const nextHash = await bcrypt.hash(newPassword, 12);
  const conn = await pool.getConnection();
  let targets = [];
  try {
    await conn.beginTransaction();
    const [locked] = await conn.query(
      "SELECT password_hash FROM users WHERE id=? FOR UPDATE",
      [req.user.id],
    );
    if (
      !locked[0] ||
      !(await bcrypt.compare(currentPassword || "", locked[0].password_hash))
    ) {
      await conn.rollback();
      return res.status(400).json({ message: "Mật khẩu hiện tại không đúng." });
    }
    await conn.query(
      "UPDATE users SET password_hash=?,password_changed_at=NOW() WHERE id=?",
      [nextHash, req.user.id],
    );
    [targets] = await conn.query(
      "SELECT token_jti FROM user_sessions WHERE user_id=? AND revoked_at IS NULL",
      [req.user.id],
    );
    await conn.query(
      "UPDATE user_sessions SET revoked_at=NOW() WHERE user_id=? AND revoked_at IS NULL",
      [req.user.id],
    );
    await conn.query(
      "UPDATE password_reset_otps SET used_at=NOW() WHERE user_id=? AND used_at IS NULL",
      [req.user.id],
    );
    await conn.query(
      "UPDATE password_reset_tokens SET used_at=NOW() WHERE user_id=? AND used_at IS NULL",
      [req.user.id],
    );
    await conn.query(
      "INSERT INTO auth_audit_logs(user_id,event_type) VALUES(?,'password_changed')",
      [req.user.id],
    );
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  for (const t of targets)
    notifySessionRevoked(t.token_jti, "password_changed");
  res.json({
    message: "Đổi mật khẩu thành công. Vui lòng đăng nhập lại.",
    requireRelogin: true,
  });
}
export async function setOnboarding(req, res) {
  const { completed = false, skipped = false } = req.body;
  await pool.query(
    "UPDATE users SET onboarding_completed=?,onboarding_skipped=? WHERE id=?",
    [Boolean(completed), Boolean(skipped), req.user.id],
  );
  return getProfile(req, res);
}
