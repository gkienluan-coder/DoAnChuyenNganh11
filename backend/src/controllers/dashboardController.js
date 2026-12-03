import { pool } from "../config/db.js";
import { fromCents, fromDb } from "../services/money.js";

function monthRange(value) {
  const match = /^(\d{4})-(\d{2})$/.exec(value || "");
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1000 || year >= 9999 || month < 1 || month > 12) return null;
  const first = `${match[1]}-${match[2]}-01 00:00:00`;
  const next = new Date(Date.UTC(year, month, 1));
  const nextMonth = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-01 00:00:00`;
  return { first, next: nextMonth, month: `${match[1]}-${match[2]}` };
}

function amountRows(rows) {
  return rows.map((row) => ({
    currency: row.currency,
    amount: fromCents(fromDb(row.amount)),
  }));
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
}

export function periodRange(query, now = new Date()) {
  const period = query.period || "month";
  if (period === "month") {
    const value =
      query.month ??
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const range = monthRange(value);
    return range ? { ...range, period } : null;
  }
  if (period === "quarter") {
    const year = Number(query.year ?? now.getFullYear());
    const currentQuarter = Math.floor(now.getMonth() / 3) + 1;
    const quarter = Number(query.quarter ?? currentQuarter);
    if (
      !Number.isInteger(year) ||
      year < 1000 ||
      year >= 9999 ||
      !Number.isInteger(quarter) ||
      quarter < 1 ||
      quarter > 4
    )
      return null;
    const startMonth = (quarter - 1) * 3;
    const start = new Date(year, startMonth, 1);
    const end = new Date(year, startMonth + 3, 1);
    return {
      first: `${dateKey(start)} 00:00:00`,
      next: `${dateKey(end)} 00:00:00`,
      period,
      year,
      quarter,
    };
  }
  if (period === "year") {
    const year = Number(query.year ?? now.getFullYear());
    if (!Number.isInteger(year) || year < 1000 || year >= 9999) return null;
    return {
      first: `${year}-01-01 00:00:00`,
      next: `${year + 1}-01-01 00:00:00`,
      period,
      year,
    };
  }
  return null;
}

export function previousPeriodRange(range) {
  if (range.period === "month") {
    const start = new Date(`${range.month}-01T00:00:00Z`);
    start.setUTCMonth(start.getUTCMonth() - 1);
    return monthRange(start.toISOString().slice(0, 7));
  }
  if (range.period === "quarter") {
    const quarter = range.quarter === 1 ? 4 : range.quarter - 1;
    const year = range.quarter === 1 ? range.year - 1 : range.year;
    return periodRange({
      period: "quarter",
      year: String(year),
      quarter: String(quarter),
    });
  }
  return periodRange({ period: "year", year: String(range.year - 1) });
}

function totalAmountRows(rows, column) {
  return rows.map((row) => ({
    currency: row.currency,
    amount: fromCents(fromDb(row[column])),
  }));
}

function shapePercent(amount, total) {
  const totalCents = fromDb(total);
  if (totalCents <= 0n) return 0;
  return Number((fromDb(amount) * 1000n) / totalCents) / 10;
}

function compareRows(currentRows, previousRows, column) {
  const currentByCurrency = new Map(
    currentRows.map((row) => [row.currency, row[column]]),
  );
  const previousByCurrency = new Map(
    previousRows.map((row) => [row.currency, row[column]]),
  );
  const currencies = new Set([
    ...currentByCurrency.keys(),
    ...previousByCurrency.keys(),
  ]);
  return [...currencies].sort().map((currency) => {
    const current = fromDb(currentByCurrency.get(currency));
    const previous = fromDb(previousByCurrency.get(currency));
    const delta = current - previous;
    return {
      currency,
      current: fromCents(current),
      previous: fromCents(previous),
      delta: fromCents(delta),
      percent: previous === 0n ? null : Number((delta * 1000n) / previous) / 10,
    };
  });
}

export async function getDashboard(req, res) {
  const range = periodRange(req.query);
  if (!range)
    return res.status(400).json({
      message: "Kỳ báo cáo không hợp lệ. Dùng period=month|quarter|year.",
    });

  const [userRows] = await pool.query("SELECT currency FROM users WHERE id=?", [
    req.user.id,
  ]);
  const [activityRows] = await pool.query(
    `SELECT currency,
      SUM(CASE WHEN type='income' THEN amount ELSE 0 END) AS income,
      SUM(CASE WHEN type='expense' THEN amount ELSE 0 END) AS expense
     FROM transactions
     WHERE user_id=? AND type IN ('income','expense')
       AND transaction_date>=? AND transaction_date<?
     GROUP BY currency ORDER BY currency`,
    [req.user.id, range.first, range.next],
  );
  const previousRange = previousPeriodRange(range);
  const [previousActivityRows] = await pool.query(
    `SELECT currency,
      SUM(CASE WHEN type='income' THEN amount ELSE 0 END) AS income,
      SUM(CASE WHEN type='expense' THEN amount ELSE 0 END) AS expense
     FROM transactions WHERE user_id=? AND type IN ('income','expense')
       AND transaction_date>=? AND transaction_date<?
     GROUP BY currency ORDER BY currency`,
    [req.user.id, previousRange.first, previousRange.next],
  );

  const [balanceRows] = await pool.query(
    `SELECT balances.currency, SUM(balances.balance) AS amount
     FROM (
       SELECT w.id, w.currency,
         w.initial_balance
           + COALESCE(t.income,0) - COALESCE(t.expense,0)
           + COALESCE(incoming.amount,0) - COALESCE(outgoing.amount,0) AS balance
       FROM wallets w
       LEFT JOIN (
         SELECT wallet_id, currency,
           SUM(CASE WHEN type='income' THEN amount ELSE 0 END) AS income,
           SUM(CASE WHEN type='expense' THEN amount ELSE 0 END) AS expense
         FROM transactions
         WHERE user_id=? AND type IN ('income','expense')
         GROUP BY wallet_id, currency
       ) t ON t.wallet_id=w.id AND t.currency=w.currency
       LEFT JOIN (
         SELECT to_wallet_id AS wallet_id, SUM(to_amount) AS amount
         FROM wallet_transfers WHERE user_id=? GROUP BY to_wallet_id
       ) incoming ON incoming.wallet_id=w.id
       LEFT JOIN (
         SELECT from_wallet_id AS wallet_id, SUM(from_amount) AS amount
         FROM wallet_transfers WHERE user_id=? GROUP BY from_wallet_id
       ) outgoing ON outgoing.wallet_id=w.id
       WHERE w.user_id=?
     ) balances
     GROUP BY balances.currency ORDER BY balances.currency`,
    [req.user.id, req.user.id, req.user.id, req.user.id],
  );

  const bucketFormat = range.period === "month" ? "%Y-%m-%d" : "%Y-%m";
  const [timelineRows] = await pool.query(
    `SELECT DATE_FORMAT(transaction_date,?) AS bucket,currency,
      SUM(CASE WHEN type='income' THEN amount ELSE 0 END) AS income,
      SUM(CASE WHEN type='expense' THEN amount ELSE 0 END) AS expense
     FROM transactions WHERE user_id=? AND type IN ('income','expense')
       AND transaction_date>=? AND transaction_date<?
     GROUP BY bucket,currency ORDER BY bucket,currency`,
    [bucketFormat, req.user.id, range.first, range.next],
  );
  const [categoryRows] = await pool.query(
    `SELECT t.category_id,c.name AS category_name,t.currency,SUM(t.amount) AS amount
     FROM transactions t LEFT JOIN categories c ON c.id=t.category_id
     WHERE t.user_id=? AND t.type='expense'
       AND t.transaction_date>=? AND t.transaction_date<?
     GROUP BY t.category_id,c.name,t.currency ORDER BY t.currency,amount DESC`,
    [req.user.id, range.first, range.next],
  );
  const [categoryTotals] = await pool.query(
    `SELECT currency,SUM(amount) AS amount FROM transactions
     WHERE user_id=? AND type='expense' AND transaction_date>=? AND transaction_date<?
     GROUP BY currency`,
    [req.user.id, range.first, range.next],
  );
  const categoryTotalByCurrency = new Map(
    categoryTotals.map((row) => [row.currency, row.amount]),
  );
  const [recentRows] = await pool.query(
    `SELECT t.id,t.type,t.amount,t.currency,t.note,
      DATE_FORMAT(t.transaction_date,'%Y-%m-%d') AS transaction_date,
      c.name AS category_name,w.name AS wallet_name
     FROM transactions t JOIN wallets w ON w.id=t.wallet_id AND w.user_id=t.user_id
     LEFT JOIN categories c ON c.id=t.category_id
     WHERE t.user_id=? AND t.type IN ('income','expense')
       AND t.transaction_date>=? AND t.transaction_date<?
     ORDER BY t.transaction_date DESC,t.id DESC LIMIT 8`,
    [req.user.id, range.first, range.next],
  );
  const [budgetRows] = await pool.query(
    `SELECT b.id,b.currency,b.limit_amount,c.name AS category_name,
      COALESCE(SUM(t.amount),0) AS spent,b.warning_percent
     FROM budgets b JOIN categories c ON c.id=b.category_id
     LEFT JOIN transactions t ON t.user_id=b.user_id AND t.category_id=b.category_id
       AND t.type='expense' AND t.currency=b.currency
       AND t.transaction_date>=b.month AND t.transaction_date<DATE_ADD(b.month,INTERVAL 1 MONTH)
     WHERE b.user_id=? AND b.month>=DATE(?) AND b.month<DATE(?)
     GROUP BY b.id,b.currency,b.limit_amount,c.name,b.warning_percent
    HAVING COALESCE(SUM(t.amount),0)*100>=b.limit_amount*b.warning_percent
    ORDER BY COALESCE(SUM(t.amount),0)/b.limit_amount DESC LIMIT 5`,
    [req.user.id, range.first, range.next],
  );

  res.json({
    period: range.period,
    month: range.month || null,
    range: {
      from: range.first.slice(0, 10),
      toExclusive: range.next.slice(0, 10),
    },
    income: activityRows.length
      ? totalAmountRows(activityRows, "income")
      : [{ currency: userRows[0]?.currency || "VND", amount: "0.00" }],
    expense: activityRows.length
      ? totalAmountRows(activityRows, "expense")
      : [{ currency: userRows[0]?.currency || "VND", amount: "0.00" }],
    comparison: {
      income: compareRows(activityRows, previousActivityRows, "income"),
      expense: compareRows(activityRows, previousActivityRows, "expense"),
      previousRange: {
        from: previousRange.first.slice(0, 10),
        toExclusive: previousRange.next.slice(0, 10),
      },
    },
    balance: amountRows(balanceRows),
    timeline: timelineRows.map((row) => ({
      bucket: row.bucket,
      currency: row.currency,
      income: fromCents(fromDb(row.income)),
      expense: fromCents(fromDb(row.expense)),
    })),
    categories: categoryRows.map((row) => ({
      id: row.category_id === null ? null : String(row.category_id),
      name: row.category_name || "Chưa phân loại",
      currency: row.currency,
      amount: fromCents(fromDb(row.amount)),
      percent: shapePercent(
        row.amount,
        categoryTotalByCurrency.get(row.currency),
      ),
    })),
    recentTransactions: recentRows.map((row) => ({
      id: String(row.id),
      type: row.type,
      amount: fromCents(fromDb(row.amount)),
      currency: row.currency,
      note: row.note || "",
      date: row.transaction_date,
      categoryName: row.category_name || "Chưa phân loại",
      walletName: row.wallet_name,
    })),
    budgetWarnings: budgetRows.map((row) => ({
      id: String(row.id),
      categoryName: row.category_name,
      currency: row.currency,
      limit: fromCents(fromDb(row.limit_amount)),
      spent: fromCents(fromDb(row.spent)),
      usedPercent: shapePercent(row.spent, row.limit_amount),
      exceeded: fromDb(row.spent) > fromDb(row.limit_amount),
    })),
  });
}

export { monthRange };
