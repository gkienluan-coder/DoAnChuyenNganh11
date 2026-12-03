import { pool } from "../config/db.js";
import { fromCents, fromDb, toCents } from "../services/money.js";
import {
  CURRENCIES,
  cleanText,
  goalProgress,
  isId,
  isValidDate,
  todayString,
} from "../services/budgetLogic.js";

// Tiến độ = tổng deposit - tổng withdraw trong saving_goal_entries.
const SELECT_GOAL = `
  SELECT g.id, g.name, g.currency, g.target_amount,
    DATE_FORMAT(g.deadline,'%Y-%m-%d') AS deadline, g.created_at,
    COALESCE((SELECT SUM(CASE WHEN e.entry_type='deposit' THEN e.amount ELSE -e.amount END)
      FROM saving_goal_entries e WHERE e.goal_id=g.id),0) AS saved
  FROM saving_goals g`;

function shape(row) {
  const target = fromDb(row.target_amount);
  const p = goalProgress(fromDb(row.saved), target, row.deadline, todayString());
  return {
    id: String(row.id),
    name: row.name,
    currency: row.currency,
    targetAmount: fromCents(target),
    deadline: row.deadline,
    createdAt: row.created_at,
    ...p,
  };
}

async function findOwned(id, userId) {
  const [rows] = await pool.query(`${SELECT_GOAL} WHERE g.id=? AND g.user_id=?`, [
    id,
    userId,
  ]);
  return rows[0] || null;
}

const notFound = (res) =>
  res.status(404).json({ message: "Không tìm thấy mục tiêu tiết kiệm." });

export async function listGoals(req, res) {
  const [rows] = await pool.query(
    `${SELECT_GOAL} WHERE g.user_id=? ORDER BY g.created_at DESC, g.id DESC`,
    [req.user.id],
  );
  res.json({ goals: rows.map(shape) });
}

export async function getGoal(req, res) {
  if (!isId(req.params.id)) return notFound(res);
  const row = await findOwned(req.params.id, req.user.id);
  if (!row) return notFound(res);
  const [entries] = await pool.query(
    `SELECT id, wallet_id, amount, entry_type, note, created_at
     FROM saving_goal_entries WHERE goal_id=? ORDER BY id DESC LIMIT 100`,
    [row.id],
  );
  res.json({
    goal: shape(row),
    entries: entries.map(shapeEntry),
  });
}

function shapeEntry(e) {
  return {
    id: String(e.id),
    walletId: e.wallet_id === null ? null : String(e.wallet_id),
    amount: fromCents(fromDb(e.amount)),
    entryType: e.entry_type,
    note: e.note || "",
    createdAt: e.created_at,
  };
}

export async function createGoal(req, res) {
  const { name, targetAmount, deadline, currency = "VND" } = req.body || {};
  const n = cleanText(name, 120);
  const target = toCents(targetAmount);
  if (!n)
    return res.status(400).json({ message: "Tên mục tiêu phải có 1–120 ký tự." });
  if (target === null || target <= 0n)
    return res
      .status(400)
      .json({ message: "Số tiền mục tiêu phải lớn hơn 0, tối đa 2 chữ số thập phân." });
  if (!CURRENCIES.includes(currency))
    return res.status(400).json({ message: "Tiền tệ chỉ hỗ trợ VND hoặc USD." });
  if (deadline != null && deadline !== "" && !isValidDate(deadline))
    return res.status(400).json({ message: "Hạn dự kiến phải có dạng YYYY-MM-DD." });
  const [r] = await pool.query(
    "INSERT INTO saving_goals(user_id,name,target_amount,deadline,currency) VALUES(?,?,?,?,?)",
    [req.user.id, n, fromCents(target), deadline || null, currency],
  );
  const row = await findOwned(r.insertId, req.user.id);
  res.status(201).json({ goal: shape(row) });
}

// Sửa tên, số tiền mục tiêu, hạn. Tiền tệ không đổi được vì đã gắn với các khoản đã nộp.
export async function updateGoal(req, res) {
  if (!isId(req.params.id)) return notFound(res);
  const body = req.body || {};
  const sets = [];
  const params = [];
  if (body.name !== undefined) {
    const n = cleanText(body.name, 120);
    if (!n)
      return res.status(400).json({ message: "Tên mục tiêu phải có 1–120 ký tự." });
    sets.push("name=?");
    params.push(n);
  }
  if (body.targetAmount !== undefined) {
    const t = toCents(body.targetAmount);
    if (t === null || t <= 0n)
      return res.status(400).json({
        message: "Số tiền mục tiêu phải lớn hơn 0, tối đa 2 chữ số thập phân.",
      });
    sets.push("target_amount=?");
    params.push(fromCents(t));
  }
  if (body.deadline !== undefined) {
    if (body.deadline !== null && body.deadline !== "" && !isValidDate(body.deadline))
      return res.status(400).json({ message: "Hạn dự kiến phải có dạng YYYY-MM-DD." });
    sets.push("deadline=?");
    params.push(body.deadline || null);
  }
  if (!sets.length)
    return res.status(400).json({ message: "Không có thông tin nào để cập nhật." });
  const [r] = await pool.query(
    `UPDATE saving_goals SET ${sets.join(",")} WHERE id=? AND user_id=?`,
    [...params, req.params.id, req.user.id],
  );
  if (!r.affectedRows) return notFound(res);
  const row = await findOwned(req.params.id, req.user.id);
  res.json({ goal: shape(row) });
}

