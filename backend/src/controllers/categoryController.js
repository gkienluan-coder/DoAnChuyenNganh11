import { pool } from "../config/db.js";
import { cleanText, isId } from "../services/budgetLogic.js";
import { CATEGORY_SCOPE } from "../services/defaultCategories.js";

const TYPES = ["income", "expense"];

function validateCategory(body = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    return { error: "Dữ liệu danh mục không hợp lệ." };
  const name = cleanText(body.name, 80);
  if (!name) return { error: "Tên danh mục phải có 1–80 ký tự." };
  if (!TYPES.includes(body.type))
    return { error: "Loại danh mục phải là income hoặc expense." };
  return { name, type: body.type };
}

async function duplicate(userId, name, type, exceptId = null) {
  const [rows] = await pool.query(
    `SELECT c.id FROM categories c
     WHERE c.type=? AND LOWER(c.name)=LOWER(?)
       AND (c.user_id=? OR (
         c.user_id IS NULL AND c.is_default=TRUE
         AND NOT EXISTS (SELECT 1 FROM categories own
           WHERE own.user_id=? AND own.type=c.type AND LOWER(own.name)=LOWER(c.name))
       ))
       AND (? IS NULL OR c.id<>?) LIMIT 1`,
    [type, name, userId, userId, exceptId, exceptId],
  );
  return rows.length > 0;
}

export async function listCategories(req, res) {
  const type = req.query.type;
  if (type !== undefined && !TYPES.includes(type))
    return res.status(400).json({ message: "Loại danh mục không hợp lệ." });
  const params = [req.user.id, req.user.id];
  const typeFilter = type ? " AND c.type=?" : "";
  if (type) params.push(type);
  const [rows] = await pool.query(
    `SELECT c.id,c.name,c.type,c.icon,c.is_default AS isDefault FROM categories c
     WHERE ${CATEGORY_SCOPE}${typeFilter}
     ORDER BY c.type,c.name,c.id`,
    params,
  );
  res.json({ categories: rows.map((row) => ({ ...row, id: String(row.id) })) });
}

export async function createCategory(req, res) {
  const input = validateCategory(req.body);
  if (input.error) return res.status(400).json({ message: input.error });
  if (await duplicate(req.user.id, input.name, input.type))
    return res
      .status(409)
      .json({ message: "Danh mục cùng loại với tên này đã tồn tại." });
  const [result] = await pool.query(
    "INSERT INTO categories(user_id,name,type) VALUES(?,?,?)",
    [req.user.id, input.name, input.type],
  );
  res.status(201).json({
    category: { id: String(result.insertId), ...input, isDefault: 0 },
  });
}

export async function updateCategory(req, res) {
  if (!isId(String(req.params.id ?? "")))
    return res.status(404).json({ message: "Không tìm thấy danh mục." });
  const input = validateCategory(req.body);
  if (input.error) return res.status(400).json({ message: input.error });
  const [owned] = await pool.query(
    "SELECT id,type FROM categories WHERE id=? AND user_id=?",
    [req.params.id, req.user.id],
  );
  if (!owned.length)
    return res.status(404).json({ message: "Không tìm thấy danh mục." });
  if (owned[0].type !== input.type) {
    const [references] = await pool.query(
      `SELECT
        EXISTS(SELECT 1 FROM transactions WHERE category_id=? AND user_id=?) AS transactions,
        EXISTS(SELECT 1 FROM budgets WHERE category_id=? AND user_id=?) AS budgets,
        EXISTS(SELECT 1 FROM recurring_transactions WHERE category_id=? AND user_id=?) AS recurring`,
      [
        req.params.id,
        req.user.id,
        req.params.id,
        req.user.id,
        req.params.id,
        req.user.id,
      ],
    );
    if (
      references[0].transactions ||
      references[0].budgets ||
      references[0].recurring
    )
      return res.status(409).json({
        message:
          "Không thể đổi loại danh mục khi đang có giao dịch, ngân sách hoặc khoản định kỳ sử dụng.",
      });
  }
  if (await duplicate(req.user.id, input.name, input.type, req.params.id))
    return res
      .status(409)
      .json({ message: "Danh mục cùng loại với tên này đã tồn tại." });
  await pool.query(
    "UPDATE categories SET name=?,type=? WHERE id=? AND user_id=?",
    [input.name, input.type, req.params.id, req.user.id],
  );
  res.json({ category: { id: String(req.params.id), ...input, isDefault: 0 } });
}

export async function deleteCategory(req, res) {
  if (!isId(String(req.params.id ?? "")))
    return res.status(404).json({ message: "Không tìm thấy danh mục." });
  const [owned] = await pool.query(
    "SELECT id FROM categories WHERE id=? AND user_id=?",
    [req.params.id, req.user.id],
  );
  if (!owned.length)
    return res.status(404).json({ message: "Không tìm thấy danh mục." });
  const [references] = await pool.query(
    `SELECT
      EXISTS(SELECT 1 FROM transactions WHERE category_id=? AND user_id=?) AS transactions,
      EXISTS(SELECT 1 FROM budgets WHERE category_id=? AND user_id=?) AS budgets,
      EXISTS(SELECT 1 FROM recurring_transactions WHERE category_id=? AND user_id=?) AS recurring`,
    [
      req.params.id,
      req.user.id,
      req.params.id,
      req.user.id,
      req.params.id,
      req.user.id,
    ],
  );
  if (
    references[0].transactions ||
    references[0].budgets ||
    references[0].recurring
  )
    return res.status(409).json({
      message:
        "Danh mục đang được sử dụng; hãy đổi danh mục trong các bản ghi trước khi xóa.",
    });
  await pool.query("DELETE FROM categories WHERE id=? AND user_id=?", [
    req.params.id,
    req.user.id,
  ]);
  res.json({ message: "Đã xóa danh mục." });
}
