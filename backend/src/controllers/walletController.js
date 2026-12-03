import { pool } from "../config/db.js";
import { fromCents, fromDb, toCents } from "../services/money.js";
import { cleanText, isId } from "../services/budgetLogic.js";

const WALLET_TYPES = ["cash", "bank", "ewallet", "other"];
const CURRENCIES = ["VND", "USD"];

export function validateWalletInput(body = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    return { error: "Dữ liệu ví không hợp lệ." };
  const name = cleanText(body.name, 100);
  if (!name) return { error: "Tên ví phải có 1–100 ký tự." };
  const initialBalance = toCents(body.initialBalance ?? "0");
  if (initialBalance === null || initialBalance < 0n)
    return { error: "Số dư ban đầu phải không âm, tối đa 2 chữ số thập phân." };
  const type = body.type ?? "cash";
  const currency = body.currency ?? "VND";
  if (!WALLET_TYPES.includes(type)) return { error: "Loại ví không hợp lệ." };
  if (!CURRENCIES.includes(currency))
    return { error: "Tiền tệ chỉ hỗ trợ VND hoặc USD." };
  return { name, initialBalance, type, currency };
}

export async function listWallets(req, res) {
  const [rows] = await pool.query(
    `SELECT w.id,w.name,w.type,w.currency,w.initial_balance,
      w.initial_balance+COALESCE(t.income,0)-COALESCE(t.expense,0)
        +COALESCE(i.amount,0)-COALESCE(o.amount,0) AS balance
     FROM wallets w
     LEFT JOIN (
       SELECT wallet_id,currency,
         SUM(CASE WHEN type='income' THEN amount ELSE 0 END) AS income,
         SUM(CASE WHEN type='expense' THEN amount ELSE 0 END) AS expense
       FROM transactions WHERE user_id=? AND type IN ('income','expense')
       GROUP BY wallet_id,currency
     ) t ON t.wallet_id=w.id AND t.currency=w.currency
     LEFT JOIN (SELECT to_wallet_id,SUM(to_amount) AS amount FROM wallet_transfers WHERE user_id=? GROUP BY to_wallet_id) i ON i.to_wallet_id=w.id
     LEFT JOIN (SELECT from_wallet_id,SUM(from_amount) AS amount FROM wallet_transfers WHERE user_id=? GROUP BY from_wallet_id) o ON o.from_wallet_id=w.id
     WHERE w.user_id=? ORDER BY w.name,w.id`,
    [req.user.id, req.user.id, req.user.id, req.user.id],
  );
  res.json({
    wallets: rows.map((row) => ({
      id: String(row.id),
      name: row.name,
      type: row.type,
      currency: row.currency,
      initialBalance: fromCents(fromDb(row.initial_balance)),
      balance: fromCents(fromDb(row.balance)),
    })),
  });
}

export async function createWallet(req, res) {
  const input = validateWalletInput(req.body);
  if (input.error) return res.status(400).json({ message: input.error });
  const [duplicates] = await pool.query(
    "SELECT id FROM wallets WHERE user_id=? AND name=? LIMIT 1",
    [req.user.id, input.name],
  );
  if (duplicates.length)
    return res.status(409).json({ message: "Bạn đã có ví với tên này." });
  const [result] = await pool.query(
    `INSERT INTO wallets(user_id,name,type,initial_balance,currency)
     VALUES(?,?,?,?,?)`,
    [
      req.user.id,
      input.name,
      input.type,
      fromCents(input.initialBalance),
      input.currency,
    ],
  );
  res.status(201).json({
    wallet: {
      id: String(result.insertId),
      name: input.name,
      type: input.type,
      currency: input.currency,
      initialBalance: fromCents(input.initialBalance),
      balance: fromCents(input.initialBalance),
    },
  });
}
