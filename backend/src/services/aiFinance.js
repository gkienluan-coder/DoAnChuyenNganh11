import { pool } from "../config/db.js";
import { fromCents, percent } from "./money.js";

function centsFromDb(value) {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value ?? "0"));
  if (!match) throw new TypeError("MySQL returned an invalid monetary value.");
  const cents = BigInt(match[2]) * 100n + BigInt((match[3] || "").padEnd(2, "0"));
  return match[1] ? -cents : cents;
}

function normalizeQuestion(question) {
  return String(question || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

export function detectPersonalFinanceQuestion(question) {
  const text = normalizeQuestion(question).trim();
  if (!text) return false;
  const personalTerms =
    /\b(toi|cua toi|tai khoan toi|vi toi|giao dich cua toi|du lieu cua toi)\b/;
  const dataTerms =
    /\b(so du|tong thu|tong chi|thu nhap|chi tieu|chi nhieu nhat|tieu nhieu nhat|con du|tiet kiem|giao dich|vi nao|vi tien|ngan sach|han muc|ty le tiet kiem|thang nay|thang truoc|hom nay|hom qua|ngay|thang|so sanh|chi|thu|tieu)\b/;
  const explicitPeriodData =
    /\b(thang\s+\d{1,2}(?:\s*(?:\/|-)\s*\d{4}|\s+nam\s+\d{4})?|20\d{2}-\d{1,2}|(?:0?[1-9]|[12]\d|3[01])[\/-](?:0?[1-9]|1[0-2])(?:[\/-]\d{4})?)\b/.test(text) &&
    /\b(thu|chi|so du|giao dich|tiet kiem|ngan sach|han muc)\b/.test(text);
  const asksPersonalData =
    explicitPeriodData ||
    (personalTerms.test(text) &&
      /\b(thu|chi|tieu|giao dich|so du)\b/.test(text));
  if (
    /\b(hoc cach|khai niem|quy tac|la gi|la the nao)\b/.test(text) &&
    !asksPersonalData
  )
    return false;

  return (
    (personalTerms.test(text) && dataTerms.test(text)) ||
    explicitPeriodData ||
    /\b(giao dich gan day|giao dich moi nhat|khoan chi gan day|khoan thu gan day)\b/.test(text) ||
    (/\b(chi|thu|tieu)\b/.test(text) && /\b(bao nhieu|tong|nhieu nhat)\b/.test(text)) ||
    /\b(so du|bao nhieu tien|con bao nhieu|con du|con lai)\b/.test(text) ||
    /\b(tong cong bao nhieu tien|so du tung vi|thang nay|thang truoc|tuan nay|tuan truoc|hom nay|hom qua|chi nhieu nhat|tieu nhieu nhat|ngay nao.*nhieu nhat|con du bao nhieu|so sanh thu nhap va chi tieu)\b/.test(
      text,
    ) ||
    (/\b(d[ua]a tren|theo)\b/.test(text) &&
      /\b(giao dich|chi tieu|thu nhap|du lieu)\b/.test(text))
  );
}

function isListingRequest(text) {
  return (
    /\b(liet ke|liet kê|danh sach|danh sánh|những gì|nhung gi|cho xem|hiển thị|hien thi|tất cả|tat ca|chi tiet|chi tiết)\b/.test(text) ||
    /\b(giao dich|giao dịch)\b/.test(text)
  );
}

function asksSavingAdvice(text) {
  return (
    /\b(loi khuyen|nen lam gi|goi y|lam sao de|nen tiet kiem|tu van|toi uu|cat giam|giam bot|nen giam|giam khoan)\b/.test(
      text,
    ) && /\b(tiet kiem|chi tieu|chi|khoan)\b/.test(text)
  );
}

export function planFinanceQuery(question) {
  const text = normalizeQuestion(question).trim();
  const asksComparison = /\b(so sanh|so voi|khac gi|chenh lech)\b/.test(text);
  const asksTopDay =
    /\b(ngay nao|ngay co muc chi|ngay chi nhieu|ngay tieu nhieu)\b/.test(text) &&
    /\b(nhieu(?:\s+\w+){0,2}\s+nhat|cao nhat|lon nhat)\b/.test(text);
  const asksForecast =
    /\b(du bao so du|du doan so du|du bao cuoi thang|du doan cuoi thang|cuoi thang con|het thang con|tiep tuc chi|neu tiep tuc|con bao nhieu cuoi)\b/.test(text);
  const asksTransactions =
    isListingRequest(text) ||
    /\b(hom nay.*(chi|tieu|thu)|hom qua.*(chi|tieu|thu)|ngay\s+\d{1,2}[\/-]\d{1,2}[\/-]\d{4}.*(chi|tieu|thu)|2026-\d{1,2}-\d{1,2}.*(chi|tieu|thu)|thang\s+\d{1,2}.*(giao dich|nhung gi|danh sach))\b/.test(text);
  const asksNet = /\b(con du|con lai|sau khi tru chi)\b/.test(text);
  const asksBalance =
    !asksNet &&
    /\b(so du|con bao nhieu|tong cong bao nhieu tien)\b/.test(text);
  const asksWallets =
    asksBalance && /\b(tung vi|moi vi|cac vi|vi nao)\b/.test(text);
  const asksIncome =
    /\b(tong thu|thu nhap|tien thu|khoan thu|thu bao nhieu)\b/.test(text);
  const asksExpense =
    /\b(tong chi|chi tieu|tien chi|khoan chi|da chi|chi bao nhieu|tieu bao nhieu|da tieu|chi nhieu|tieu nhieu)\b/.test(
      text,
    ) ||
    (/\b(chi|tieu)\b/.test(text) && /\b(bao nhieu|tong cong|tong|nhieu nhat)\b/.test(text));
  const asksTopCategory =
    /\b(nhieu nhat|cao nhat|lon nhat|top)\b/.test(text) &&
    /\b(danh muc|chi|tieu)\b/.test(text);
  const asksCategory =
    /\b(danh muc|khoan chi|chi cho|tieu cho)\b/.test(text) &&
    !asksTopCategory;
  const asksBudget = /\b(ngan sach|han muc|vuot muc)\b/.test(text);
  const asksRecentTransactions =
    asksTransactions &&
    !/\b(bao nhieu|tong so|so luong)\b/.test(text);
  const asksDaily = /\b(theo ngay|tung ngay|moi ngay)\b/.test(text);
  const savingAdvice = asksSavingAdvice(text);
  const asksSavingRate =
    /\b(ty le tiet kiem|tiet kiem duoc bao nhieu|phan tram tiet kiem)\b/.test(
      text,
    );
  const metrics =
    asksComparison ||
    asksForecast ||
    asksTransactions ||
    asksNet ||
    asksBalance ||
    asksIncome ||
    asksExpense ||
    asksTopCategory ||
    asksCategory ||
    asksBudget ||
    asksRecentTransactions ||
    asksDaily ||
    asksSavingRate ||
    savingAdvice ||
    asksTopDay;

  if (!metrics) return { intent: "clarify", tools: [] };

  const tools = new Set();
  if (asksForecast) {
    tools.add("balances");
    tools.add("totals");
    tools.add("categories");
  }
  if (asksBalance) tools.add("balances");
  if (
    asksIncome ||
    (asksExpense &&
      !asksTopDay &&
      !asksTopCategory &&
      !asksCategory) ||
    (asksExpense && asksTransactions) ||
    asksNet ||
    asksComparison ||
    asksSavingRate ||
    savingAdvice
  )
    tools.add("totals");
  if (
    asksTopCategory ||
    asksCategory ||
    savingAdvice ||
    (asksExpense && asksTransactions)
  )
    tools.add("categories");
  if (asksTopDay) tools.add("daily");
  if (asksBudget || savingAdvice) tools.add("budgets");
  if (asksRecentTransactions) tools.add("transactions");
  if (asksDaily) tools.add("daily");
  if (asksComparison) tools.add("comparison");

  return {
    intent: asksForecast
      ? "forecast"
      : savingAdvice
      ? "saving_advice"
      : asksComparison
        ? "comparison"
        : asksTopDay
          ? "top_day"
        : asksBalance
          ? "balance"
          : asksRecentTransactions
            ? "transactions"
            : asksBudget
              ? "budget"
              : asksTopCategory
                ? "top_category"
                : asksCategory
                  ? "category"
                  : asksDaily
                    ? "daily"
                    : asksIncome && asksExpense
                      ? "income_expense"
                      : asksIncome
                        ? "income"
                        : asksExpense
                          ? "expense"
                          : asksNet
                            ? "net"
                            : asksSavingRate
                              ? "saving_rate"
                              : "clarify",
    tools: [...tools],
  };
}

function dateString(year, month, day) {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isValidDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    year >= 1000 &&
    year < 9999 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function normalizeExplicitDate(value, defaultYear) {
  const named = /^(\d{1,2})\s+thang\s+(\d{1,2})(?:\s+nam\s+(\d{4}))?$/.exec(value);
  if (named) {
    const [, day, month, year] = named;
    return dateString(Number(year || defaultYear), Number(month), Number(day));
  }
  const ddmmyyyy = /^(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{4}))?$/.exec(value);
  if (ddmmyyyy) {
    const [, day, month, year] = ddmmyyyy;
    return dateString(Number(year || defaultYear), Number(month), Number(day));
  }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (iso) {
    const [, year, month, day] = iso;
    return dateString(Number(year), Number(month), Number(day));
  }
  return value;
}

const DATE_TOKEN =
  String.raw`(?:\d{1,2}\s+thang\s+\d{1,2}(?:\s+nam\s+\d{4})?|\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?|\d{4}-\d{1,2}-\d{1,2})`;

function periodForDateRange(start, end, type, label) {
  if (!isValidDate(start) || !isValidDate(end) || start > end)
    return { error: "Khoảng ngày không hợp lệ. Hãy kiểm tra lại ngày bắt đầu và kết thúc." };
  const next = addDays(end, 1);
  const days =
    (Date.parse(`${next}T00:00:00Z`) -
      Date.parse(`${start}T00:00:00Z`)) /
    86_400_000;
  if (days > 366)
    return { error: "Khoảng ngày tối đa là 366 ngày." };
  return {
    type,
    label,
    first: `${start} 00:00:00`,
    next: `${next} 00:00:00`,
    previous: null,
  };
}

function addDays(value, count) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + count));
  return dateString(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
  );
}

