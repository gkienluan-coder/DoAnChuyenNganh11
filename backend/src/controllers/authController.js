import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { pool } from "../config/db.js";

const emailRx = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const strongPasswordRx =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s])\S{8,72}$/;
const normalizeEmail = (v) => (v || "").trim().toLowerCase();
function normalizePhone(value) {
  if (typeof value !== "string") return null;
  let p = (value || "").replace(/[\s().-]/g, "");
  if (p.startsWith("00")) p = "+" + p.slice(2);
  if (p.startsWith("0")) p = "+84" + p.slice(1);
  if (/^84\d+$/.test(p)) p = "+" + p;
  return /^\+[1-9]\d{7,14}$/.test(p) ? p : null;
}
const publicUser = (u) => ({
  id: u.id,
  fullName: u.full_name,
  email: u.email || "",
  phone: u.phone || "",
  currency: u.currency || "VND",
  language: u.language || "vi",
  onboardingCompleted: Boolean(u.onboarding_completed),
  onboardingSkipped: Boolean(u.onboarding_skipped),
});
const badPassword = (res) =>
  res
    .status(400)
    .json({
      message:
        "Mật khẩu phải có 8–72 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt; không chứa khoảng trắng.",
    });
const requestMeta = (req) => ({
  ip: (req.ip || req.socket.remoteAddress || "").toString().slice(0, 45),
  ua: (req.headers["user-agent"] || "").slice(0, 500),
});
async function audit(
  req,
  { userId = null, identifier = null, eventType, detail = null },
) {
  const { ip, ua } = requestMeta(req);
  await pool.query(
    "INSERT INTO auth_audit_logs(user_id,identifier,event_type,ip_address,user_agent,detail) VALUES(?,?,?,?,?,?)",
    [userId, identifier, eventType, ip, ua, detail],
  );
}
async function issueSession(user, req) {
  const jti = crypto.randomUUID();
  const expiresIn = process.env.JWT_EXPIRES_IN || "7d";
  const token = jwt.sign({ id: user.id, jti }, process.env.JWT_SECRET, {
    expiresIn,
  });
  const decoded = jwt.decode(token);
  const { ip, ua } = requestMeta(req);
  await pool.query(
    "INSERT INTO user_sessions(user_id,token_jti,expires_at,ip_address,user_agent,last_seen_at) VALUES(?,?,FROM_UNIXTIME(?),?,?,NOW())",
    [user.id, jti, decoded.exp, ip, ua],
  );
  return token;
}

export async function register(req, res) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body))
    return res.status(400).json({ message: "Dữ liệu đăng ký không hợp lệ." });
  const { fullName, email, phone, password, registerBy = "email" } = req.body;
  if (!["email", "phone"].includes(registerBy))
    return res.status(400).json({ message: "Chọn Email hoặc SĐT." });
  if (typeof fullName !== "string" || !fullName.trim())
    return res.status(400).json({ message: "Vui lòng nhập họ và tên." });
  if (
    typeof password !== "string" ||
    !strongPasswordRx.test(password) ||
    Buffer.byteLength(password, "utf8") > 72
  )
    return badPassword(res);
  let normalizedEmail = null,
    normalizedPhone = null,
    displayPhone = null;
  if (registerBy === "phone") {
    normalizedPhone = normalizePhone(phone);
    if (!normalizedPhone)
      return res.status(400).json({ message: "Số điện thoại không hợp lệ." });
    displayPhone = phone.trim();
  } else {
    normalizedEmail = typeof email === "string" ? normalizeEmail(email) : "";
    if (!emailRx.test(normalizedEmail))
      return res.status(400).json({ message: "Email không hợp lệ." });
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [exists] = await conn.query(
      "SELECT id FROM users WHERE (email IS NOT NULL AND email=?) OR (phone_normalized IS NOT NULL AND phone_normalized=?) LIMIT 1",
      [normalizedEmail, normalizedPhone],
    );
    if (exists.length) {
      await conn.rollback();
      return res
        .status(409)
        .json({
          message:
            registerBy === "phone"
              ? "Số điện thoại này đã được sử dụng."
              : "Email này đã được sử dụng.",
        });
    }
    const hash = await bcrypt.hash(password, 12);
    const [result] = await conn.query(
      "INSERT INTO users(full_name,email,phone,phone_normalized,password_hash,currency,language,password_changed_at) VALUES(?,?,?,?,?,?,?,NOW())",
      [
        fullName.trim(),
        normalizedEmail,
        displayPhone,
        normalizedPhone,
        hash,
        "VND",
        "vi",
      ],
    );
    const [rows] = await conn.query("SELECT * FROM users WHERE id=?", [
      result.insertId,
    ]);
    await conn.commit();
    const user = rows[0];
    const token = await issueSession(user, req);
    await audit(req, {
      userId: user.id,
      identifier: normalizedEmail || normalizedPhone,
      eventType: "register",
    });
    res
      .status(201)
      .json({
        message: "Đăng ký thành công.",
        token,
        user: publicUser(user),
        next: "onboarding",
      });
  } catch (e) {
    await conn.rollback();
    if (e.code === "ER_DUP_ENTRY")
      return res
        .status(409)
        .json({ message: "Email hoặc số điện thoại đã được sử dụng." });
    throw e;
  } finally {
    conn.release();
  }
}

