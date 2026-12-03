import { pool } from "../config/db.js";
import { fromCents, fromDb, toCents } from "../services/money.js";
import {
  CURRENCIES,
  budgetStatus,
  currentMonth,
  isId,
  parseMonth,
  parseWarningPercent,
} from "../services/budgetLogic.js";

// Chi trong [đầu tháng, đầu tháng kế tiếp), cùng user, danh mục, loại tiền, chỉ tính khoản chi.
const SELECT_BUDGET = `
  SELECT b.id, b.category_id, c.name AS category_name,
    DATE_FORMAT(b.month,'%Y-%m-%d') AS month,
    b.limit_amount, b.currency, b.warning_percent,
    COALESCE((SELECT SUM(t.amount) FROM transactions t
      WHERE t.user_id=b.user_id AND t.category_id=b.category_id
        AND t.type='expense' AND t.currency=b.currency
        AND t.transaction_date>=b.month
        AND t.transaction_date<DATE_ADD(b.month,INTERVAL 1 MONTH)),0) AS spent
  FROM budgets b JOIN categories c ON c.id=b.category_id`;

function shape(row) {
  const limit = fromDb(row.limit_amount);
  const spent = fromDb(row.spent);
  const s = budgetStatus(spent, limit, row.warning_percent);
  return {
    id: String(row.id),
    categoryId: String(row.category_id),
    categoryName: row.category_name,
    month: row.month,
    currency: row.currency,
    limitAmount: fromCents(limit),
    warningPercent: row.warning_percent,
    spent: fromCents(spent),
    remaining: s.remaining,
    usedPercent: s.usedPercent,
    status: s.status,
  };
}

async function findOwned(id, userId) {
  const [rows] = await pool.query(`${SELECT_BUDGET} WHERE b.id=? AND b.user_id=?`, [
    id,
    userId,
  ]);
  return rows[0] || null;
}

// Tạo cảnh báo nếu ngân sách gần/vượt mức. Mỗi ngân sách + loại cảnh báo chỉ tạo một lần.
async function syncAlerts(userId, budgets) {
  for (const b of budgets) {
    if (b.status === "ok") continue;
    const type = b.status === "near" ? "budget_near" : "budget_exceeded";
    const message =
      b.status === "near"
        ? `Ngân sách "${b.categoryName}" tháng ${b.month.slice(0, 7)} đã dùng ${b.usedPercent}%.`
        : `Ngân sách "${b.categoryName}" tháng ${b.month.slice(0, 7)} đã vượt hạn mức.`;
    await pool.query(
      `INSERT INTO alerts(user_id,budget_id,type,message)
       SELECT ?,?,?,? FROM DUAL
       WHERE NOT EXISTS (SELECT 1 FROM alerts WHERE user_id=? AND budget_id=? AND type=?)`,
      [userId, b.id, type, message, userId, b.id, type],
    );
  }
}

export async function listBudgets(req, res) {
  const month = parseMonth(req.query.month ?? currentMonth());
  if (!month)
    return res.status(400).json({ message: "Tháng phải có dạng YYYY-MM." });
  const params = [req.user.id, month.first];
  let currencyFilter = "";
  if (req.query.currency !== undefined) {
    if (!CURRENCIES.includes(req.query.currency))
      return res.status(400).json({ message: "Tiền tệ chỉ hỗ trợ VND hoặc USD." });
    currencyFilter = " AND b.currency=?";
    params.push(req.query.currency);
  }
  const [rows] = await pool.query(
    `${SELECT_BUDGET} WHERE b.user_id=? AND b.month=?${currencyFilter} ORDER BY c.name, b.id`,
    params,
  );
  const budgets = rows.map(shape);
  await syncAlerts(req.user.id, budgets);
  res.json({ month: month.first, budgets });
}

export async function getBudget(req, res) {
  if (!isId(req.params.id))
    return res.status(404).json({ message: "Không tìm thấy ngân sách." });
  const row = await findOwned(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ message: "Không tìm thấy ngân sách." });
  res.json({ budget: shape(row) });
}

