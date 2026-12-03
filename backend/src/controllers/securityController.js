import { createPasswordReset, ResetError } from "../services/passwordReset.js";
import { sendResetMail, mailConfigured } from "../services/mailer.js";
import { sendResetSms, smsConfigured } from "../services/sms.js";
import { pool } from "../config/db.js";
import { notifySessionRevoked } from "../realtimeSessions.js";

const meta = (req) => ({
  ip: (req.ip || req.socket.remoteAddress || "").toString().slice(0, 45),
  ua: (req.headers["user-agent"] || "").slice(0, 500),
});
async function audit(
  req,
  eventType,
  detail = null,
  userId = req.user?.id || null,
  identifier = null,
) {
  const m = meta(req);
  await pool.query(
    "INSERT INTO auth_audit_logs(user_id,identifier,event_type,ip_address,user_agent,detail) VALUES(?,?,?,?,?,?)",
    [userId, identifier, eventType, m.ip, m.ua, detail],
  );
}

const resetService = () =>
  createPasswordReset({
    pool,
    sendMail: sendResetMail,
    sendSms: sendResetSms,
    notify: notifySessionRevoked,
    secret: process.env.JWT_SECRET,
  });

export async function listSessions(req, res) {
  const [rows] = await pool.query(
    `SELECT id,token_jti,ip_address,user_agent,created_at,last_seen_at,expires_at
    FROM user_sessions WHERE user_id=? AND revoked_at IS NULL AND expires_at>NOW() ORDER BY created_at DESC`,
    [req.user.id],
  );
  res.json({
    sessions: rows.map((x) => ({
      ...x,
      current: x.token_jti === req.user.jti,
    })),
  });
}
export async function revokeSession(req, res) {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: "Phiên không hợp lệ." });
  const [targetRows] = await pool.query(
    "SELECT token_jti FROM user_sessions WHERE id=? AND user_id=? AND revoked_at IS NULL LIMIT 1",
    [id, req.user.id],
  );
  if (!targetRows.length)
    return res
      .status(404)
      .json({ message: "Không tìm thấy phiên đang hoạt động." });
  if (targetRows[0].token_jti === req.user.jti)
    return res.status(400).json({
      message:
        "Không thể thu hồi thiết bị hiện tại tại đây. Hãy dùng Đăng xuất.",
    });
  const [r] = await pool.query(
    "UPDATE user_sessions SET revoked_at=NOW() WHERE id=? AND user_id=? AND revoked_at IS NULL",
    [id, req.user.id],
  );
  if (!r.affectedRows)
    return res
      .status(404)
      .json({ message: "Không tìm thấy phiên đang hoạt động." });
  notifySessionRevoked(targetRows[0].token_jti, "manual_revoke");
  await audit(req, "session_revoked", `session_id=${id}`);
  res.json({ message: "Đã thu hồi phiên đăng nhập." });
}
export async function revokeOthers(req, res) {
  // Đếm trước để không ghi audit log giả khi tài khoản chỉ có phiên hiện tại.
  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM user_sessions
    WHERE user_id=? AND token_jti<>? AND revoked_at IS NULL AND expires_at>NOW()`,
    [req.user.id, req.user.jti],
  );
  const revokedCount = Number(countRows[0]?.total || 0);
  if (revokedCount === 0) {
    return res.json({
      message: "Không có thiết bị khác đang đăng nhập.",
      revokedCount: 0,
    });
  }

  // Lấy JTI trước khi revoke để gửi tín hiệu đăng xuất real-time đúng từng phiên.
  const [targets] = await pool.query(
    `SELECT token_jti FROM user_sessions
    WHERE user_id=? AND token_jti<>? AND revoked_at IS NULL AND expires_at>NOW()`,
    [req.user.id, req.user.jti],
  );
  // Stored procedure giữ nguyên token/JTI hiện tại và chỉ thu hồi các phiên khác.
  await pool.query("CALL sp_revoke_other_user_sessions(?,?)", [
    req.user.id,
    req.user.jti,
  ]);
  for (const target of targets)
    notifySessionRevoked(target.token_jti, "revoke_others");
  await audit(req, "session_revoked", `other_sessions=${revokedCount}`);
  res.json({
    message: `Đã đăng xuất ${revokedCount} thiết bị/phiên khác.`,
    revokedCount,
  });
}
export async function auditLogs(req, res) {
  const [rows] = await pool.query(
    `SELECT id,event_type,ip_address,user_agent,detail,created_at FROM auth_audit_logs
    WHERE user_id=? ORDER BY created_at DESC LIMIT 50`,
    [req.user.id],
  );
  res.json({ logs: rows });
}
export async function forgotPassword(req, res) {
  const channel = req.body.channel ?? "email";
  if (!["email", "sms"].includes(channel))
    return res
      .status(400)
      .json({ message: "Chọn nhận OTP qua email hoặc SMS." });
  if (channel === "sms" && !smsConfigured())
    return res
      .status(503)
      .json({
        message: "Hệ thống chưa cấu hình gửi OTP SMS. Xem README.md.",
      });
  if (channel === "email" && !mailConfigured())
    return res.status(503).json({
      message:
        "Hệ thống chưa cấu hình email gửi OTP. Xem hướng dẫn cấu hình SMTP trong README.",
    });
  try {
    res.json(await resetService().request(req.body.identifier, channel));
  } catch (e) {
    if (e instanceof ResetError)
      return res.status(e.status).json({ message: e.message });
    throw e;
  }
}
export async function resetPassword(req, res) {
  try {
    res.json(await resetService().complete(req.body));
  } catch (e) {
    if (e instanceof ResetError)
      return res.status(e.status).json({ message: e.message });
    throw e;
  }
}
