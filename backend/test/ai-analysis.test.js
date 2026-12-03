import test from "node:test";
import assert from "node:assert/strict";

import {
  buildPersonalFinanceAnswer,
  detectPersonalFinanceQuestion,
  getPersonalFinanceSummary,
  planFinanceQuery,
  resolveFinancePeriod,
} from "../src/services/aiFinance.js";

const fixedNow = new Date("2026-10-21T13:00:00.000Z");

test("personal finance detection separates account questions from knowledge questions", () => {
  for (const question of [
    "Tôi hiện có tổng cộng bao nhiêu tiền?",
    "Số dư từng ví của tôi là bao nhiêu?",
    "Tháng này tôi có tổng thu nhập bao nhiêu?",
    "Tháng này tôi đã chi bao nhiêu?",
    "Tôi chi nhiều nhất vào danh mục nào?",
    "Tôi còn dư bao nhiêu sau khi trừ chi tiêu?",
    "So sánh thu nhập và chi tiêu tháng này với tháng trước",
    "Tôi nên tiết kiệm thế nào dựa trên giao dịch của tôi?",
  ]) {
    assert.equal(detectPersonalFinanceQuestion(question), true, question);
  }
  assert.equal(
    detectPersonalFinanceQuestion("Tôi muốn học cách lập ngân sách hằng tháng"),
    false,
  );
  assert.equal(
    detectPersonalFinanceQuestion("Cách tiết kiệm tiền hiệu quả là gì?"),
    false,
  );
});

test("finance intent selects only the tools required to answer the question", () => {
  assert.deepEqual(
    planFinanceQuery("Tôi còn bao nhiêu tiền?"),
    { intent: "balance", tools: ["balances"] },
  );
  assert.deepEqual(
    planFinanceQuery("Tháng này tôi đã chi bao nhiêu?"),
    { intent: "expense", tools: ["totals"] },
  );
  assert.deepEqual(
    planFinanceQuery("Tôi chi nhiều nhất vào danh mục nào?"),
    { intent: "top_category", tools: ["categories"] },
  );
  assert.deepEqual(
    planFinanceQuery("So sánh thu nhập và chi tiêu tháng này với tháng trước"),
    { intent: "comparison", tools: ["totals", "comparison"] },
  );
  assert.deepEqual(
    planFinanceQuery("Làm sao để tiết kiệm hơn?"),
    { intent: "saving_advice", tools: ["totals", "categories", "budgets"] },
  );
  assert.deepEqual(
    planFinanceQuery("Các giao dịch gần đây của tôi"),
    { intent: "transactions", tools: ["transactions"] },
  );
  assert.deepEqual(
    planFinanceQuery("Ngân sách ăn uống tháng này"),
    { intent: "budget", tools: ["budgets"] },
  );
  assert.deepEqual(
    planFinanceQuery("Tỷ lệ tiết kiệm tháng này"),
    { intent: "saving_rate", tools: ["totals"] },
  );
  assert.deepEqual(
    planFinanceQuery("Tháng này thế nào?"),
    { intent: "clarify", tools: [] },
  );
});

test("unclear finance questions return a clarification result without querying data", async () => {
  const summary = await getPersonalFinanceSummary(
    "42",
    "Tháng này thế nào?",
    {
      now: fixedNow,
      query: async () => {
        throw new Error("Clarification must not query MySQL");
      },
    },
  );
  assert.equal(summary.intent, "clarify");
  assert.deepEqual(summary.tools, []);
  assert.equal(summary.period, null);
});

