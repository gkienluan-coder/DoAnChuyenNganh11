import assert from "node:assert/strict";
import { after, test } from "node:test";

import { pool } from "../src/config/db.js";
import {
  buildPersonalFinanceAnswer,
  getPersonalFinanceSummary,
  resolveFinancePeriod,
} from "../src/services/aiFinance.js";

const enabled = process.env.RUN_MYSQL_AI_TESTS === "1";
const fixedNow = new Date("2026-11-20T05:50:00.000Z");
after(() => pool.end());

async function directExpenseTotals(userId, first, next) {
  const [rows] = await pool.query(
    `SELECT currency,SUM(amount) AS amount,COUNT(*) AS transaction_count
     FROM transactions
     WHERE user_id=? AND type='expense'
       AND transaction_date>=? AND transaction_date<?
     GROUP BY currency ORDER BY currency`,
    [userId, first, next],
  );
  return rows.map((row) => ({
    currency: row.currency,
    amount: String(row.amount ?? "0.00"),
    count: Number(row.transaction_count),
  }));
}

async function verifyExpenseTotals(userId, question, now = fixedNow) {
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql, params });
    return pool.query(sql, params);
  };
  const summary = await getPersonalFinanceSummary(userId, question, {
    now,
    query,
  });
  assert.ok(calls.length > 0, "AI query must read MySQL");
  assert.ok(calls.every(({ sql }) => sql.includes("user_id=?")));
  assert.ok(calls.every(({ params }) => String(params[0]) === String(userId)));
  assert.ok(calls.every(({ sql }) => !/\b(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql)));
  const expected = await directExpenseTotals(
    userId,
    summary.period.first,
    summary.period.next,
  );
  const actual = summary.totals
    .filter((row) => Number(row.expenseTransactionCount) > 0)
    .map((row) => ({
      currency: row.currency,
      amount: row.expense,
      count: row.expenseTransactionCount,
    }));
  assert.deepEqual(actual, expected);
  return { summary, expected };
}

