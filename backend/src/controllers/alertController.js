import { pool } from "../config/db.js";
import { isId } from "../services/budgetLogic.js";

const shape = (a) => ({
  id: String(a.id),
  budgetId: a.budget_id === null ? null : String(a.budget_id),
  goalId: a.goal_id === null ? null : String(a.goal_id),
  type: a.type,
  message: a.message,
  isRead: Boolean(a.is_read),
  createdAt: a.created_at,
});

export async function listAlerts(req, res) {
  const unreadOnly = req.query.unread === "1" || req.query.unread === "true";
  const [rows] = await pool.query(
    `SELECT id,budget_id,goal_id,type,message,is_read,created_at FROM alerts
     WHERE user_id=?${unreadOnly ? " AND is_read=FALSE" : ""}
     ORDER BY created_at DESC, id DESC LIMIT 100`,
    [req.user.id],
  );
  const [c] = await pool.query(
    "SELECT COUNT(*) AS n FROM alerts WHERE user_id=? AND is_read=FALSE",
    [req.user.id],
  );
  res.json({ unreadCount: Number(c[0].n), alerts: rows.map(shape) });
}

export async function markRead(req, res) {
  if (!isId(req.params.id))
    return res.status(404).json({ message: "Không tìm thấy cảnh báo." });
  const [r] = await pool.query(
    "UPDATE alerts SET is_read=TRUE WHERE id=? AND user_id=?",
    [req.params.id, req.user.id],
  );
  if (!r.affectedRows)
    return res.status(404).json({ message: "Không tìm thấy cảnh báo." });
  res.json({ message: "Đã đánh dấu đã đọc." });
}

export async function markAllRead(req, res) {
  await pool.query("UPDATE alerts SET is_read=TRUE WHERE user_id=? AND is_read=FALSE", [
    req.user.id,
  ]);
  res.json({ message: "Đã đánh dấu tất cả đã đọc." });
}