test("period parsing uses Vietnam calendar dates and handles explicit month, day and range", () => {
  const current = resolveFinancePeriod("tháng này", fixedNow);
  assert.equal(current.month, "2026-10");
  assert.equal(current.first, "2026-10-01 00:00:00");
  assert.equal(current.next, "2026-11-01 00:00:00");
  assert.deepEqual(current.previous, {
    first: "2026-09-01 00:00:00",
    next: "2026-10-01 00:00:00",
    label: "tháng 2026-09",
  });

  assert.equal(
    resolveFinancePeriod("tháng trước", fixedNow).month,
    "2026-09",
  );
  assert.equal(
    resolveFinancePeriod("Tôi chi ngày 2026-08-31", fixedNow).first,
    "2026-08-31 00:00:00",
  );
  assert.equal(
    resolveFinancePeriod(
      "Tôi chi từ ngày 2026-10-01 đến ngày 2026-10-20",
      fixedNow,
    ).next,
    "2026-10-21 00:00:00",
  );
  assert.match(
    resolveFinancePeriod(
      "Tôi chi từ ngày 2026-02-30 đến ngày 2026-03-01",
      fixedNow,
    ).error,
    /không hợp lệ/,
  );
});

test("finance parser handles named dates, yearless ranges, weeks, and top-spending day", () => {
  const namedDay = resolveFinancePeriod(
    "Ngày 25 tháng 10 năm 2026 tôi đã tiêu bao nhiêu tiền?",
    fixedNow,
  );
  assert.deepEqual(
    [namedDay.type, namedDay.first, namedDay.next],
    ["day", "2026-10-25 00:00:00", "2026-10-26 00:00:00"],
  );

  const yearlessMonth = resolveFinancePeriod("Tháng 10/2026 tổng chi", fixedNow);
  assert.equal(yearlessMonth.month, "2026-10");
  assert.equal(
    resolveFinancePeriod("Tháng 10 năm 2026 tổng chi", fixedNow).month,
    "2026-10",
  );
  assert.equal(
    resolveFinancePeriod("Ngày 25/10 tôi đã chi", fixedNow).first,
    "2026-10-25 00:00:00",
  );
  assert.deepEqual(
    [
      resolveFinancePeriod("Hôm qua tôi đã chi", fixedNow).first,
      resolveFinancePeriod("Hôm qua tôi đã chi", fixedNow).next,
    ],
    ["2026-10-20 00:00:00", "2026-10-21 00:00:00"],
  );
  assert.deepEqual(
    [
      resolveFinancePeriod("Tuần trước tôi đã chi bao nhiêu?", fixedNow).first,
      resolveFinancePeriod("Tuần trước tôi đã chi bao nhiêu?", fixedNow).next,
    ],
    ["2026-10-12 00:00:00", "2026-10-19 00:00:00"],
  );
  assert.deepEqual(
    [
      resolveFinancePeriod(
        "Từ ngày 01/10 đến ngày 20/10 tôi đã tiêu bao nhiêu?",
        fixedNow,
      ).first,
      resolveFinancePeriod(
        "Từ ngày 01/10 đến ngày 20/10 tôi đã tiêu bao nhiêu?",
        fixedNow,
      ).next,
    ],
    ["2026-10-01 00:00:00", "2026-10-21 00:00:00"],
  );
  assert.equal(
    resolveFinancePeriod("Ngày 25 tôi đã chi bao nhiêu?", fixedNow).error,
    "Bạn muốn hỏi ngày này của tháng và năm nào?",
  );
  assert.equal(
    planFinanceQuery("Ngày nào tôi tiêu nhiều tiền nhất?").intent,
    "top_day",
  );
  assert.deepEqual(
    planFinanceQuery("Ngày nào tôi tiêu nhiều tiền nhất?").tools,
    ["daily"],
  );
});

test("daily expense answer includes SQL total, category breakdown, and expense count", async () => {
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes("COUNT(*)"))
      return [[{
        currency: "VND",
        income: "0.00",
        expense: "350000.00",
        transaction_count: 2,
        income_transaction_count: 0,
        expense_transaction_count: 2,
      }], []];
    if (sql.includes("LEFT JOIN categories c"))
      return [[
        { currency: "VND", category_id: 1, name: "Ăn uống", amount: "250000.00" },
        { currency: "VND", category_id: 2, name: "Di chuyển", amount: "100000.00" },
      ], []];
    throw new Error("Unexpected SQL query");
  };
  const question = "Ngày 25 tháng 10 năm 2026 tôi đã tiêu bao nhiêu tiền?";
  const summary = await getPersonalFinanceSummary("42", question, {
    now: fixedNow,
    query,
  });
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ params }) => params[0] === "42"));
  assert.deepEqual(calls[0].params, [
    "42",
    "2026-10-25 00:00:00",
    "2026-10-26 00:00:00",
  ]);
  assert.match(calls[0].sql, /transaction_date>=\? AND transaction_date<\?/);
  const answer = buildPersonalFinanceAnswer(summary, question);
  assert.match(answer, /350\.000 ₫/);
  assert.match(answer, /Ăn uống: 250\.000 ₫/);
  assert.match(answer, /Di chuyển: 100\.000 ₫/);
  assert.match(answer, /Tổng số giao dịch: 2 giao dịch/);
});