function vietnamDate(now) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]));
}

export function resolveFinancePeriod(question, now = new Date()) {
  const text = normalizeQuestion(question);
  const localDate = vietnamDate(now);
  const today = `${localDate.year}-${localDate.month}-${localDate.day}`;

  if (/\b(mot ngay bat ky|ngay bat ky|mot ngay nao do)\b/.test(text))
    return { error: "Bạn muốn tra cứu chi tiêu của ngày nào?" };

  const rangeMatch = text.match(
    new RegExp(
      `tu\\s+(?:ngay\\s+)?(${DATE_TOKEN})\\s+den\\s+(?:ngay\\s+)?(${DATE_TOKEN})`,
    ),
  );
  if (rangeMatch) {
    const [, rawStart, rawEnd] = rangeMatch;
    const start = normalizeExplicitDate(rawStart, Number(localDate.year));
    const end = normalizeExplicitDate(rawEnd, Number(localDate.year));
    return periodForDateRange(
      start,
      end,
      "range",
      `từ ${start} đến ${end}`,
    );
  }

  let day = null;
  const explicitDay =
    text.match(new RegExp(`ngay\\s+(${DATE_TOKEN})`)) ||
    text.match(/\b(\d{1,2}[/-]\d{1,2}[/-]\d{4})\b/) ||
    text.match(/\b(20\d{2}-\d{1,2}-\d{1,2})\b/);
  if (explicitDay) {
    day = normalizeExplicitDate(explicitDay[1], Number(localDate.year));
    if (!isValidDate(day))
      return { error: "Ngày không hợp lệ. Hãy dùng dạng DD/MM/YYYY hoặc YYYY-MM-DD." };
  } else if (/\bhom qua\b/.test(text)) {
    day = addDays(today, -1);
  } else if (/\bhom nay\b/.test(text)) {
    day = today;
  }
  if (day) {
    return periodForDateRange(day, day, "day", `ngày ${day}`);
  }

  if (/\b(tuan nay|tuan truoc)\b/.test(text)) {
    const date = new Date(`${today}T00:00:00Z`);
    const mondayOffset = (date.getUTCDay() + 6) % 7;
    const thisMonday = addDays(today, -mondayOffset);
    const previousMonday = addDays(thisMonday, -7);
    const start = /\btuan truoc\b/.test(text) ? previousMonday : thisMonday;
    const end = addDays(start, 6);
    return periodForDateRange(
      start,
      end,
      "week",
      `tuần từ ${start} đến ${end}`,
    );
  }

  if (
    /\bngay\s+\d{1,2}\b/.test(text) &&
    !/\b(thang|nam|tuan|hom nay|hom qua)\b/.test(text)
  )
    return { error: "Bạn muốn hỏi ngày này của tháng và năm nào?" };

  let year = Number(localDate.year);
  let month = Number(localDate.month);
  const explicitYearMonth = text.match(/(\d{4})-(\d{1,2})/);
  const explicitMonthYear = text.match(
    /thang\s+(\d{1,2})(?:\s*(?:\/|-)\s*(\d{4})|\s+nam\s+(\d{4}))/,
  );
  if (explicitYearMonth) {
    year = Number(explicitYearMonth[1]);
    month = Number(explicitYearMonth[2]);
  } else if (explicitMonthYear) {
    month = Number(explicitMonthYear[1]);
    year = Number(explicitMonthYear[2] || explicitMonthYear[3]);
  } else {
    const monthMatch = text.match(/thang\s+(\d{1,2})/);
    if (monthMatch) month = Number(monthMatch[1]);
    else if (/\bthang nay\b/.test(text)) {
      month = Number(localDate.month);
      year = Number(localDate.year);
    } else if (/\bthang truoc\b/.test(text)) {
      month -= 1;
      if (month === 0) {
        month = 12;
        year -= 1;
      }
    }
  }
  if (
    /\bngay nao\b/.test(text) &&
    /\b(nhieu(?:\s+\w+){0,2}\s+nhat|cao nhat|lon nhat)\b/.test(text) &&
    !/\b(thang|tuan|hom nay|hom qua|nam)\b/.test(text)
  ) {
    return {
      type: "all",
      label: "toàn bộ thời gian",
      first: "1000-01-01 00:00:00",
      next: "9999-12-31 23:59:59.999999",
      previous: null,
    };
  }
  if (!Number.isInteger(year) || year < 1000 || year >= 9999)
    return { error: "Năm không hợp lệ." };
  if (!Number.isInteger(month) || month < 1 || month > 12)
    return { error: "Tháng không hợp lệ." };

  const firstDate = dateString(year, month, 1);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const nextDate = dateString(nextYear, nextMonth, 1);
  const previousMonth = month === 1 ? 12 : month - 1;
  const previousYear = month === 1 ? year - 1 : year;
  const previousDate = dateString(previousYear, previousMonth, 1);
  const followingPrevious = firstDate;

  return {
    type: "month",
    month: `${year}-${String(month).padStart(2, "0")}`,
    label: `tháng ${year}-${String(month).padStart(2, "0")}`,
    first: `${firstDate} 00:00:00`,
    next: `${nextDate} 00:00:00`,
    previous: {
      first: `${previousDate} 00:00:00`,
      next: `${followingPrevious} 00:00:00`,
      label: `tháng ${previousYear}-${String(previousMonth).padStart(2, "0")}`,
    },
  };
}

