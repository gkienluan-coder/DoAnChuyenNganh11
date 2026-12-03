import ExcelJS from "exceljs";
import { pool } from "../config/db.js";
import { fromCents, fromDb, toCents } from "./money.js";
import { isId, isValidDate } from "./budgetLogic.js";
import { CATEGORY_SCOPE } from "./defaultCategories.js";

export const MAX_EXPORT_ROWS = 10000;
const PREVIEW_SAMPLE_ROWS = 3;
const DATA_TYPES = ["income", "expense", "budget", "category", "wallet"];
const TRANSACTION_FIELDS = ["date", "amount", "category", "note", "type", "wallet"];
const DATE_FIELDS = {
  date: "Ngày",
  amount: "Số tiền",
  category: "Danh mục",
  note: "Ghi chú",
  type: "Loại",
  wallet: "Ví",
};
const NAME_PATTERN = /^[\p{L}\p{N} ._()-]+$/u;

function nextCalendarDay(value) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function parseFileName(value) {
  if (value === undefined) return "so-thu-chi";
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\.xlsx$/i, "");
  if (!name || name.length > 100 || !NAME_PATTERN.test(name)) return null;
  return name;
}

export function parseCustomExportRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    return { error: "Cấu hình xuất dữ liệu không hợp lệ." };

  const { dataTypes, from, to, fields, filters = {}, sortBy = "date", sortDirection = "desc" } = body;
  if (
    Object.keys(body).some(
      (key) =>
        !["dataTypes", "from", "to", "fields", "filters", "sortBy", "sortDirection", "fileName"].includes(key),
    )
  )
    return { error: "Cấu hình xuất dữ liệu có trường không được hỗ trợ." };
  if (
    !Array.isArray(dataTypes) ||
    !dataTypes.length ||
    dataTypes.length > DATA_TYPES.length ||
    dataTypes.some((type) => !DATA_TYPES.includes(type)) ||
    new Set(dataTypes).size !== dataTypes.length
  )
    return { error: "Hãy chọn ít nhất một loại dữ liệu hợp lệ." };
  if (
    !isValidDate(from) ||
    !isValidDate(to) ||
    from > to ||
    from.slice(0, 4) < "1000" ||
    to.slice(0, 4) > "9999"
  )
    return { error: "Khoảng ngày không hợp lệ." };
  if (
    !Array.isArray(fields) ||
    fields.some((field) => !TRANSACTION_FIELDS.includes(field)) ||
    new Set(fields).size !== fields.length ||
    (dataTypes.some((type) => type === "income" || type === "expense") && !fields.length)
  )
    return { error: "Các trường giao dịch được chọn không hợp lệ." };
  if (!filters || typeof filters !== "object" || Array.isArray(filters))
    return { error: "Bộ lọc không hợp lệ." };
  if (
    Object.keys(filters).some(
      (key) => !["categoryId", "walletId", "type", "minAmount", "maxAmount"].includes(key),
    )
  )
    return { error: "Bộ lọc có trường không được hỗ trợ." };

  const normalizedFilters = {};
  for (const key of ["categoryId", "walletId"]) {
    if (filters[key] !== undefined && filters[key] !== "") {
      if (!isId(String(filters[key]))) return { error: "Bộ lọc danh mục hoặc ví không hợp lệ." };
      normalizedFilters[key] = String(filters[key]);
    }
  }
  if (filters.type !== undefined && filters.type !== "") {
    if (!["income", "expense"].includes(filters.type))
      return { error: "Loại giao dịch lọc không hợp lệ." };
    normalizedFilters.type = filters.type;
  }
  for (const key of ["minAmount", "maxAmount"]) {
    if (filters[key] !== undefined && filters[key] !== "") {
      const value = toCents(String(filters[key]));
      if (value === null) return { error: "Khoảng tiền lọc không hợp lệ." };
      normalizedFilters[key] = value;
    }
  }
  if (
    normalizedFilters.minAmount !== undefined &&
    normalizedFilters.maxAmount !== undefined &&
    normalizedFilters.minAmount > normalizedFilters.maxAmount
  )
    return { error: "Số tiền tối thiểu không được lớn hơn tối đa." };
  if (!["date", "amount"].includes(sortBy))
    return { error: "Trường sắp xếp không hợp lệ." };
  if (!["asc", "desc"].includes(sortDirection))
    return { error: "Thứ tự sắp xếp không hợp lệ." };
  const fileName = parseFileName(body.fileName);
  if (fileName === null) return { error: "Tên file không hợp lệ." };

  return {
    config: {
      dataTypes: [...dataTypes],
      from,
      to,
      fields: [...fields],
      filters: normalizedFilters,
      sortBy,
      sortDirection,
      fileName,
    },
  };
}

