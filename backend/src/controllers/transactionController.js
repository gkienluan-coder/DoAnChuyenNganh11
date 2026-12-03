import { pool } from "../config/db.js";
import { fromCents, fromDb, toCents } from "../services/money.js";
import { cleanText, isId, isValidDate } from "../services/budgetLogic.js";
import { CATEGORY_SCOPE } from "../services/defaultCategories.js";

const CURRENCIES = ["VND", "USD"];
const TYPES = ["income", "expense"];
const MAX_PAGE_SIZE = 100;

export function parseTransactionFilters(query = {}) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(page) || page < 1 || page > 100000)
    return { error: "Trang không hợp lệ." };
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE)
    return { error: `Số dòng mỗi trang phải từ 1 đến ${MAX_PAGE_SIZE}.` };
  if (query.type !== undefined && !TYPES.includes(query.type))
    return { error: "Loại giao dịch không hợp lệ." };
  if (query.categoryId !== undefined && !isId(String(query.categoryId)))
    return { error: "Danh mục không hợp lệ." };
  if (query.from !== undefined && !isValidDate(query.from))
    return { error: "Ngày bắt đầu phải có dạng YYYY-MM-DD hợp lệ." };
  if (query.to !== undefined && !isValidDate(query.to))
    return { error: "Ngày kết thúc phải có dạng YYYY-MM-DD hợp lệ." };
  if (query.from && query.to && query.from > query.to)
    return { error: "Ngày bắt đầu không được sau ngày kết thúc." };
  const minAmount =
    query.minAmount === undefined ? null : toCents(String(query.minAmount));
  const maxAmount =
    query.maxAmount === undefined ? null : toCents(String(query.maxAmount));
  if (query.minAmount !== undefined && minAmount === null)
    return { error: "Số tiền tối thiểu không hợp lệ." };
  if (query.maxAmount !== undefined && maxAmount === null)
    return { error: "Số tiền tối đa không hợp lệ." };
  if (minAmount !== null && maxAmount !== null && minAmount > maxAmount)
    return { error: "Số tiền tối thiểu không được lớn hơn tối đa." };
  if (query.walletId !== undefined && !isId(String(query.walletId)))
    return { error: "Ví không hợp lệ." };
  if (
    query.search !== undefined &&
    (typeof query.search !== "string" || query.search.length > 100)
  )
    return { error: "Từ khóa tìm kiếm tối đa 100 ký tự." };
  return { page, limit, minAmount, maxAmount };
}

function shape(row) {
  return {
    id: String(row.id),
    type: row.type,
    amount: fromCents(fromDb(row.amount)),
    currency: row.currency,
    note: row.note || "",
    date: row.transaction_date,
    categoryId: row.category_id === null ? null : String(row.category_id),
    categoryName: row.category_name || "Chưa phân loại",
    walletId: String(row.wallet_id),
    walletName: row.wallet_name,
  };
}

const SELECT_TRANSACTIONS = `
  SELECT t.id,t.type,t.amount,t.currency,t.note,
    DATE_FORMAT(t.transaction_date,'%Y-%m-%d') AS transaction_date,
    t.category_id,c.name AS category_name,t.wallet_id,w.name AS wallet_name
  FROM transactions t
  JOIN wallets w ON w.id=t.wallet_id AND w.user_id=t.user_id
  LEFT JOIN categories c ON c.id=t.category_id
`;

export async function listTransactionOptions(req, res) {
  const [wallets] = await pool.query(
    "SELECT id,name,type,currency FROM wallets WHERE user_id=? ORDER BY name,id",
    [req.user.id],
  );
  const [categories] = await pool.query(
    `SELECT c.id,c.name,c.type,c.icon FROM categories c
     WHERE ${CATEGORY_SCOPE} ORDER BY c.type,c.name,c.id`,
    [req.user.id, req.user.id],
  );
  res.json({
    wallets: wallets.map((wallet) => ({ ...wallet, id: String(wallet.id) })),
    categories: categories.map((category) => ({
      ...category,
      id: String(category.id),
    })),
  });
}

export async function listTransactions(req, res) {
  const filters = parseTransactionFilters(req.query);
  if (filters.error) return res.status(400).json({ message: filters.error });
  const clauses = ["t.user_id=?", "t.type IN ('income','expense')"];
  const params = [req.user.id];
  for (const [key, clause, value] of [
    ["type", "t.type=?", req.query.type],
    ["categoryId", "t.category_id=?", req.query.categoryId],
    ["walletId", "t.wallet_id=?", req.query.walletId],
  ]) {
    if (value !== undefined) {
      clauses.push(clause);
      params.push(value);
    }
  }
  if (req.query.from) {
    clauses.push("t.transaction_date>=?");
    params.push(`${req.query.from} 00:00:00`);
  }
  if (req.query.to) {
    clauses.push("t.transaction_date<?");
    const date = new Date(`${req.query.to}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 1);
    params.push(`${date.toISOString().slice(0, 10)} 00:00:00`);
  }
  if (filters.minAmount !== null) {
    clauses.push("t.amount>=?");
    params.push(fromCents(filters.minAmount));
  }
  if (filters.maxAmount !== null) {
    clauses.push("t.amount<=?");
    params.push(fromCents(filters.maxAmount));
  }
  if (req.query.search?.trim()) {
    clauses.push("(t.note LIKE ? OR c.name LIKE ? OR w.name LIKE ?)");
    const search = `%${req.query.search.trim()}%`;
    params.push(search, search, search);
  }
  const where = clauses.join(" AND ");
  const offset = (filters.page - 1) * filters.limit;
  const [[countRows], [rows]] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) AS total FROM transactions t
       JOIN wallets w ON w.id=t.wallet_id AND w.user_id=t.user_id
       LEFT JOIN categories c ON c.id=t.category_id WHERE ${where}`,
      params,
    ),
    pool.query(
      `${SELECT_TRANSACTIONS} WHERE ${where}
       ORDER BY t.transaction_date DESC,t.id DESC LIMIT ? OFFSET ?`,
      [...params, filters.limit, offset],
    ),
  ]);
  const total = Number(countRows[0]?.total || 0);
  res.json({
    transactions: rows.map(shape),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      pages: Math.ceil(total / filters.limit),
    },
  });
}