function explicitMonthPeriod(year, month) {
  const first = dateString(year, month, 1);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return {
    type: "month",
    month: `${year}-${String(month).padStart(2, "0")}`,
    label: `tháng ${year}-${String(month).padStart(2, "0")}`,
    first: `${first} 00:00:00`,
    next: `${dateString(nextYear, nextMonth, 1)} 00:00:00`,
  };
}

function comparisonPeriods(question, period, now) {
  const text = normalizeQuestion(question);
  const dateRanges = [
    ...text.matchAll(
      new RegExp(
        `tu\\s+(?:ngay\\s+)?(${DATE_TOKEN})\\s+den\\s+(?:ngay\\s+)?(${DATE_TOKEN})`,
        "g",
      ),
    ),
  ];
  if (dateRanges.length > 1) {
    const defaultYear = Number(vietnamDate(now).year);
    return dateRanges.slice(0, 2).map(([, rawStart, rawEnd]) => {
      const start = normalizeExplicitDate(rawStart, defaultYear);
      const end = normalizeExplicitDate(rawEnd, defaultYear);
      if (!isValidDate(start) || !isValidDate(end) || start > end)
        return { error: "Khoảng ngày so sánh không hợp lệ." };
      const next = addDays(end, 1);
      const days =
        (Date.parse(`${next}T00:00:00Z`) -
          Date.parse(`${start}T00:00:00Z`)) /
        86_400_000;
      if (days > 366)
        return { error: "Mỗi khoảng so sánh tối đa là 366 ngày." };
      return {
        type: "range",
        label: `từ ${start} đến ${end}`,
        first: `${start} 00:00:00`,
        next: `${next} 00:00:00`,
      };
    });
  }

  const monthMatches = [
    ...text.matchAll(
      /\bthang\s+(\d{1,2})(?:\s*(?:\/|-)\s*(\d{4})|\s+nam\s+(\d{4}))?/g,
    ),
  ];
  if (monthMatches.length > 1) {
    const localDate = vietnamDate(now);
    let fallbackYear = Number(localDate.year);
    return monthMatches.slice(0, 2).map(([, monthText, slashYear, namedYear]) => {
      const month = Number(monthText);
      const explicitYear = slashYear || namedYear;
      const year = explicitYear ? Number(explicitYear) : fallbackYear;
      if (month < 1 || month > 12 || year < 1000 || year >= 9999)
        return { error: "Tháng so sánh không hợp lệ." };
      fallbackYear = year;
      return explicitMonthPeriod(year, month);
    });
  }

  if (period.previous) return [period, period.previous];
  return null;
}

const BALANCES_QUERY = `SELECT w.id,w.name,w.currency,
    w.initial_balance + COALESCE(t.income,0) - COALESCE(t.expense,0)
      + COALESCE(incoming.amount,0) - COALESCE(outgoing.amount,0) AS balance
  FROM wallets w
  LEFT JOIN (
    SELECT wallet_id,currency,
      SUM(CASE WHEN type='income' THEN amount ELSE 0 END) AS income,
      SUM(CASE WHEN type='expense' THEN amount ELSE 0 END) AS expense
    FROM transactions
    WHERE user_id=? AND type IN ('income','expense')
    GROUP BY wallet_id,currency
  ) t ON t.wallet_id=w.id AND t.currency=w.currency
  LEFT JOIN (
    SELECT to_wallet_id,SUM(to_amount) AS amount
    FROM wallet_transfers WHERE user_id=? GROUP BY to_wallet_id
  ) incoming ON incoming.to_wallet_id=w.id
  LEFT JOIN (
    SELECT from_wallet_id,SUM(from_amount) AS amount
    FROM wallet_transfers WHERE user_id=? GROUP BY from_wallet_id
  ) outgoing ON outgoing.from_wallet_id=w.id
  WHERE w.user_id=?
  ORDER BY w.currency,w.name,w.id`;

const TOTALS_QUERY = `SELECT currency,
    SUM(CASE WHEN type='income' THEN amount ELSE 0 END) AS income,
    SUM(CASE WHEN type='expense' THEN amount ELSE 0 END) AS expense,
    COUNT(*) AS transaction_count,
    COUNT(CASE WHEN type='income' THEN 1 END) AS income_transaction_count,
    COUNT(CASE WHEN type='expense' THEN 1 END) AS expense_transaction_count
  FROM transactions
  WHERE user_id=? AND type IN ('income','expense')
    AND transaction_date>=? AND transaction_date<?
  GROUP BY currency ORDER BY currency`;