test("empty daily query answers explicitly and category-list questions show grouped rows", async () => {
  const query = async () => [[], []];
  const question = "Ngày 25/10/2026 tôi đã chi bao nhiêu?";
  const empty = await getPersonalFinanceSummary("42", question, {
    now: fixedNow,
    query,
  });
  assert.equal(
    buildPersonalFinanceAnswer(empty, question),
    "Bạn không có giao dịch chi tiêu trong ngày 2026-10-25.",
  );

  const categoryQuery = async (sql) => {
    if (sql.includes("LEFT JOIN categories c"))
      return [[
        { currency: "VND", category_id: 1, name: "Ăn uống", amount: "250000.00" },
        { currency: "VND", category_id: 2, name: "Di chuyển", amount: "100000.00" },
      ], []];
    throw new Error("Unexpected SQL query");
  };
  const categoryQuestion =
    "Tôi đã tiêu tiền vào những danh mục nào ngày 25 tháng 10 năm 2026?";
  const categories = await getPersonalFinanceSummary(
    "42",
    categoryQuestion,
    { now: fixedNow, query: categoryQuery },
  );
  assert.match(
    buildPersonalFinanceAnswer(categories, categoryQuestion),
    /Ăn uống: 250\.000 ₫; Di chuyển: 100\.000 ₫/,
  );
});

test("top-spending-day question uses grouped SQL days across all stored history", async () => {
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql, params });
    return [[
      { day: "2026-10-24", currency: "VND", income: "0.00", expense: "50000.00" },
      { day: "2026-10-25", currency: "VND", income: "0.00", expense: "125000.00" },
    ], []];
  };
  const question = "Ngày nào tôi tiêu nhiều tiền nhất?";
  const summary = await getPersonalFinanceSummary("42", question, {
    now: fixedNow,
    query,
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].params, [
    "42",
    "1000-01-01 00:00:00",
    "9999-12-31 23:59:59.999999",
  ]);
  assert.match(calls[0].sql, /type IN \('income','expense'\)/);
  assert.match(
    buildPersonalFinanceAnswer(summary, question),
    /2026-10-25: 125\.000 ₫/,
  );
});

test("comparison queries support explicitly selected months and date ranges", async () => {
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql, params });
    return [
      [
        {
          currency: "VND",
          income: "1000000.00",
          expense: "400000.00",
          transaction_count: 2,
        },
      ],
      [],
    ];
  };

  const months = await getPersonalFinanceSummary(
    "77",
    "So sánh chi tiêu tháng 8 và tháng 10 năm 2026",
    { now: fixedNow, query },
  );
  assert.deepEqual(
    calls.map(({ params }) => params),
    [
      ["77", "2026-08-01 00:00:00", "2026-09-01 00:00:00"],
      ["77", "2026-10-01 00:00:00", "2026-11-01 00:00:00"],
    ],
  );
  assert.equal(months.comparisonPeriods[0].label, "tháng 2026-08");
  assert.equal(months.comparisonPeriods[1].label, "tháng 2026-10");

  calls.length = 0;
  const ranges = await getPersonalFinanceSummary(
    "77",
    "So sánh chi tiêu từ ngày 2024-02-28 đến ngày 2024-02-29 với từ ngày 2024-03-01 đến ngày 2024-03-02",
    { now: fixedNow, query },
  );
  assert.deepEqual(
    calls.map(({ params }) => params),
    [
      ["77", "2024-02-28 00:00:00", "2024-03-01 00:00:00"],
      ["77", "2024-03-01 00:00:00", "2024-03-03 00:00:00"],
    ],
  );
  assert.equal(
    ranges.comparisonPeriods[0].label,
    "từ 2024-02-28 đến 2024-02-29",
  );
  assert.equal(
    ranges.comparisonPeriods[1].label,
    "từ 2024-03-01 đến 2024-03-02",
  );
});