function transactionWhere(userId, type, config) {
  const clauses = ["t.user_id=?", "t.type=?"];
  const params = [userId, type];
  const end = config.to === "9999-12-31"
    ? { clause: "t.transaction_date<=?", value: `${config.to} 23:59:59` }
    : { clause: "t.transaction_date<?", value: `${nextCalendarDay(config.to)} 00:00:00` };
  clauses.push("t.transaction_date>=?", end.clause);
  params.push(`${config.from} 00:00:00`, end.value);

  for (const [key, column] of [
    ["categoryId", "t.category_id"],
    ["walletId", "t.wallet_id"],
  ]) {
    if (config.filters[key]) {
      clauses.push(`${column}=?`);
      params.push(config.filters[key]);
    }
  }
  if (config.filters.type) {
    clauses.push("t.type=?");
    params.push(config.filters.type);
  }
  if (config.filters.minAmount !== undefined) {
    clauses.push("t.amount>=?");
    params.push(fromCents(config.filters.minAmount));
  }
  if (config.filters.maxAmount !== undefined) {
    clauses.push("t.amount<=?");
    params.push(fromCents(config.filters.maxAmount));
  }
  return { where: clauses.join(" AND "), params };
}

function transactionQuery(type, config, countOnly = false) {
  const { where, params } = transactionWhere(null, type, config);
  const columns = countOnly
    ? "COUNT(*) AS total"
    : `DATE_FORMAT(t.transaction_date,'%Y-%m-%d') AS transaction_date,
       t.amount,t.currency,t.type,t.note,
       COALESCE(c.name,'Chưa phân loại') AS category_name,w.name AS wallet_name`;
  const query = `SELECT ${columns}
    FROM transactions t
    JOIN wallets w ON w.id=t.wallet_id AND w.user_id=t.user_id
    LEFT JOIN categories c ON c.id=t.category_id
      AND (c.user_id=t.user_id OR (c.user_id IS NULL AND c.is_default=TRUE))
    WHERE ${where}`;
  return { query, params };
}

function withUser(queryInfo, userId) {
  const params = [...queryInfo.params];
  params[0] = userId;
  return { ...queryInfo, params };
}

function budgetWhere(userId, config, countOnly = false) {
  const firstMonth = `${config.from.slice(0, 7)}-01`;
  const lastMonth = `${config.to.slice(0, 7)}-01`;
  const query = `SELECT ${countOnly ? "COUNT(*) AS total" : `b.id,DATE_FORMAT(b.month,'%Y-%m-%d') AS month,
      b.limit_amount,b.currency,b.warning_percent,c.name AS category_name,
      COALESCE((SELECT SUM(t.amount) FROM transactions t
        WHERE t.user_id=b.user_id AND t.category_id=b.category_id
          AND t.type='expense' AND t.currency=b.currency
          AND t.transaction_date>=b.month
          AND t.transaction_date<DATE_ADD(b.month,INTERVAL 1 MONTH)),0) AS spent`}
    FROM budgets b JOIN categories c ON c.id=b.category_id
      AND (c.user_id=b.user_id OR (c.user_id IS NULL AND c.is_default=TRUE))
    WHERE b.user_id=? AND b.month>=? AND b.month<=?`;
  return { query, params: [userId, firstMonth, lastMonth] };
}

async function countRows(queryInfo) {
  const [rows] = await pool.query(queryInfo.query, queryInfo.params);
  return Number(rows[0]?.total || 0);
}

async function fetchBudgetRows(userId, config, limit) {
  const queryInfo = budgetWhere(userId, config);
  const [rows] = await pool.query(
    `${queryInfo.query} ORDER BY b.month,c.name,b.id LIMIT ?`,
    [...queryInfo.params, limit],
  );
  return rows;
}

async function fetchCategoryRows(userId, limit) {
  const [rows] = await pool.query(
    `SELECT c.name,c.type,c.icon,c.is_default FROM categories c
     WHERE ${CATEGORY_SCOPE}
     ORDER BY c.type,c.name,c.id LIMIT ?`,
    [userId, userId, limit],
  );
  return rows;
}

async function fetchWalletRows(userId, limit) {
  const [rows] = await pool.query(
    `SELECT w.name,w.type,w.currency,w.initial_balance,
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
     WHERE w.user_id=? ORDER BY w.name,w.id LIMIT ?`,
    [userId, userId, userId, userId, limit],
  );
  return rows;
}