const CATEGORIES_QUERY = `SELECT t.currency,t.category_id,
    COALESCE(c.name,'Chưa phân loại') AS name,SUM(t.amount) AS amount
  FROM transactions t
  LEFT JOIN categories c ON c.id=t.category_id
    AND (c.user_id=t.user_id OR (c.user_id IS NULL AND c.is_default=TRUE))
  WHERE t.user_id=? AND t.type='expense'
    AND t.transaction_date>=? AND t.transaction_date<?
  GROUP BY t.currency,t.category_id,c.name
  ORDER BY t.currency,SUM(t.amount) DESC`;

const DAILY_QUERY = `SELECT DATE_FORMAT(transaction_date,'%Y-%m-%d') AS day,
    currency,
    SUM(CASE WHEN type='income' THEN amount ELSE 0 END) AS income,
    SUM(CASE WHEN type='expense' THEN amount ELSE 0 END) AS expense
  FROM transactions
  WHERE user_id=? AND type IN ('income','expense')
    AND transaction_date>=? AND transaction_date<?
  GROUP BY DATE(transaction_date),currency
  ORDER BY day,currency`;

const BUDGETS_QUERY = `SELECT b.id,b.currency,b.limit_amount,b.warning_percent,
    c.name AS category_name,COALESCE(SUM(t.amount),0) AS spent
  FROM budgets b
  JOIN categories c ON c.id=b.category_id
    AND (c.user_id=b.user_id OR (c.user_id IS NULL AND c.is_default=TRUE))
  LEFT JOIN transactions t ON t.user_id=b.user_id
    AND t.category_id=b.category_id AND t.currency=b.currency
    AND t.type='expense'
    AND t.transaction_date>=b.month
    AND t.transaction_date<DATE_ADD(b.month,INTERVAL 1 MONTH)
  WHERE b.user_id=? AND b.month=?
  GROUP BY b.id,b.currency,b.limit_amount,b.warning_percent,c.name
  ORDER BY c.name,b.currency`;

const RECENT_TRANSACTIONS_QUERY = `SELECT t.type,t.amount,t.currency,
    DATE_FORMAT(t.transaction_date,'%Y-%m-%d') AS date,
    DATE_FORMAT(t.transaction_date,'%H:%i:%s') AS time,
    COALESCE(c.name,'Chưa phân loại') AS category,w.name AS wallet,t.note
  FROM transactions t
  JOIN wallets w ON w.id=t.wallet_id AND w.user_id=t.user_id
  LEFT JOIN categories c ON c.id=t.category_id
    AND (c.user_id=t.user_id OR (c.user_id IS NULL AND c.is_default=TRUE))
  WHERE t.user_id=? AND t.type IN ('income','expense')
  ORDER BY t.transaction_date DESC,t.id DESC
  LIMIT 10`;

const RECENT_PERIOD_TRANSACTIONS_QUERY = `SELECT t.type,t.amount,t.currency,
    DATE_FORMAT(t.transaction_date,'%Y-%m-%d') AS date,
    DATE_FORMAT(t.transaction_date,'%H:%i:%s') AS time,
    COALESCE(c.name,'Chưa phân loại') AS category,w.name AS wallet,t.note
  FROM transactions t
  JOIN wallets w ON w.id=t.wallet_id AND w.user_id=t.user_id
  LEFT JOIN categories c ON c.id=t.category_id
    AND (c.user_id=t.user_id OR (c.user_id IS NULL AND c.is_default=TRUE))
  WHERE t.user_id=? AND t.type IN ('income','expense')
    AND t.transaction_date>=? AND t.transaction_date<?
  ORDER BY t.transaction_date DESC,t.id DESC
  LIMIT 100`;

const EXPENSE_PERIOD_TRANSACTIONS_QUERY = `SELECT t.type,t.amount,t.currency,
    DATE_FORMAT(t.transaction_date,'%Y-%m-%d') AS date,
    DATE_FORMAT(t.transaction_date,'%H:%i:%s') AS time,
    COALESCE(c.name,'Chưa phân loại') AS category,w.name AS wallet,t.note
  FROM transactions t
  JOIN wallets w ON w.id=t.wallet_id AND w.user_id=t.user_id
  LEFT JOIN categories c ON c.id=t.category_id
    AND (c.user_id=t.user_id OR (c.user_id IS NULL AND c.is_default=TRUE))
  WHERE t.user_id=? AND t.type='expense'
    AND t.transaction_date>=? AND t.transaction_date<?
  ORDER BY t.transaction_date DESC,t.id DESC
  LIMIT 100`;

const INCOME_PERIOD_TRANSACTIONS_QUERY = `SELECT t.type,t.amount,t.currency,
    DATE_FORMAT(t.transaction_date,'%Y-%m-%d') AS date,
    DATE_FORMAT(t.transaction_date,'%H:%i:%s') AS time,
    COALESCE(c.name,'Chưa phân loại') AS category,w.name AS wallet,t.note
  FROM transactions t
  JOIN wallets w ON w.id=t.wallet_id AND w.user_id=t.user_id
  LEFT JOIN categories c ON c.id=t.category_id
    AND (c.user_id=t.user_id OR (c.user_id IS NULL AND c.is_default=TRUE))
  WHERE t.user_id=? AND t.type='income'
    AND t.transaction_date>=? AND t.transaction_date<?
  ORDER BY t.transaction_date DESC,t.id DESC
  LIMIT 100`;

function signedCents(value) {
  return centsFromDb(value);
}