test("finance summary scopes every query to the authenticated user and separates currencies", async () => {
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes("FROM wallets w")) {
      return [
        [
          { name: "Tiền mặt", currency: "VND", balance: "875000.50" },
          { name: "Tài khoản USD", currency: "USD", balance: "-5.25" },
        ],
        [],
      ];
    }
    if (sql.includes("COUNT(*)")) {
      if (params[1] === "2026-10-01 00:00:00") {
        return [
          [
            {
              currency: "VND",
              income: "20000000.00",
              expense: "15000000.00",
              transaction_count: 8,
            },
            {
              currency: "USD",
              income: "0.00",
              expense: "12.50",
              transaction_count: 1,
            },
          ],
          [],
        ];
      }
      return [
        [
          {
            currency: "VND",
            income: "18000000.00",
            expense: "14000000.00",
            transaction_count: 6,
          },
        ],
        [],
      ];
    }
    if (sql.includes("FROM transactions t")) {
      return [
        [
          {
            currency: "VND",
            name: "Ăn uống",
            amount: "9000000.00",
          },
          {
            currency: "USD",
            name: "Đi lại",
            amount: "12.50",
          },
          {
            currency: "VND",
            name: "Mua sắm",
            amount: "6000000.00",
          },
        ],
        [],
      ];
    }
    if (sql.includes("GROUP BY DATE(transaction_date)")) {
      return [
        [
          {
            day: "2026-10-02",
            currency: "VND",
            income: "1000000.00",
            expense: "250000.00",
          },
        ],
        [],
      ];
    }
    throw new Error("Unexpected SQL query");
  };

  const summary = await getPersonalFinanceSummary(
    "42",
    "Tháng này tôi hỏi số dư, tổng chi theo ngày, danh mục chi nhiều nhất và so sánh với tháng trước",
    { now: fixedNow, query },
  );

  assert.deepEqual(summary.balances, [
    { currency: "USD", amount: "-5.25" },
    { currency: "VND", amount: "875000.50" },
  ]);
  assert.equal(summary.totals[0].net, "5000000.00");
  assert.equal(
    summary.topCategories.find((category) => category.currency === "USD").name,
    "Đi lại",
  );
  assert.deepEqual(summary.daily, [
    {
      day: "2026-10-02",
      currency: "VND",
      income: "1000000.00",
      expense: "250000.00",
    },
  ]);
  assert.deepEqual(summary.comparison[0], {
    currency: "USD",
    currentIncome: "0.00",
    previousIncome: "0.00",
    incomeDelta: "0.00",
    currentExpense: "12.50",
    previousExpense: "0.00",
    expenseDelta: "12.50",
  });
  assert.equal(calls.length, 5);
  assert.ok(calls.every(({ params }) => params[0] === "42"));
  assert.deepEqual(calls[0].params, ["42", "42", "42", "42"]);
  assert.ok(calls.some(({ sql }) => sql.includes("wallet_transfers")));
  assert.ok(calls.every(({ sql }) => sql.includes("user_id=?")));
});