function createPreviewSample(type, rows, fields) {
  if (type === "income" || type === "expense") {
    const values = {
      date: (row) => row.transaction_date,
      amount: (row) => `${row.amount} ${row.currency}`,
      category: (row) => row.category_name,
      note: (row) => row.note ?? "",
      type: (row) => row.type === "income" ? "Thu nhập" : "Chi tiêu",
      wallet: (row) => row.wallet_name,
    };
    return {
      columns: fields.map((field) => DATE_FIELDS[field]),
      rows: rows.map((row) => fields.map((field) => values[field](row))),
    };
  }
  if (type === "budget") {
    return {
      columns: ["Kỳ ngân sách", "Danh mục", "Hạn mức", "Đã chi", "Tiền tệ", "Cảnh báo (%)"],
      rows: rows.map((row) => [
        row.month,
        row.category_name,
        `${row.limit_amount} ${row.currency}`,
        `${row.spent} ${row.currency}`,
        row.currency,
        row.warning_percent,
      ]),
    };
  }
  if (type === "category") {
    return {
      columns: ["Danh mục", "Loại", "Biểu tượng", "Mặc định"],
      rows: rows.map((row) => [
        row.name,
        row.type === "income" ? "Thu nhập" : "Chi tiêu",
        row.icon ?? "",
        row.is_default ? "Có" : "Không",
      ]),
    };
  }
  return {
    columns: ["Ví", "Loại ví", "Tiền tệ", "Số dư ban đầu", "Số dư hiện tại"],
    rows: rows.map((row) => [
      row.name,
      ({ cash: "Tiền mặt", bank: "Ngân hàng", ewallet: "Ví điện tử", other: "Khác" })[row.type],
      row.currency,
      `${row.initial_balance} ${row.currency}`,
      `${row.balance} ${row.currency}`,
    ]),
  };
}

async function fetchPreviewRows(userId, type, config) {
  if (type === "income" || type === "expense")
    return fetchTransactions(userId, type, config, PREVIEW_SAMPLE_ROWS);
  if (type === "budget") return fetchBudgetRows(userId, config, PREVIEW_SAMPLE_ROWS);
  if (type === "category") return fetchCategoryRows(userId, PREVIEW_SAMPLE_ROWS);
  return fetchWalletRows(userId, PREVIEW_SAMPLE_ROWS);
}

export async function previewCustomExport(userId, config, { includeSamples = true } = {}) {
  const counts = {};
  const queries = [];
  for (const type of config.dataTypes) {
    if (type === "income" || type === "expense") {
      const queryInfo = withUser(transactionQuery(type, config, true), userId);
      queries.push([type, queryInfo]);
    } else if (type === "budget") {
      queries.push([type, budgetWhere(userId, config, true)]);
    } else if (type === "category") {
      queries.push([
        type,
        {
          query: `SELECT COUNT(*) AS total FROM categories c WHERE ${CATEGORY_SCOPE}`,
          params: [userId, userId],
        },
      ]);
    } else {
      queries.push([
        type,
        { query: "SELECT COUNT(*) AS total FROM wallets WHERE user_id=?", params: [userId] },
      ]);
    }
  }
  const results = await Promise.all(queries.map(([, queryInfo]) => countRows(queryInfo)));
  queries.forEach(([type], index) => {
    counts[type] = results[index];
  });
  const preview = { counts, total: Object.values(counts).reduce((sum, count) => sum + count, 0) };
  if (!includeSamples) return preview;

  const sampleRows = await Promise.all(
    config.dataTypes.map(async (type) => [
      type,
      await fetchPreviewRows(userId, type, config),
    ]),
  );
  preview.samples = Object.fromEntries(
    sampleRows.map(([type, rows]) => [type, createPreviewSample(type, rows, config.fields)]),
  );
  return preview;
}

