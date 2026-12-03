import jwt from "jsonwebtoken";
import { pool } from "../config/db.js";
export async function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer "))
    return res.status(401).json({ message: "Vui lòng đăng nhập." });
  try {
    const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    if (!payload.jti)
      return res
        .status(401)
        .json({
          message:
            "Phiên đăng nhập cũ không còn hợp lệ. Vui lòng đăng nhập lại.",
        });
    const [rows] = await pool.query(
      `SELECT s.id FROM user_sessions s JOIN users u ON u.id=s.user_id
      WHERE s.user_id=? AND s.token_jti=? AND s.revoked_at IS NULL AND s.expires_at>NOW() AND u.status='active' LIMIT 1`,
      [payload.id, payload.jti],
    );
    if (!rows.length)
      return res
        .status(401)
        .json({
          message:
            "Phiên đăng nhập không hợp lệ, đã đăng xuất hoặc đã hết hạn.",
        });
    req.user = payload;
    pool
      .query(
        "UPDATE user_sessions SET last_seen_at=NOW() WHERE user_id=? AND token_jti=?",
        [payload.id, payload.jti],
      )
      .catch(() => {});
    next();
  } catch (e) {
    if (
      !["JsonWebTokenError", "TokenExpiredError", "NotBeforeError"].includes(
        e.name,
      )
    )
      return next(e);
    return res
      .status(401)
      .json({ message: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn." });
  }
}