export async function login(req, res) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body))
    return res.status(400).json({ message: "Dữ liệu đăng nhập không hợp lệ." });
  const { identifier, password } = req.body;
  const raw = typeof identifier === "string" ? identifier.trim() : "";
  if (!raw || typeof password !== "string" || !password)
    return res
      .status(400)
      .json({ message: "Vui lòng nhập email/số điện thoại và mật khẩu." });
  let rows;
  let normalizedIdentifier = raw.toLowerCase();
  if (emailRx.test(normalizedIdentifier))
    [rows] = await pool.query("SELECT * FROM users WHERE email=? LIMIT 1", [
      normalizedIdentifier,
    ]);
  else {
    const p = normalizePhone(raw);
    normalizedIdentifier = p || raw;
    [rows] = p
      ? await pool.query(
          "SELECT * FROM users WHERE phone_normalized=? LIMIT 1",
          [p],
        )
      : [[]];
  }
  const user = rows[0];
  if (!user) {
    await audit(req, {
      identifier: normalizedIdentifier,
      eventType: "login_failed",
      detail: "identifier_not_found",
    });
    return res
      .status(401)
      .json({ message: "Email/số điện thoại hoặc mật khẩu không đúng." });
  }

  if (user.status === "disabled")
    return res.status(403).json({ message: "Tài khoản đã bị vô hiệu hóa." });
  if (
    user.status === "locked" &&
    user.locked_until &&
    new Date(user.locked_until) > new Date()
  ) {
    return res
      .status(423)
      .json({
        message:
          "Tài khoản đang bị khóa tạm thời do đăng nhập sai nhiều lần. Vui lòng thử lại sau.",
      });
  }
  if (user.status === "locked")
    await pool.query(
      "UPDATE users SET status='active', locked_until=NULL WHERE id=?",
      [user.id],
    );

  if (!(await bcrypt.compare(password, user.password_hash))) {
    await pool.query("CALL sp_record_login_failure(?)", [user.id]);
    await audit(req, {
      userId: user.id,
      identifier: normalizedIdentifier,
      eventType: "login_failed",
      detail: "wrong_password",
    });
    const [after] = await pool.query("SELECT status FROM users WHERE id=?", [
      user.id,
    ]);
    if (after[0]?.status === "locked")
      await audit(req, {
        userId: user.id,
        identifier: normalizedIdentifier,
        eventType: "account_locked",
        detail: "5_failed_attempts",
      });
    return res
      .status(401)
      .json({
        message:
          after[0]?.status === "locked"
            ? "Đăng nhập sai quá 5 lần. Tài khoản bị khóa 15 phút."
            : "Email/số điện thoại hoặc mật khẩu không đúng.",
      });
  }

  await pool.query("CALL sp_record_login_success(?)", [user.id]);
  const token = await issueSession(user, req);
  await audit(req, {
    userId: user.id,
    identifier: normalizedIdentifier,
    eventType: "login_success",
  });
  res.json({
    message: "Đăng nhập thành công.",
    token,
    user: publicUser(user),
    next:
      user.onboarding_completed || user.onboarding_skipped
        ? "dashboard"
        : "onboarding",
  });
}

export async function logout(req, res) {
  await pool.query(
    "UPDATE user_sessions SET revoked_at=NOW() WHERE token_jti=? AND user_id=? AND revoked_at IS NULL",
    [req.user.jti, req.user.id],
  );
  await audit(req, { userId: req.user.id, eventType: "logout" });
  res.json({ message: "Đăng xuất thành công." });
}