function safeText(value) {
  const text = String(value ?? "");
  return /^[\s\uFEFF]*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function excelDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function signedCents(value) {
  const match = /^(-?)(\d{1,16})(?:\.(\d{1,2}))?$/.exec(String(value ?? "0"));
  if (!match) return 0n;
  const cents = BigInt(match[2]) * 100n + BigInt((match[3] || "").padEnd(2, "0"));
  return match[1] ? -cents : cents;
}

function excelAmount(value, currency) {
  const cents = signedCents(value);
  const amount = Number(fromCents(cents));
  const scaled = amount * 100;
  return Number.isSafeInteger(scaled) && BigInt(scaled) === cents
    ? amount
    : `${fromCents(cents)} ${currency}`;
}

function currencyFormat(currency) {
  return currency === "VND"
    ? '#,##0.00 "₫";[Red]-#,##0.00 "₫"'
    : '#,##0.00 "USD";[Red]-#,##0.00 "USD"';
}

function applyHeader(sheet) {
  const header = sheet.getRow(1);
  header.height = 24;
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF155E4B" } };
  header.alignment = { vertical: "middle", horizontal: "center" };
  sheet.views = [{
    state: "frozen",
    xSplit: 0,
    ySplit: 1,
    topLeftCell: "A2",
    activeCell: "A2",
  }];
  sheet.autoFilter = {
    from: "A1",
    to: `${String.fromCharCode(64 + sheet.columnCount)}${sheet.rowCount}`,
  };
  sheet.columns.forEach((column) => {
    const maxLength = Math.max(
      12,
      ...column.values.map((value) => String(value?.text ?? value ?? "").length),
    );
    column.width = Math.min(maxLength + 2, 42);
  });
}

function normalizeWorksheetVisibility(sheet) {
  for (let columnNumber = 1; columnNumber <= sheet.columnCount; columnNumber += 1) {
    const column = sheet.getColumn(columnNumber);
    column.hidden = false;
    column.outlineLevel = 0;
  }
  for (let rowNumber = 1; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    row.hidden = false;
    row.outlineLevel = 0;
  }
  sheet.properties.outlineLevelCol = 0;
  sheet.properties.outlineLevelRow = 0;
  sheet.state = "visible";
  sheet.views = [{
    state: "frozen",
    xSplit: 0,
    ySplit: 1,
    topLeftCell: "A2",
    activeCell: "A2",
  }];
}

function addTransactionSheet(workbook, name, rows, fields) {
  const sheet = workbook.addWorksheet(name);
  sheet.columns = fields.map((field) => ({
    header: DATE_FIELDS[field],
    key: field,
    width: 18,
  }));
  const totals = new Map();
  for (const row of rows) {
    const output = {};
    for (const field of fields) {
      if (field === "date") output[field] = excelDate(row.transaction_date);
      else if (field === "amount") output[field] = excelAmount(row.amount, row.currency);
      else if (field === "category") output[field] = safeText(row.category_name);
      else if (field === "note") output[field] = safeText(row.note);
      else if (field === "type") output[field] = row.type === "income" ? "Thu nhập" : "Chi tiêu";
      else if (field === "wallet") output[field] = safeText(row.wallet_name);
    }
    sheet.addRow(output);
    const current = totals.get(row.currency) || 0n;
    totals.set(row.currency, current + fromDb(row.amount));
  }
  for (const field of fields) {
    const index = fields.indexOf(field) + 1;
    if (field === "date") sheet.getColumn(index).numFmt = "dd/mm/yyyy";
    if (field === "amount") {
      sheet.getColumn(index).numFmt = currencyFormat(rows[0]?.currency || "VND");
      for (let rowIndex = 2; rowIndex <= rows.length + 1; rowIndex += 1) {
        const currency = rows[rowIndex - 2]?.currency;
        if (currency) sheet.getCell(rowIndex, index).numFmt = currencyFormat(currency);
      }
    }
  }
  if (fields.includes("amount") && rows.length) {
    for (const [currency, amount] of totals) {
      const totalRow = sheet.addRow(
        fields.map((field) =>
          field === "amount" ? excelAmount(fromCents(amount), currency) : "",
        ),
      );
      totalRow.font = { bold: true };
      const labelField = fields.findIndex((field) => field !== "amount");
      if (labelField >= 0) totalRow.getCell(labelField + 1).value = `Tổng ${currency}`;
      totalRow.getCell(fields.indexOf("amount") + 1).numFmt = currencyFormat(currency);
    }
  }
  applyHeader(sheet);
  return sheet;
}

async function fetchTransactions(userId, type, config, limit = MAX_EXPORT_ROWS + 1) {
  const queryInfo = withUser(transactionQuery(type, config), userId);
  const orderColumn = config.sortBy === "amount" ? "t.amount" : "t.transaction_date";
  const [rows] = await pool.query(
    `${queryInfo.query} ORDER BY ${orderColumn} ${config.sortDirection.toUpperCase()},t.id ${config.sortDirection.toUpperCase()} LIMIT ?`,
    [...queryInfo.params, limit],
  );
  return rows;
}

export async function createCustomExportWorkbook(userId, config) {
  const preview = await previewCustomExport(userId, config, { includeSamples: false });
  if (preview.total > MAX_EXPORT_ROWS) {
    const error = new Error(`Có ${preview.total} bản ghi; giới hạn mỗi lần xuất là ${MAX_EXPORT_ROWS}. Hãy thu hẹp bộ lọc.`);
    error.status = 413;
    throw error;
  }
  if (preview.total === 0) {
    const error = new Error("Không có dữ liệu phù hợp với khoảng ngày và bộ lọc đã chọn.");
    error.status = 422;
    throw error;
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Sổ Thu Chi";
  workbook.created = new Date();
  let exportedRows = 0;
  const ensureRowLimit = (rows) => {
    exportedRows += rows.length;
    if (exportedRows > MAX_EXPORT_ROWS) {
      const error = new Error(`Có hơn ${MAX_EXPORT_ROWS} bản ghi; hãy thu hẹp bộ lọc.`);
      error.status = 413;
      throw error;
    }
  };
  const labels = {
    income: "Income",
    expense: "Expense",
    budget: "Budget",
    category: "Category",
    wallet: "Wallet",
  };
  for (const type of config.dataTypes) {
    if (type === "income" || type === "expense") {
      const rows = await fetchTransactions(userId, type, config);
      ensureRowLimit(rows);
      addTransactionSheet(workbook, labels[type], rows, config.fields);
      continue;
    }
    if (type === "budget") {
      const rows = await fetchBudgetRows(userId, config, MAX_EXPORT_ROWS + 1);
      ensureRowLimit(rows);
      const sheet = workbook.addWorksheet(labels[type]);
      sheet.columns = [
        { header: "Kỳ ngân sách", key: "month", width: 16 },
        { header: "Danh mục", key: "category", width: 24 },
        { header: "Hạn mức", key: "limit", width: 20 },
        { header: "Đã chi", key: "spent", width: 20 },
        { header: "Tiền tệ", key: "currency", width: 12 },
        { header: "Cảnh báo (%)", key: "warning", width: 16 },
      ];
      rows.forEach((row) => sheet.addRow({
        month: excelDate(row.month),
        category: safeText(row.category_name),
        limit: excelAmount(row.limit_amount, row.currency),
        spent: excelAmount(row.spent, row.currency),
        currency: row.currency,
        warning: row.warning_percent,
      }));
      sheet.getColumn("month").numFmt = "mm/yyyy";
      for (const column of ["limit", "spent"]) {
        sheet.getColumn(column).numFmt = currencyFormat("VND");
        rows.forEach((row, index) => {
          sheet.getCell(index + 2, sheet.getColumn(column).number).numFmt = currencyFormat(row.currency);
        });
      }
      applyHeader(sheet);
      continue;
    }
    if (type === "category") {
      const rows = await fetchCategoryRows(userId, MAX_EXPORT_ROWS + 1);
      ensureRowLimit(rows);
      const sheet = workbook.addWorksheet(labels[type]);
      sheet.columns = [
        { header: "Danh mục", key: "name", width: 28 },
        { header: "Loại", key: "type", width: 16 },
        { header: "Biểu tượng", key: "icon", width: 18 },
        { header: "Mặc định", key: "default", width: 14 },
      ];
      rows.forEach((row) => sheet.addRow({
        name: safeText(row.name),
        type: row.type === "income" ? "Thu nhập" : "Chi tiêu",
        icon: safeText(row.icon),
        default: row.is_default ? "Có" : "Không",
      }));
      applyHeader(sheet);
      continue;
    }
    const rows = await fetchWalletRows(userId, MAX_EXPORT_ROWS + 1);
    ensureRowLimit(rows);
    const sheet = workbook.addWorksheet(labels[type]);
    sheet.columns = [
      { header: "Ví", key: "name", width: 28 },
      { header: "Loại ví", key: "type", width: 18 },
      { header: "Tiền tệ", key: "currency", width: 12 },
      { header: "Số dư ban đầu", key: "initial", width: 20 },
      { header: "Số dư hiện tại", key: "balance", width: 20 },
    ];
    rows.forEach((row) => sheet.addRow({
      name: safeText(row.name),
      type: ({ cash: "Tiền mặt", bank: "Ngân hàng", ewallet: "Ví điện tử", other: "Khác" })[row.type],
      currency: row.currency,
      initial: excelAmount(row.initial_balance, row.currency),
      balance: excelAmount(row.balance, row.currency),
    }));
    ["initial", "balance"].forEach((key) => {
      const column = sheet.getColumn(key);
      column.numFmt = currencyFormat("VND");
      rows.forEach((row, index) => {
        sheet.getCell(index + 2, column.number).numFmt = currencyFormat(row.currency);
      });
    });
    applyHeader(sheet);
  }
  workbook.worksheets.forEach(normalizeWorksheetVisibility);
  return workbook;
}

export function safeExportText(value) {
  return safeText(value);
}