async function validateReferences(userId, body) {
  if (!isId(String(body.walletId ?? ""))) return "Vui lòng chọn ví hợp lệ.";
  const [wallets] = await pool.query(
    "SELECT id,currency FROM wallets WHERE id=? AND user_id=?",
    [body.walletId, userId],
  );
  if (!wallets[0])
    return "Ví không tồn tại hoặc không thuộc tài khoản của bạn.";
  if (
    body.categoryId !== null &&
    body.categoryId !== undefined &&
    body.categoryId !== ""
  ) {
    if (!isId(String(body.categoryId))) return "Danh mục không hợp lệ.";
    const [categories] = await pool.query(
      `SELECT id,type FROM categories WHERE id=?
       AND (user_id=? OR (user_id IS NULL AND is_default=TRUE))`,
      [body.categoryId, userId],
    );
    if (!categories[0])
      return "Danh mục không tồn tại hoặc không thuộc tài khoản của bạn.";
    if (categories[0].type !== body.type)
      return "Loại danh mục không khớp loại giao dịch.";
  }
  if (body.currency !== undefined && body.currency !== wallets[0].currency)
    return "Tiền tệ giao dịch phải khớp tiền tệ của ví.";
  return { wallet: wallets[0] };
}

function validateBody(body = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    return { error: "Dữ liệu giao dịch không hợp lệ." };
  if (!TYPES.includes(body.type))
    return { error: "Loại giao dịch phải là thu nhập hoặc chi tiêu." };
  const amount = toCents(body.amount);
  if (amount === null || amount <= 0n)
    return { error: "Số tiền phải lớn hơn 0, tối đa 2 chữ số thập phân." };
  if (!isValidDate(body.date))
    return { error: "Ngày giao dịch phải có dạng YYYY-MM-DD hợp lệ." };
  if (
    body.note !== undefined &&
    body.note !== null &&
    typeof body.note !== "string"
  )
    return { error: "Ghi chú không hợp lệ." };
  const note = body.note ? cleanText(body.note, 255) : "";
  if (body.note && !note) return { error: "Ghi chú tối đa 255 ký tự." };
  return { amount, note };
}

async function getOwnedTransaction(id, userId) {
  if (!isId(String(id ?? ""))) return null;
  const [rows] = await pool.query(
    `${SELECT_TRANSACTIONS} WHERE t.id=? AND t.user_id=?`,
    [id, userId],
  );
  return rows[0] || null;
}

export async function createTransaction(req, res) {
  const body = req.body || {};
  const validated = validateBody(body);
  if (validated.error)
    return res.status(400).json({ message: validated.error });
  const references = await validateReferences(req.user.id, body);
  if (typeof references === "string")
    return res.status(400).json({ message: references });
  const categoryId = body.categoryId || null;
  const currency = body.currency || references.wallet.currency;
  const [result] = await pool.query(
    `INSERT INTO transactions(user_id,wallet_id,category_id,type,amount,currency,note,transaction_date)
     VALUES(?,?,?,?,?,?,?,?)`,
    [
      req.user.id,
      body.walletId,
      categoryId,
      body.type,
      fromCents(validated.amount),
      currency,
      validated.note,
      `${body.date} 12:00:00`,
    ],
  );
  const row = await getOwnedTransaction(result.insertId, req.user.id);
  res.status(201).json({ transaction: shape(row) });
}

export async function updateTransaction(req, res) {
  const current = await getOwnedTransaction(req.params.id, req.user.id);
  if (!current)
    return res.status(404).json({ message: "Không tìm thấy giao dịch." });
  const body = req.body || {};
  const validated = validateBody(body);
  if (validated.error)
    return res.status(400).json({ message: validated.error });
  const references = await validateReferences(req.user.id, body);
  if (typeof references === "string")
    return res.status(400).json({ message: references });
  await pool.query(
    `UPDATE transactions SET wallet_id=?,category_id=?,type=?,amount=?,currency=?,note=?,transaction_date=?
     WHERE id=? AND user_id=? AND type IN ('income','expense')`,
    [
      body.walletId,
      body.categoryId || null,
      body.type,
      fromCents(validated.amount),
      body.currency || references.wallet.currency,
      validated.note,
      `${body.date} 12:00:00`,
      req.params.id,
      req.user.id,
    ],
  );
  const row = await getOwnedTransaction(req.params.id, req.user.id);
  res.json({ transaction: shape(row) });
}

export async function deleteTransaction(req, res) {
  if (!isId(String(req.params.id ?? "")))
    return res.status(404).json({ message: "Không tìm thấy giao dịch." });
  const [result] = await pool.query(
    "DELETE FROM transactions WHERE id=? AND user_id=? AND type IN ('income','expense')",
    [req.params.id, req.user.id],
  );
  if (!result.affectedRows)
    return res.status(404).json({ message: "Không tìm thấy giao dịch." });
  res.json({ message: "Đã xóa giao dịch." });
}