export async function deleteGoal(req, res) {
  if (!isId(req.params.id)) return notFound(res);
  const [r] = await pool.query("DELETE FROM saving_goals WHERE id=? AND user_id=?", [
    req.params.id,
    req.user.id,
  ]);
  if (!r.affectedRows) return notFound(res);
  res.json({ message: "Đã xóa mục tiêu tiết kiệm." });
}

export async function listEntries(req, res) {
  if (!isId(req.params.id)) return notFound(res);
  const row = await findOwned(req.params.id, req.user.id);
  if (!row) return notFound(res);
  const [entries] = await pool.query(
    `SELECT id, wallet_id, amount, entry_type, note, created_at
     FROM saving_goal_entries WHERE goal_id=? ORDER BY id DESC LIMIT 200`,
    [row.id],
  );
  res.json({ entries: entries.map(shapeEntry) });
}

// Nộp thêm (deposit) hoặc rút bớt (withdraw) khỏi mục tiêu. Đây là số theo dõi do người dùng tự nhập:
// walletId chỉ ghi lại nguồn tham khảo, KHÔNG tự trừ/cộng số dư ví và KHÔNG tự tạo giao dịch chi.
export async function addEntry(req, res) {
  if (!isId(req.params.id)) return notFound(res);
  const { entryType, amount, walletId, note } = req.body || {};
  const cents = toCents(amount);
  if (!["deposit", "withdraw"].includes(entryType))
    return res
      .status(400)
      .json({ message: "Loại phải là deposit (nộp thêm) hoặc withdraw (rút bớt)." });
  if (cents === null || cents <= 0n)
    return res
      .status(400)
      .json({ message: "Số tiền phải lớn hơn 0, tối đa 2 chữ số thập phân." });
  if (note != null && (typeof note !== "string" || note.length > 255))
    return res.status(400).json({ message: "Ghi chú tối đa 255 ký tự." });
  const wid = walletId == null || walletId === "" ? null : String(walletId);
  if (wid !== null && !isId(wid))
    return res.status(400).json({ message: "Ví không hợp lệ." });

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Khóa dòng mục tiêu để hai yêu cầu rút cùng lúc không làm tiến độ âm.
    const [g] = await conn.query(
      "SELECT id,currency FROM saving_goals WHERE id=? AND user_id=? FOR UPDATE",
      [req.params.id, req.user.id],
    );
    if (!g[0]) {
      await conn.rollback();
      return notFound(res);
    }
    if (wid !== null) {
      const [w] = await conn.query(
        "SELECT id,currency FROM wallets WHERE id=? AND user_id=?",
        [wid, req.user.id],
      );
      if (!w[0]) {
        await conn.rollback();
        return res.status(400).json({ message: "Ví không tồn tại hoặc không thuộc bạn." });
      }
      if (w[0].currency !== g[0].currency) {
        await conn.rollback();
        return res
          .status(400)
          .json({ message: "Ví và mục tiêu phải cùng loại tiền." });
      }
    }
    if (entryType === "withdraw") {
      const [s] = await conn.query(
        `SELECT COALESCE(SUM(CASE WHEN entry_type='deposit' THEN amount ELSE -amount END),0) AS saved
         FROM saving_goal_entries WHERE goal_id=?`,
        [g[0].id],
      );
      if (cents > fromDb(s[0].saved)) {
        await conn.rollback();
        return res
          .status(400)
          .json({ message: "Số tiền rút vượt quá số đã tiết kiệm của mục tiêu." });
      }
    }
    const [r] = await conn.query(
      "INSERT INTO saving_goal_entries(goal_id,wallet_id,amount,entry_type,note) VALUES(?,?,?,?,?)",
      [g[0].id, wid, fromCents(cents), entryType, note?.trim() || null],
    );
    await conn.commit();
    const goal = await findOwned(g[0].id, req.user.id);
    return res.status(201).json({ entryId: String(r.insertId), goal: shape(goal) });
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally {
    conn.release();
  }
}