test("finance tools query balances, budgets and recent transactions selectively", async () => {
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes("FROM wallets w"))
      return [
        [{ name: "Ví chính", currency: "VND", balance: "1250000.00" }],
        [],
      ];
    if (sql.includes("COUNT(*)"))
      return [
        [
          {
            currency: "VND",
            income: "10000000.00",
            expense: "7500000.00",
            transaction_count: 4,
          },
        ],
        [],
      ];
    if (sql.includes("t.note"))
      return [
        [
          {
            type: "expense",
            amount: "50000.00",
            currency: "VND",
            date: "2026-10-20",
            category: "Ăn uống",
            wallet: "Ví chính",
            note: "Bữa trưa",
          },
        ],
        [],
      ];
    if (sql.includes("FROM transactions t"))
      return [
        [
          {
            category_id: 2,
            name: "Ăn uống",
            currency: "VND",
            amount: "4500000.00",
          },
          {
            category_id: 3,
            name: "Di chuyển",
            currency: "VND",
            amount: "3000000.00",
          },
        ],
        [],
      ];
    if (sql.includes("FROM budgets b"))
      return [
        [
          {
            category_name: "Ăn uống",
            currency: "VND",
            limit_amount: "4000000.00",
            spent: "4500000.00",
            warning_percent: 80,
          },
        ],
        [],
      ];
    throw new Error("Unexpected SQL query");
  };

  const balance = await getPersonalFinanceSummary("77", "Tôi còn bao nhiêu tiền?", {
    now: fixedNow,
    query,
  });
  assert.deepEqual(balance.balances, [
    { currency: "VND", amount: "1250000.00" },
  ]);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /wallet_transfers/);
  assert.deepEqual(calls[0].params, ["77", "77", "77", "77"]);

  calls.length = 0;
  const budgets = await getPersonalFinanceSummary(
    "77",
    "Ngân sách ăn uống tháng này thế nào?",
    { now: fixedNow, query },
  );
  assert.deepEqual(budgets.budgets, [
    {
      category: "Ăn uống",
      currency: "VND",
      limit: "4000000.00",
      spent: "4500000.00",
      warningPercent: 80,
      usedPercent: 112.5,
    },
  ]);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].params, ["77", "2026-10-01"]);

  calls.length = 0;
  const recent = await getPersonalFinanceSummary(
    "77",
    "Các giao dịch gần đây của tôi",
    { now: fixedNow, query },
  );
  assert.equal(recent.transactions.length, 1);
  assert.equal(recent.transactions[0].note, "Bữa trưa");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].params, ["77"]);
  assert.match(calls[0].sql, /LIMIT 10/);

  calls.length = 0;
  await getPersonalFinanceSummary(
    "77",
    "Liệt kê giao dịch tháng này",
    { now: fixedNow, query },
  );
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].params, [
    "77",
    "2026-10-01 00:00:00",
    "2026-11-01 00:00:00",
  ]);
  assert.match(calls[0].sql, /transaction_date>=\? AND t\.transaction_date<\?/);
});

test("saving advice loads period totals, categories and budget without exposing other tools", async () => {
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes("COUNT(*)"))
      return [
        [
          {
            currency: "VND",
            income: "10000000.00",
            expense: "7500000.00",
            transaction_count: 4,
          },
        ],
        [],
      ];
    if (sql.includes("FROM transactions t"))
      return [
        [
          {
            category_id: 2,
            name: "Ăn uống",
            currency: "VND",
            amount: "4500000.00",
          },
        ],
        [],
      ];
    if (sql.includes("FROM budgets b"))
      return [
        [
          {
            category_name: "Ăn uống",
            currency: "VND",
            limit_amount: "4000000.00",
            spent: "4500000.00",
            warning_percent: 80,
          },
        ],
        [],
      ];
    throw new Error("Unexpected SQL query");
  };

  const summary = await getPersonalFinanceSummary(
    "77",
    "Làm sao để tiết kiệm hơn?",
    { now: fixedNow, query },
  );
  assert.deepEqual(summary.tools, ["totals", "categories", "budgets"]);
  assert.equal(summary.savingRates[0].percent, 25);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(({ params }) => params[0] === "77"));
  assert.ok(calls.every(({ sql }) => !sql.includes("wallet_transfers")));
  assert.match(
    buildPersonalFinanceAnswer(summary, "Làm sao để tiết kiệm hơn?"),
    /đã dùng 112\.5% ngân sách/,
  );
});