export async function getPersonalFinanceSummary(
  userId,
  question,
  { now = new Date(), query = pool.query.bind(pool) } = {},
) {
  const plan = planFinanceQuery(question);
  if (plan.intent === "clarify")
    return {
      intent: plan.intent,
      tools: plan.tools,
      period: null,
      wallets: [],
      balances: [],
      totals: [],
      topCategories: [],
      categorySpending: [],
      comparison: [],
      daily: [],
      budgets: [],
      transactions: [],
      savingRates: [],
      forecast: [],
    };

  const period = resolveFinancePeriod(question, now);
  if (period.error) return period;

  const tools = new Set(plan.tools);
  const normalizedText = normalizeQuestion(question);
  const asksDailyExpense =
    period.type === "day" &&
    /\b(chi|tieu)\b/.test(normalizedText) &&
    !/\b(thu|nhan)\b/.test(normalizedText);
  if (asksDailyExpense) tools.add("categories");
  const comparedPeriods = tools.has("comparison")
    ? comparisonPeriods(question, period, now)
    : null;
  const invalidComparedPeriod = comparedPeriods?.find((range) => range.error);
  if (invalidComparedPeriod) return invalidComparedPeriod;
  const queryPeriod =
    comparedPeriods?.length === 2 ? comparedPeriods[0] : period;
  const currentParams = [userId, queryPeriod.first, queryPeriod.next];
  const data = {
    wallets: [],
    balances: [],
    totals: [],
    topCategories: [],
    categorySpending: [],
    comparison: [],
    daily: [],
    budgets: [],
    transactions: [],
    savingRates: [],
  };
  const operations = [];
  let previousTotals = [];
  const requestRows = (key, sql, params, transform) => {
    operations.push(
      query(sql, params).then(([rows]) => {
        data[key] = transform(rows);
      }),
    );
  };

  if (tools.has("balances")) {
    requestRows(
      "wallets",
      BALANCES_QUERY,
      [userId, userId, userId, userId],
      (rows) =>
        rows.map((row) => ({
          name: row.name,
          currency: row.currency,
          balance: fromCents(signedCents(row.balance)),
        })),
    );
  }
  if (tools.has("totals")) {
    requestRows("totals", TOTALS_QUERY, currentParams, (rows) =>
      rows.map((row) => {
        const income = centsFromDb(row.income);
        const expense = centsFromDb(row.expense);
        return {
          currency: row.currency,
          income: fromCents(income),
          expense: fromCents(expense),
          net: fromCents(income - expense),
          transactionCount: Number(row.transaction_count),
          incomeTransactionCount: Number(row.income_transaction_count || 0),
          expenseTransactionCount: Number(row.expense_transaction_count || 0),
        };
      }),
    );
  }
  if (tools.has("categories")) {
    requestRows("categorySpending", CATEGORIES_QUERY, currentParams, (rows) =>
      rows.map((row) => ({
        currency: row.currency,
        categoryId: String(row.category_id ?? ""),
        name: row.name,
        amount: fromCents(centsFromDb(row.amount)),
      })),
    );
  }
  if (tools.has("daily")) {
    requestRows("daily", DAILY_QUERY, currentParams, (rows) =>
      rows.map((row) => ({
        day: row.day,
        currency: row.currency,
        income: fromCents(centsFromDb(row.income)),
        expense: fromCents(centsFromDb(row.expense)),
      })),
    );
  }
  if (tools.has("budgets")) {
    requestRows(
      "budgets",
      BUDGETS_QUERY,
      [userId, `${queryPeriod.first.slice(0, 7)}-01`],
      (rows) =>
        rows.map((row) => {
          const limit = centsFromDb(row.limit_amount);
          const spent = centsFromDb(row.spent);
          return {
            category: row.category_name,
            currency: row.currency,
            limit: fromCents(limit),
            spent: fromCents(spent),
            warningPercent: Number(row.warning_percent),
            usedPercent: limit > 0n ? percent(spent, limit) : 0,
          };
        }),
    );
  }
  if (tools.has("transactions")) {
    const normalizedText = normalizeQuestion(question);
    const asksExpenseOnly = /\b(tong chi|chi tieu|tien chi|khoan chi|da chi|chi bao nhieu|tieu bao nhieu|da tieu|da tiêu|chi nhung gi|chi những gì)\b/.test(normalizedText);
    const asksIncomeOnly = /\b(tong thu|thu nhap|tien thu|khoan thu|thu bao nhieu|thu nhung gi|thu những gì)\b/.test(normalizedText);
    const hasPeriod =
      /\b(thang nay|thang truoc|thang\s+\d|tuan nay|tuan truoc|hom nay|hom qua|tu\s+ngay|ngay\s+\d|20\d{2}-\d{1,2})\b/.test(normalizedText) ||
      Boolean(
        normalizedText.match(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?\b/) ||
          normalizedText.match(/\b\d{1,2}\s+thang\s+\d{1,2}\b/),
      );
    const transactionSql = asksExpenseOnly
      ? EXPENSE_PERIOD_TRANSACTIONS_QUERY
      : asksIncomeOnly
        ? INCOME_PERIOD_TRANSACTIONS_QUERY
        : RECENT_PERIOD_TRANSACTIONS_QUERY;
    requestRows(
      "transactions",
      hasPeriod ? transactionSql : RECENT_TRANSACTIONS_QUERY,
      hasPeriod ? currentParams : [userId],
      (rows) =>
        rows.map((row) => ({
          type: row.type,
          amount: fromCents(centsFromDb(row.amount)),
          currency: row.currency,
          date: row.date,
          time: row.time || "",
          category: row.category,
          wallet: row.wallet,
          note: row.note || "",
        })),
    );
  }
  if (tools.has("comparison") && comparedPeriods?.length === 2) {
    operations.push(
      query(TOTALS_QUERY, [
        userId,
        comparedPeriods[1].first,
        comparedPeriods[1].next,
      ]).then(([rows]) => {
        previousTotals = rows;
      }),
    );
  }

  await Promise.all(operations);

  if (tools.has("balances")) {
    const balancesByCurrency = new Map();
    for (const wallet of data.wallets) {
      const cents = signedCents(wallet.balance);
      balancesByCurrency.set(
        wallet.currency,
        (balancesByCurrency.get(wallet.currency) || 0n) + cents,
      );
    }
    data.balances = [...balancesByCurrency]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([currency, amount]) => ({ currency, amount: fromCents(amount) }));
  }

  if (tools.has("categories")) {
    const topByCurrency = new Map();
    for (const category of data.categorySpending) {
      if (!topByCurrency.has(category.currency))
        topByCurrency.set(category.currency, category);
    }
    data.topCategories = [...topByCurrency.values()];
  }

  if (tools.has("comparison") && comparedPeriods?.length === 2) {
    const currencies = new Set([
      ...data.totals.map((row) => row.currency),
      ...previousTotals.map((row) => row.currency),
    ]);
    data.comparison = [...currencies].sort().map((currency) => {
      const current = data.totals.find((row) => row.currency === currency) || {};
      const previous =
        previousTotals.find((row) => row.currency === currency) || {};
      const currentIncome = centsFromDb(current.income);
      const currentExpense = centsFromDb(current.expense);
      const previousIncome = centsFromDb(previous.income);
      const previousExpense = centsFromDb(previous.expense);
      return {
        currency,
        currentIncome: fromCents(currentIncome),
        previousIncome: fromCents(previousIncome),
        incomeDelta: fromCents(currentIncome - previousIncome),
        currentExpense: fromCents(currentExpense),
        previousExpense: fromCents(previousExpense),
        expenseDelta: fromCents(currentExpense - previousExpense),
      };
    });
  }

  if (tools.has("totals")) {
    data.savingRates = data.totals.map(({ currency, income, net }) => ({
      currency,
      percent:
        centsFromDb(income) > 0n
          ? percent(centsFromDb(net), centsFromDb(income))
          : null,
    }));
  }

  if (tools.has("balances") && tools.has("totals") && plan.intent === "forecast") {
    const localDate = vietnamDate(now);
    const currentMonth = `${localDate.year}-${localDate.month}`;
    if (queryPeriod.type === "month" && queryPeriod.month === currentMonth) {
      const year = Number(localDate.year);
      const month = Number(localDate.month);
      const elapsedDays = Number(localDate.day);
      const nextMonth = month === 12 ? 1 : month + 1;
      const nextYear = month === 12 ? year + 1 : year;
      const monthEnd = new Date(Date.UTC(nextYear, nextMonth - 1, 0)).getUTCDate();
      const remainingDays = Math.max(0, monthEnd - elapsedDays);
      data.forecast = data.totals.map((row) => {
        const expense = centsFromDb(row.expense);
        const income = centsFromDb(row.income);
        const averagePerDay = elapsedDays > 0 ? expense / BigInt(elapsedDays) : 0n;
        const balanceRow = data.balances.find((item) => item.currency === row.currency);
        const balance = balanceRow ? centsFromDb(balanceRow.amount) : 0n;
        const projectedExpense = averagePerDay * BigInt(remainingDays);
        const projectedBalance = balance - projectedExpense;
        const categoryBreakdown = data.categorySpending
          .filter((category) => category.currency === row.currency)
          .map((category) => {
            const categoryAmount = centsFromDb(category.amount);
            const share = expense > 0n ? percent(categoryAmount, expense) : 0;
            return {
              name: category.name,
              actualExpense: category.amount,
              share,
            };
          });
        const sufficient = elapsedDays >= 7 && expense > 0n && categoryBreakdown.length > 0;
        const confidence = !sufficient
          ? "không đủ tin cậy"
          : elapsedDays >= 10
            ? "trung bình"
            : "thấp";
        return {
          currency: row.currency,
          balance: fromCents(balance),
          income: fromCents(income),
          expense: fromCents(expense),
          projectedExpense: fromCents(expense + projectedExpense),
          averagePerDay: fromCents(averagePerDay),
          elapsedDays,
          remainingDays,
          projectedBalance: fromCents(projectedBalance),
          confidence,
          sufficient,
          categoryBreakdown,
        };
      });
    }
  }

  return {
    intent: plan.intent,
    tools: plan.tools,
    period: queryPeriod,
    comparisonPeriods: comparedPeriods,
    ...data,
    hasTransactions: data.totals.length > 0,
    transactionCount: data.totals.reduce(
      (sum, row) => sum + Number(row.transactionCount || 0),
      0,
    ),
  };
}