test(
  "real MySQL AI summaries match SQL for dates, months, ranges, categories, and users",
  { skip: !enabled },
  async () => {
    const [users] = await pool.query(
      `SELECT user_id,SUM(amount) AS total_expense,COUNT(*) AS transaction_count
       FROM transactions WHERE type='expense'
       GROUP BY user_id ORDER BY transaction_count DESC,user_id`,
    );
    const differentAccounts = users.flatMap((first, index) =>
      users.slice(index + 1).map((second) => [first, second]),
    ).find(([first, second]) => String(first.total_expense) !== String(second.total_expense));
    assert.ok(differentAccounts, "Need two real accounts with different expense data");
    const [firstUserId, secondUserId] = differentAccounts.map((row) => row.user_id);

    const [[knownDay]] = await pool.query(
      `SELECT DATE_FORMAT(transaction_date,'%Y-%m-%d') AS transaction_day
       FROM transactions WHERE user_id=? AND type='expense'
         AND transaction_date>='2026-10-01 00:00:00'
         AND transaction_date<'2026-11-01 00:00:00'
       ORDER BY transaction_date,id LIMIT 1`,
      [firstUserId],
    );
    assert.equal(
      typeof knownDay?.transaction_day,
      "string",
      "Need a dated real October expense for the chosen account",
    );
    const [year, month, day] = knownDay.transaction_day.split("-");
    const dayQuestion = `Ngày ${Number(day)}/${Number(month)}/${year} tôi đã chi bao nhiêu?`;
    const dayResult = await verifyExpenseTotals(firstUserId, dayQuestion);
    assert.ok(dayResult.expected.some((row) => row.count > 0));

    const monthResult = await verifyExpenseTotals(
      firstUserId,
      "Tháng 10 năm 2026 tôi đã tiêu tổng cộng bao nhiêu?",
    );
    assert.ok(monthResult.expected.some((row) => row.count > 0));

    const previousResult = await verifyExpenseTotals(
      firstUserId,
      "Tháng trước tôi đã chi bao nhiêu?",
    );
    assert.equal(
      previousResult.summary.period.first,
      resolveFinancePeriod("Tháng trước tôi đã chi bao nhiêu?", fixedNow).first,
    );

    const yesterday = await verifyExpenseTotals(
      firstUserId,
      "Hôm qua tôi đã chi bao nhiêu?",
    );
    assert.equal(yesterday.summary.period.type, "day");

    const range = await verifyExpenseTotals(
      firstUserId,
      "Từ ngày 01/10 đến ngày 20/10 tôi đã tiêu bao nhiêu?",
    );
    assert.deepEqual(
      [range.summary.period.first, range.summary.period.next],
      ["2026-10-01 00:00:00", "2026-10-21 00:00:00"],
    );

    const categoryCalls = [];
    const categoryQuery = async (sql, params) => {
      categoryCalls.push({ sql, params });
      return pool.query(sql, params);
    };
    const categorySummary = await getPersonalFinanceSummary(
      firstUserId,
      `Tôi đã tiêu tiền vào những danh mục nào ngày ${Number(day)}/${Number(month)}/${year}?`,
      { now: fixedNow, query: categoryQuery },
    );
    const [directCategories] = await pool.query(
      `SELECT t.currency,COALESCE(c.name,'Chưa phân loại') AS name,
         t.category_id,SUM(t.amount) AS amount
       FROM transactions t LEFT JOIN categories c ON c.id=t.category_id
       WHERE t.user_id=? AND t.type='expense'
         AND t.transaction_date>=? AND t.transaction_date<?
       GROUP BY t.currency,t.category_id,c.name ORDER BY t.currency,amount DESC`,
      [
        firstUserId,
        categorySummary.period.first,
        categorySummary.period.next,
      ],
    );
    assert.deepEqual(
      categorySummary.categorySpending,
      directCategories.map((row) => ({
        currency: row.currency,
        categoryId: String(row.category_id ?? ""),
        name: row.name,
        amount: String(row.amount),
      })),
    );
    assert.ok(categoryCalls.every(({ params }) => String(params[0]) === String(firstUserId)));

    const topDayCalls = [];
    const topDayQuery = async (sql, params) => {
      topDayCalls.push({ sql, params });
      return pool.query(sql, params);
    };
    const topDay = await getPersonalFinanceSummary(
      firstUserId,
      "Ngày nào tôi tiêu nhiều tiền nhất?",
      { now: fixedNow, query: topDayQuery },
    );
    const [directTopDays] = await pool.query(
      `SELECT DATE_FORMAT(transaction_date,'%Y-%m-%d') AS day,currency,
         SUM(CASE WHEN type='income' THEN amount ELSE 0 END) AS income,
         SUM(CASE WHEN type='expense' THEN amount ELSE 0 END) AS expense
       FROM transactions WHERE user_id=? AND type IN ('income','expense')
       GROUP BY DATE(transaction_date),currency ORDER BY day,currency`,
      [firstUserId],
    );
    assert.deepEqual(
      topDay.daily.map((row) => ({
        day: row.day,
        currency: row.currency,
        income: row.income,
        expense: row.expense,
      })),
      directTopDays.map((row) => ({
        day: row.day,
        currency: row.currency,
        income: String(row.income),
        expense: String(row.expense),
      })),
    );
    assert.ok(topDayCalls.every(({ params }) => String(params[0]) === String(firstUserId)));

    const emptyQuestion = "Ngày 01/01/1900 tôi đã chi bao nhiêu?";
    const empty = await verifyExpenseTotals(firstUserId, emptyQuestion);
    assert.deepEqual(empty.expected, []);
    assert.match(
      buildPersonalFinanceAnswer(empty.summary, emptyQuestion),
      /không có giao dịch chi tiêu/,
    );

    const first = await verifyExpenseTotals(
      firstUserId,
      "Tháng 10 năm 2026 tôi đã chi bao nhiêu?",
    );
    const second = await verifyExpenseTotals(
      secondUserId,
      "Tháng 10 năm 2026 tôi đã chi bao nhiêu?",
    );
    assert.notDeepEqual(first.expected, second.expected);
  },
);