test("no-data answers are explicit and savings advice is tied to observed spending", () => {
  const emptyAnswer = buildPersonalFinanceAnswer(
    {
      wallets: [],
      period: { label: "tháng 2026-10" },
      balances: [],
      totals: [],
      topCategories: [],
      budgets: [],
      comparison: [],
    },
    "Tôi nên tiết kiệm thế nào?",
  );
  assert.match(emptyAnswer, /Chưa có đủ dữ liệu chi tiêu/);
  assert.doesNotMatch(emptyAnswer, /số dư|tổng thu|tổng chi|danh mục/);

  const answer = buildPersonalFinanceAnswer(
    {
      period: {
        label: "tháng 2026-10",
        previous: { label: "tháng 2026-09" },
      },
      wallets: [{ name: "Tiền mặt", currency: "VND", balance: "500000.00" }],
      balances: [{ currency: "VND", amount: "500000.00" }],
      totals: [
        {
          currency: "VND",
          income: "10000000.00",
          expense: "4000000.00",
          net: "6000000.00",
          transactionCount: 5,
        },
      ],
      topCategories: [
        { currency: "VND", name: "Ăn uống", amount: "2000000.50" },
      ],
      budgets: [],
      comparison: [
        {
          currency: "VND",
          currentIncome: "10000000.00",
          previousIncome: "9000000.00",
          incomeDelta: "1000000.00",
          currentExpense: "4000000.00",
          previousExpense: "4500000.00",
          expenseDelta: "-500000.00",
        },
      ],
    },
    "Tôi muốn lời khuyên tiết kiệm",
  );
  assert.match(answer, /Ăn uống là danh mục chi lớn nhất/);
  assert.match(answer, /chưa đủ để kết luận khoản nào lãng phí/);
  assert.doesNotMatch(answer, /Tiền mặt|tổng thu|so với tháng/);
});

test("finance answers include only the metric requested", () => {
  const summary = {
    period: { label: "tháng 2026-10", previous: { label: "tháng 2026-09" } },
    wallets: [
      { name: "Tiền mặt", balance: "500000.00", currency: "VND" },
      { name: "Ngân hàng", balance: "1200000.00", currency: "VND" },
    ],
    balances: [{ currency: "VND", amount: "1700000.00" }],
    totals: [
      {
        currency: "VND",
        income: "10000000.00",
        expense: "4000000.00",
        net: "6000000.00",
      },
    ],
    topCategories: [
      { name: "Ăn uống", amount: "2000000.00", currency: "VND" },
    ],
    categorySpending: [
      { name: "Ăn uống", amount: "2000000.00", currency: "VND" },
      { name: "Di chuyển", amount: "500000.00", currency: "VND" },
    ],
    comparison: [
      {
        currency: "VND",
        currentIncome: "10000000.00",
        previousIncome: "9000000.00",
        incomeDelta: "1000000.00",
        currentExpense: "4000000.00",
        previousExpense: "4500000.00",
        expenseDelta: "-500000.00",
      },
    ],
    daily: [],
  };

  const expenseAnswer = buildPersonalFinanceAnswer(
    summary,
    "Tháng này tôi đã chi bao nhiêu?",
  );
  assert.equal(expenseAnswer, "Tổng chi trong tháng 2026-10: 4.000.000 ₫.");
  assert.doesNotMatch(expenseAnswer, /thu|số dư|danh mục/);

  const walletAnswer = buildPersonalFinanceAnswer(summary, "Số dư từng ví?");
  assert.equal(walletAnswer, "Tiền mặt: 500.000 ₫. Ngân hàng: 1.200.000 ₫.");
  assert.doesNotMatch(walletAnswer, /tổng thu|tổng chi|Ăn uống/);

  const categoryAnswer = buildPersonalFinanceAnswer(
    summary,
    "Tôi chi cho ăn uống bao nhiêu?",
  );
  assert.equal(categoryAnswer, "Ăn uống trong tháng 2026-10: 2.000.000 ₫.");

  const remainingAnswer = buildPersonalFinanceAnswer(
    summary,
    "Tôi còn dư bao nhiêu sau khi trừ chi tiêu?",
  );
  assert.equal(remainingAnswer, "Còn lại trong tháng 2026-10: 6.000.000 ₫.");
  assert.doesNotMatch(remainingAnswer, /số dư|tổng thu|danh mục/);

  const comparisonAnswer = buildPersonalFinanceAnswer(
    summary,
    "So sánh thu nhập và chi tiêu tháng này với tháng trước",
  );
  assert.match(comparisonAnswer, /thu tháng 2026-10/);
  assert.match(comparisonAnswer, /chi tháng 2026-10/);
  assert.doesNotMatch(comparisonAnswer, /số dư|danh mục/);
});