function formatMoney(value, currency) {
  const cents = signedCents(value);
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  const whole = absolute / 100n;
  const fraction = String(absolute % 100n).padStart(2, "0").replace(/0+$/, "");
  const wholeText = new Intl.NumberFormat("vi-VN").format(whole);
  const number = `${negative ? "-" : ""}${wholeText}${fraction ? `,${fraction}` : ""}`;
  return currency === "VND" ? `${number} ₫` : `${number} ${currency}`;
}

function formatSignedMoney(value, currency) {
  const amount = signedCents(value);
  return `${amount > 0n ? "tăng " : amount < 0n ? "giảm " : "không đổi "}${formatMoney(fromCents(amount < 0n ? -amount : amount), currency)}`;
}

function wantsSavingAdvice(question) {
  return asksSavingAdvice(normalizeQuestion(question));
}

export function buildPersonalFinanceAnswer(summary, question = "") {
  if (summary?.error) return summary.error;
  if (summary?.intent === "clarify" || !summary?.period)
    return "Bạn muốn xem số dư, thu nhập, chi tiêu, giao dịch hay ngân sách nào?";
  const text = normalizeQuestion(question);
  const period = summary.period.label;
  const currencies = (rows) =>
    rows.map(({ currency, amount }) => `${formatMoney(amount, currency)}`).join("; ");
  const currentTotals = (field) =>
    summary.totals
      .filter((row) => row[field] !== undefined)
      .map((row) => ({
        currency: row.currency,
        amount: row[field],
      }));

  if (/\b(du bao so du|du doan so du|du bao cuoi thang|du doan cuoi thang|cuoi thang con|het thang con|tiep tuc chi|neu tiep tuc|con bao nhieu cuoi)\b/.test(text)) {
    if (!summary.forecast?.length)
      return "Chưa đủ dữ liệu trong tháng hiện tại để dự báo số dư cuối tháng.";
    return summary.forecast.map((row) => {
      const categories = row.categoryBreakdown?.length
        ? ` Tỷ trọng chi thực tế theo danh mục: ${row.categoryBreakdown
            .map((category) => `${category.name} ${category.share}% (${formatMoney(category.actualExpense, row.currency)})`)
            .join(", ")}.`
        : "";
      if (!row.sufficient)
        return `${row.currency}: dữ liệu thực tế là số dư ${formatMoney(row.balance, row.currency)}, chi đã qua ${formatMoney(row.expense, row.currency)}, đã qua ${row.elapsedDays} ngày, còn ${row.remainingDays} ngày. Chưa đủ dữ liệu để dự báo đáng tin cậy; cần ít nhất 7 ngày quan sát và dữ liệu chi theo danh mục.${categories}`;
      return `${row.currency}: số liệu thực tế - số dư hiện tại ${formatMoney(row.balance, row.currency)}, thu tháng này ${formatMoney(row.income, row.currency)}, chi đã qua ${formatMoney(row.expense, row.currency)}, chi trung bình ${formatMoney(row.averagePerDay, row.currency)}/ngày trong ${row.elapsedDays} ngày. Số liệu dự báo - tổng chi cuối tháng khoảng ${formatMoney(row.projectedExpense, row.currency)}, số dư cuối tháng khoảng ${formatMoney(row.projectedBalance, row.currency)} sau ${row.remainingDays} ngày còn lại. Giả định: mức chi mỗi ngày tiếp tục như hiện tại; độ tin cậy ${row.confidence}.${categories}`;
    }).join(" ");
  }

  if (/\b(so sanh|so voi|khac gi|chenh lech)\b/.test(text)) {
    if (!summary.comparison.length)
      return "Chưa có đủ dữ liệu để so sánh hai kỳ.";
    const [currentPeriod, previousPeriod] = summary.comparisonPeriods || [
      summary.period,
      summary.period.previous,
    ];
    return summary.comparison
      .map(
        ({
          currency,
          currentIncome,
          previousIncome,
          incomeDelta,
          currentExpense,
          previousExpense,
          expenseDelta,
        }) => {
          const incomePercent =
            centsFromDb(previousIncome) === 0n
              ? null
              : percent(centsFromDb(incomeDelta), centsFromDb(previousIncome));
          const expensePercent =
            centsFromDb(previousExpense) === 0n
              ? null
              : percent(centsFromDb(expenseDelta), centsFromDb(previousExpense));
          const incomeChange = incomePercent === null
            ? "không có dữ liệu kỳ trước"
            : `${incomePercent > 0 ? "tăng" : incomePercent < 0 ? "giảm" : "không đổi"} ${Math.abs(incomePercent)}%`;
          const expenseChange = expensePercent === null
            ? "không có dữ liệu kỳ trước"
            : `${expensePercent > 0 ? "tăng" : expensePercent < 0 ? "giảm" : "không đổi"} ${Math.abs(expensePercent)}%`;
          return `${currency}: thu ${currentPeriod.label} ${formatMoney(currentIncome, currency)}, ${previousPeriod.label} ${formatMoney(previousIncome, currency)} (${formatSignedMoney(incomeDelta, currency)}, ${incomeChange}); chi ${currentPeriod.label} ${formatMoney(currentExpense, currency)}, ${previousPeriod.label} ${formatMoney(previousExpense, currency)} (${formatSignedMoney(expenseDelta, currency)}, ${expenseChange}).`;
        },
      )
      .join(" ");
  }

  if (/\b(con du|con lai|sau khi tru chi)\b/.test(text)) {
    const rows = summary.totals.filter((row) => row.net !== undefined);
    return rows.length
      ? `Còn lại trong ${period}: ${rows
          .map(({ currency, net }) => formatMoney(net, currency))
          .join("; ")}.`
      : `Chưa có đủ dữ liệu để tính số tiền còn lại trong ${period}.`;
  }

  if (/\b(so du|con bao nhieu|tong cong bao nhieu tien)\b/.test(text)) {
    if (/\b(tung vi|moi vi|cac vi|vi nao)\b/.test(text)) {
      if (!summary.wallets.length) return "Bạn chưa có ví nào.";
      return summary.wallets
        .map(
          ({ name, balance, currency }) =>
            `${name}: ${formatMoney(balance, currency)}.`,
        )
        .join(" ");
    }
    if (!summary.balances.length) return "Bạn chưa có ví nào để tính số dư.";
    return `Tổng số dư hiện tại: ${currencies(summary.balances)}.`;
  }

  if (/\b(ngan sach|han muc|vuot muc)\b/.test(text)) {
    const category = summary.budgets.find((budget) =>
      text.includes(normalizeQuestion(budget.category)),
    );
    const budgets = category ? [category] : summary.budgets;
    if (!budgets.length)
      return `Bạn chưa có ngân sách phù hợp trong ${period}.`;
    return budgets
      .map(
        ({ category: name, currency, spent, limit, usedPercent }) =>
          `${name}: đã chi ${formatMoney(spent, currency)} trên hạn mức ${formatMoney(limit, currency)} (${usedPercent}%).`,
      )
      .join(" ");
  }

  if (summary.intent === "transactions") {
    if (!summary.transactions.length)
      return /\b(chi|tieu)\b/.test(text)
        ? `Bạn không có giao dịch chi tiêu trong ${period}.`
        : `Bạn không có giao dịch thu hoặc chi trong ${period}.`;
    const expenseOnly = /\b(chi|tieu|tiêu)\b/.test(text);
    const incomeOnly = /\b(thu|nhận)\b/.test(text) && !expenseOnly;
    const selected = summary.transactions.filter((row) =>
      expenseOnly ? row.type === "expense" : incomeOnly ? row.type === "income" : true,
    );
    if (!selected.length)
      return expenseOnly
        ? `Bạn không có giao dịch chi tiêu trong ${period}.`
        : `Không tìm thấy giao dịch trong ${period}.`;
    const totalsByCurrency = new Map();
    const aggregateRows = summary.totals?.length
      ? summary.totals.map((row) => ({
          currency: row.currency,
          amount: row[expenseOnly ? "expense" : incomeOnly ? "income" : "net"],
          count:
            row[
              expenseOnly
                ? "expenseTransactionCount"
                : incomeOnly
                  ? "incomeTransactionCount"
                  : "transactionCount"
            ],
        }))
      : [];
    if (aggregateRows.length) {
      for (const row of aggregateRows) {
        if (row.count > 0 || centsFromDb(row.amount) > 0n)
          totalsByCurrency.set(row.currency, centsFromDb(row.amount));
      }
    } else {
      for (const row of selected) {
        totalsByCurrency.set(
          row.currency,
          (totalsByCurrency.get(row.currency) || 0n) +
            centsFromDb(row.amount),
        );
      }
    }
    const totalText = [...totalsByCurrency]
      .map(([currency, amount]) => formatMoney(fromCents(amount), currency))
      .join("; ");
    const label = expenseOnly ? "Tổng chi" : incomeOnly ? "Tổng thu" : "Tổng giao dịch";
    const hasAggregateCounts =
      aggregateRows.length &&
      aggregateRows.every((row) => row.count !== undefined);
    const count = hasAggregateCounts
      ? aggregateRows.reduce(
          (total, row) => total + Number(row.count || 0),
          0,
        )
      : selected.length;
    const list = selected
      .map(
        ({ type, amount, currency, date, time, category, wallet, note }) =>
          `${date}${time ? ` ${time}` : ""}: ${type === "income" ? "thu" : "chi"} ${formatMoney(amount, currency)} tại ${category}, ví ${wallet}${note ? ` (${note})` : ""}.`,
      )
      .join(" ");
    return `${label}: ${totalText || "0"}. Số lượng: ${count} giao dịch.\nDanh sách giao dịch (tối đa 100):\n${list}`;
  }

  if (summary.intent === "top_day") {
    if (!summary.daily?.length)
      return `Bạn không có giao dịch chi tiêu trong ${period}.`;
    const maximumByCurrency = new Map();
    for (const row of summary.daily) {
      const amount = centsFromDb(row.expense);
      const current = maximumByCurrency.get(row.currency);
      if (!current || amount > current.amount)
        maximumByCurrency.set(row.currency, {
          amount,
          days: [row.day],
        });
      else if (amount === current.amount)
        current.days.push(row.day);
    }
    const maxima = [...maximumByCurrency]
      .filter(([, value]) => value.amount > 0n)
      .map(([currency, value]) =>
        `${value.days.join(", ")}: ${formatMoney(fromCents(value.amount), currency)}`,
      );
    return maxima.length
      ? `Ngày chi tiêu nhiều nhất trong ${period}: ${maxima.join("; ")}.`
      : `Bạn không có giao dịch chi tiêu trong ${period}.`;
  }

  if (
    summary.period.type === "day" &&
    /\b(chi|tieu)\b/.test(text) &&
    !/\b(thu|nhan|danh muc|khoan chi|chi cho|tieu cho)\b/.test(text)
  ) {
    const expenseRows = summary.totals.filter(
      (row) =>
        Number(row.expenseTransactionCount || 0) > 0 ||
        centsFromDb(row.expense) > 0n,
    );
    if (!expenseRows.length)
      return `Bạn không có giao dịch chi tiêu trong ${period}.`;
    const spent = expenseRows.map(({ currency, expense }) => ({
      currency,
      amount: expense,
    }));
    const categories = summary.categorySpending || [];
    const detail = categories.length
      ? categories
          .map(
            ({ name, amount, currency }) =>
              `- ${name}: ${formatMoney(amount, currency)}`,
          )
          .join("\n")
      : "- Chưa phân loại: chưa có dữ liệu chi tiết.";
    const count = expenseRows.reduce(
      (total, row) => total + Number(row.expenseTransactionCount || 0),
      0,
    );
    return `${period}, bạn đã chi tổng cộng ${currencies(spent)}.\nChi tiết:\n${detail}\nTổng số giao dịch: ${count} giao dịch.`;
  }

  const matchedCategory = (summary.categorySpending || []).find((category) =>
    text.includes(normalizeQuestion(category.name)),
  );
  const asksCategory =
    /\b(danh muc|khoan chi|chi cho)\b/.test(text) &&
    !/\b(nhieu nhat|cao nhat|lon nhat|top)\b/.test(text);
  if ((matchedCategory || asksCategory) && !wantsSavingAdvice(question)) {
    const asksCategoryList =
      /\b(danh muc nao|nhung danh muc|cac danh muc|vao danh muc nao)\b/.test(
        text,
      );
    if (asksCategoryList) {
      if (!summary.categorySpending?.length)
        return `Bạn không có giao dịch chi tiêu trong ${period}.`;
      return `Chi tiêu theo danh mục trong ${period}: ${summary.categorySpending
        .map(
          ({ name, amount, currency }) =>
            `${name}: ${formatMoney(amount, currency)}`,
        )
        .join("; ")}.`;
    }
    if (!matchedCategory)
      return `Chưa có dữ liệu chi tiêu cho danh mục được hỏi trong ${period}.`;
    return `${matchedCategory.name} trong ${period}: ${formatMoney(matchedCategory.amount, matchedCategory.currency)}.`;
  }

  if (/\b(nhieu nhat|cao nhat|lon nhat|top)\b/.test(text) && /\b(danh muc|chi|tieu)\b/.test(text)) {
    if (!summary.topCategories.length)
      return `Chưa có khoản chi để xác định danh mục cao nhất trong ${period}.`;
    return `Danh mục chi nhiều nhất trong ${period}: ${summary.topCategories
      .map(({ name, amount, currency }) => {
        const totalRow = summary.totals.find((row) => row.currency === currency);
        const share = totalRow
          ? percent(centsFromDb(amount), centsFromDb(totalRow.expense))
          : null;
        return share === null
          ? `${name} (${formatMoney(amount, currency)})`
          : `${name} (${formatMoney(amount, currency)}, chiếm ${share}% tổng chi)`;
      })
      .join("; ")}.`;
  }

  const asksIncome = /\b(tong thu|thu nhap|tien thu|khoan thu|thu bao nhieu)\b/.test(text);
  const asksExpense = /\b(tong chi|chi tieu|tien chi|khoan chi|da chi|chi bao nhieu|tieu bao nhieu|da tieu|tieu nhieu nhat)\b/.test(text);
  const asksDaily = /\b(theo ngay|tung ngay|moi ngay)\b/.test(text);
  if (asksDaily) {
    if (!summary.daily?.length)
      return `Chưa có dữ liệu giao dịch theo ngày trong ${period}.`;
    return summary.daily
      .map(({ day, currency, income, expense }) => {
        if (asksIncome && !asksExpense)
          return `${day}: thu ${formatMoney(income, currency)}.`;
        if (asksExpense && !asksIncome)
          return `${day}: chi ${formatMoney(expense, currency)}.`;
        return `${day}: thu ${formatMoney(income, currency)}, chi ${formatMoney(expense, currency)}.`;
      })
      .join(" ");
  }

  if (asksIncome && !asksExpense) {
    const rows = currentTotals("income");
    return rows.length
      ? `Tổng thu trong ${period}: ${currencies(rows)}.`
      : `Chưa có dữ liệu thu trong ${period}.`;
  }
  if (asksExpense && !asksIncome) {
    const rows = currentTotals("expense");
    return rows.length
      ? `Tổng chi trong ${period}: ${currencies(rows)}.`
      : `Chưa có dữ liệu chi trong ${period}.`;
  }

  if (/\b(ty le tiet kiem|tiet kiem duoc bao nhieu|phan tram tiet kiem)\b/.test(text)) {
    if (!summary.savingRates.length)
      return `Chưa có đủ dữ liệu thu nhập trong ${period} để tính tỷ lệ tiết kiệm.`;
    return summary.savingRates
      .map(({ currency, percent: rate }) =>
        rate === null
          ? `Chưa thể tính tỷ lệ tiết kiệm ${currency} vì kỳ này không có thu nhập.`
          : `Tỷ lệ tiết kiệm ${period}: ${rate}% (${currency}).`,
      )
      .join(" ");
  }

  if (wantsSavingAdvice(question)) {
    const advice = summary.topCategories.flatMap((category) => {
      const total = summary.totals.find(
        (row) => row.currency === category.currency,
      );
      if (!total) return [];
      const budget = summary.budgets.find(
        (row) =>
          row.category === category.name &&
          row.currency === category.currency,
      );
      if (budget && budget.usedPercent > 100)
        return [
          `${category.name} đã dùng ${budget.usedPercent}% ngân sách (${formatMoney(budget.spent, budget.currency)} / ${formatMoney(budget.limit, budget.currency)}). Có thể rà soát các giao dịch tùy chọn trong danh mục này; dữ liệu hiện có chưa đủ để kết luận khoản nào lãng phí.`,
        ];
      return [
        `${category.name} là danh mục chi lớn nhất với ${formatMoney(category.amount, category.currency)}. Có thể xem lại các giao dịch không thiết yếu ở danh mục này; dữ liệu hiện có chưa đủ để kết luận khoản nào lãng phí.`,
      ];
    });
    return advice.length
      ? advice.join(" ")
      : `Chưa có đủ dữ liệu chi tiêu trong ${period} để đưa ra gợi ý tiết kiệm.`;
  }

  if (asksIncome && asksExpense) {
    return `Trong ${period}: tổng thu ${currencies(currentTotals("income")) || "chưa có dữ liệu"}, tổng chi ${currencies(currentTotals("expense")) || "chưa có dữ liệu"}.`;
  }

  return "Bạn muốn xem số dư, tổng thu, tổng chi hay chi tiêu theo danh mục?";
}