export async function createBudget(req, res) {
  const { categoryId, month, limitAmount, currency = "VND", warningPercent } =
    req.body || {};
  const catId = String(categoryId ?? "");
  const m = parseMonth(month);
  const limit = toCents(limitAmount);
  const warn = parseWarningPercent(warningPercent);
  if (!isId(catId))
    return res.status(400).json({ message: "Danh mục không hợp lệ." });
  if (!m) return res.status(400).json({ message: "Tháng phải có dạng YYYY-MM." });
  if (limit === null || limit <= 0n)
    return res
      .status(400)
      .json({ message: "Hạn mức phải lớn hơn 0, tối đa 2 chữ số thập phân." });
  if (!CURRENCIES.includes(currency))
    return res.status(400).json({ message: "Tiền tệ chỉ hỗ trợ VND hoặc USD." });
  if (warn === null)
    return res
      .status(400)
      .json({ message: "Ngưỡng cảnh báo phải là số nguyên từ 1 đến 100." });

  // Danh mục phải là của user hoặc danh mục mặc định, và phải là danh mục chi.
  const [cats] = await pool.query(
    `SELECT id,type FROM categories
     WHERE id=? AND (user_id=? OR (user_id IS NULL AND is_default=TRUE))`,
    [catId, req.user.id],
  );
  if (!cats[0])
    return res.status(400).json({ message: "Danh mục không tồn tại hoặc không thuộc bạn." });
  if (cats[0].type !== "expense")
    return res.status(400).json({ message: "Ngân sách chỉ đặt cho danh mục chi." });

  try {
    const [r] = await pool.query(
      "INSERT INTO budgets(user_id,category_id,month,limit_amount,currency,warning_percent) VALUES(?,?,?,?,?,?)",
      [req.user.id, catId, m.first, fromCents(limit), currency, warn],
    );
    const row = await findOwned(r.insertId, req.user.id);
    return res.status(201).json({ budget: shape(row) });
  } catch (e) {
    if (e.code === "ER_DUP_ENTRY")
      return res.status(409).json({
        message: "Danh mục này đã có ngân sách cho tháng và loại tiền đã chọn.",
      });
    throw e;
  }
}

// Chỉ sửa hạn mức và ngưỡng cảnh báo. Đổi danh mục/tháng/tiền tệ = tạo ngân sách mới.
export async function updateBudget(req, res) {
  if (!isId(req.params.id))
    return res.status(404).json({ message: "Không tìm thấy ngân sách." });
  const body = req.body || {};
  const sets = [];
  const params = [];
  if (body.limitAmount !== undefined) {
    const limit = toCents(body.limitAmount);
    if (limit === null || limit <= 0n)
      return res
        .status(400)
        .json({ message: "Hạn mức phải lớn hơn 0, tối đa 2 chữ số thập phân." });
    sets.push("limit_amount=?");
    params.push(fromCents(limit));
  }
  if (body.warningPercent !== undefined) {
    const warn = parseWarningPercent(body.warningPercent);
    if (warn === null)
      return res
        .status(400)
        .json({ message: "Ngưỡng cảnh báo phải là số nguyên từ 1 đến 100." });
    sets.push("warning_percent=?");
    params.push(warn);
  }
  if (!sets.length)
    return res.status(400).json({ message: "Không có thông tin nào để cập nhật." });
  const [r] = await pool.query(
    `UPDATE budgets SET ${sets.join(",")} WHERE id=? AND user_id=?`,
    [...params, req.params.id, req.user.id],
  );
  if (!r.affectedRows)
    return res.status(404).json({ message: "Không tìm thấy ngân sách." });
  const row = await findOwned(req.params.id, req.user.id);
  res.json({ budget: shape(row) });
}

export async function deleteBudget(req, res) {
  if (!isId(req.params.id))
    return res.status(404).json({ message: "Không tìm thấy ngân sách." });
  const [r] = await pool.query("DELETE FROM budgets WHERE id=? AND user_id=?", [
    req.params.id,
    req.user.id,
  ]);
  if (!r.affectedRows)
    return res.status(404).json({ message: "Không tìm thấy ngân sách." });
  res.json({ message: "Đã xóa ngân sách." });
}