test("30 realistic finance questions classify and parse safely", () => {
  const dayQuestions = [
    "Hôm nay tôi đã chi bao nhiêu?",
    "Hôm qua tôi đã tiêu bao nhiêu?",
    "Ngày 22/10/2026 tôi đã chi những gì?",
    "Ngày 25-10-2026 tôi tiêu bao nhiêu?",
    "Chi ngày 2026-10-22 bao nhiêu?",
    "Từ ngày 22/10/2026 đến ngày 24/10/2026 tôi đã tiêu bao nhiêu?",
    "Giao dịch hôm nay của tôi",
    "Liệt kê chi tiêu ngày 22/10/2026",
    "Ngày 22/10/2026 tôi thu bao nhiêu?",
    "Các giao dịch của tôi vào ngày 2026-10-22",
  ];
  for (const question of dayQuestions) {
    assert.equal(detectPersonalFinanceQuestion(question), true, question);
  }

  for (const question of [
    "Tháng 10 tôi đã chi bao nhiêu?",
    "Tháng 11 tôi đã thu bao nhiêu?",
    "Liệt kê giao dịch tháng này",
    "Tháng trước tôi còn dư bao nhiêu?",
    "Tổng chi tháng 2026-10",
  ]) {
    assert.equal(detectPersonalFinanceQuestion(question), true, question);
  }

  for (const question of [
    "Tháng 11 tôi tiêu nhiều nhất vào danh mục nào?",
    "Tháng này chi cho ăn uống bao nhiêu?",
    "Danh mục chi cao nhất tháng trước",
    "Tôi chi nhiều nhất cho khoản nào?",
    "Thống kê chi tiêu theo danh mục tháng này",
  ]) {
    assert.equal(detectPersonalFinanceQuestion(question), true, question);
  }

  for (const question of [
    "So sánh chi tiêu tháng 10 và tháng 11",
    "So sánh thu nhập tháng này với tháng trước",
    "Chênh lệch chi tháng 10 và 11 năm 2026",
    "So sánh thu chi từ 22/10/2026 đến 24/10/2026",
    "Thu và chi tháng này tăng hay giảm?",
  ]) {
    assert.equal(detectPersonalFinanceQuestion(question), true, question);
  }

  for (const question of [
    "Nếu tôi tiếp tục chi tiêu như hiện tại thì cuối tháng còn bao nhiêu?",
    "Dự báo số dư cuối tháng",
    "Phân tích thói quen tiêu dùng tháng này",
    "Thói quen chi tiêu của tôi thay đổi thế nào?",
    "Xu hướng chi tiêu tháng này",
  ]) {
    assert.equal(detectPersonalFinanceQuestion(question), true, question);
  }

  assert.equal(
    resolveFinancePeriod("Ngày 22/10/2026 tôi đã chi", fixedNow).first,
    "2026-10-22 00:00:00",
  );
  assert.equal(
    resolveFinancePeriod("Ngày 22/10/2026 tôi đã chi", fixedNow).next,
    "2026-10-23 00:00:00",
  );
  assert.equal(
    resolveFinancePeriod("Ngày 22-10-2026 tôi đã chi", fixedNow).first,
    "2026-10-22 00:00:00",
  );
  assert.equal(
    resolveFinancePeriod("Tôi chi từ ngày 22/10/2026 đến ngày 24/10/2026", fixedNow).next,
    "2026-10-25 00:00:00",
  );
});

test("DD/MM dates and forecast use exact period and real summary fields", async () => {
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes("FROM wallets w")) {
      return [[
        { name: "Tiền mặt", currency: "VND", balance: "700000.00" },
      ], []];
    }
    if (sql.includes("COUNT(*)")) {
      const daily = params[1] === "2026-10-22 00:00:00";
      return [[
        {
          currency: "VND",
          income: daily ? "0.00" : "10000000.00",
          expense: daily ? "350000.00" : "3000000.00",
          transaction_count: daily ? 2 : 3,
          income_transaction_count: daily ? 0 : 1,
          expense_transaction_count: daily ? 2 : 2,
        },
      ], []];
    }
    if (sql.includes("t.type='expense'")) {
      return [[
        { type: "expense", amount: "250000.00", currency: "VND", date: "2026-10-22", time: "12:30:00", category: "Ăn uống", wallet: "Tiền mặt", note: "Cơm trưa" },
        { type: "expense", amount: "100000.00", currency: "VND", date: "2026-10-22", time: "08:15:00", category: "Di chuyển", wallet: "Tiền mặt", note: "" },
      ], []];
    }
    if (sql.includes("LEFT JOIN categories c")) {
      return [[
        { currency: "VND", category_id: 2, name: "Ăn uống", amount: "1800000.00" },
        { currency: "VND", category_id: 3, name: "Di chuyển", amount: "1200000.00" },
      ], []];
    }
    throw new Error("Unexpected SQL query");
  };

  const exact = await getPersonalFinanceSummary(
    "42",
    "Ngày 22/10/2026 tôi đã chi những gì?",
    { now: fixedNow, query },
  );
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0].params, ["42", "2026-10-22 00:00:00", "2026-10-23 00:00:00"]);
  assert.ok(calls.every(({ sql }) => sql.includes("user_id=?")));
  assert.ok(calls.every(({ params }) => params[0] === "42"));
  assert.ok(calls.some(({ sql }) => sql.includes("t.type='expense'")));
  const exactAnswer = buildPersonalFinanceAnswer(exact, "Ngày 22/10/2026 tôi đã chi những gì?");
  assert.match(exactAnswer, /Tổng chi: 350\.000 ₫/);
  assert.match(exactAnswer, /Số lượng: 2 giao dịch/);
  assert.match(exactAnswer, /Cơm trưa/);

  calls.length = 0;
  const forecast = await getPersonalFinanceSummary(
    "42",
    "Nếu tôi tiếp tục chi tiêu như hiện tại thì cuối tháng còn bao nhiêu?",
    { now: fixedNow, query },
  );
  assert.ok(calls.every(({ params }) => params[0] === "42"));
  const forecastAnswer = buildPersonalFinanceAnswer(
    forecast,
    "Nếu tôi tiếp tục chi tiêu như hiện tại thì cuối tháng còn bao nhiêu?",
  );
  assert.match(forecastAnswer, /số dư hiện tại/i);
  assert.match(forecastAnswer, /Giả định/);
  assert.match(forecastAnswer, /độ tin cậy/);
  assert.equal(forecast.forecast[0].elapsedDays, 21);
  assert.equal(forecast.forecast[0].remainingDays, 10);
  assert.equal(forecast.forecast[0].sufficient, true);
  assert.equal(forecast.forecast[0].categoryBreakdown.length, 2);
});

test("forecast refuses to predict with fewer than 7 observed days or no expense category", async () => {
  const query = async (sql) => {
    if (sql.includes("FROM wallets w"))
      return [[{ name: "Ví chính", currency: "VND", balance: "500000.00" }], []];
    if (sql.includes("COUNT(*)"))
      return [[{ currency: "VND", income: "1000000.00", expense: "200000.00", transaction_count: 2 }], []];
    if (sql.includes("FROM transactions t"))
      return [[], []];
    throw new Error("Unexpected SQL query");
  };

  const summary = await getPersonalFinanceSummary(
    "42",
    "Dự báo số dư cuối tháng",
    { now: new Date("2026-10-03T13:00:00.000Z"), query },
  );
  assert.equal(summary.forecast[0].sufficient, false);
  assert.equal(summary.forecast[0].confidence, "không đủ tin cậy");
  assert.match(
    buildPersonalFinanceAnswer(summary, "Dự báo số dư cuối tháng"),
    /Chưa đủ dữ liệu để dự báo đáng tin cậy/,
  );
});
