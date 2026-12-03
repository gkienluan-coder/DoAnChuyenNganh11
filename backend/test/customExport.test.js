import assert from "node:assert/strict";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { pool } from "../src/config/db.js";
import {
  MAX_EXPORT_ROWS,
  createCustomExportWorkbook,
  parseCustomExportRequest,
  previewCustomExport,
  safeExportText,
} from "../src/services/customExport.js";

const validConfig = {
  dataTypes: ["income", "expense", "budget", "category", "wallet"],
  from: "2026-10-01",
  to: "2026-10-31",
  fields: ["date", "amount", "category", "note", "type", "wallet"],
  filters: { minAmount: "1000", maxAmount: "2000000", categoryId: "12" },
  sortBy: "amount",
  sortDirection: "asc",
  fileName: "bao-cao-thang-10",
};

function readZipEntry(zipBuffer, targetName) {
  let endOffset = zipBuffer.length - 22;
  while (endOffset >= 0 && zipBuffer.readUInt32LE(endOffset) !== 0x06054b50) {
    endOffset -= 1;
  }
  assert.ok(endOffset >= 0, "XLSX ZIP end record exists");
  const entryCount = zipBuffer.readUInt16LE(endOffset + 10);
  let entryOffset = zipBuffer.readUInt32LE(endOffset + 16);
  for (let index = 0; index < entryCount; index += 1) {
    assert.equal(zipBuffer.readUInt32LE(entryOffset), 0x02014b50, "XLSX central entry exists");
    const compressionMethod = zipBuffer.readUInt16LE(entryOffset + 10);
    const compressedSize = zipBuffer.readUInt32LE(entryOffset + 20);
    const fileNameLength = zipBuffer.readUInt16LE(entryOffset + 28);
    const extraLength = zipBuffer.readUInt16LE(entryOffset + 30);
    const commentLength = zipBuffer.readUInt16LE(entryOffset + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(entryOffset + 42);
    const fileName = zipBuffer.toString(
      "utf8",
      entryOffset + 46,
      entryOffset + 46 + fileNameLength,
    );
    if (fileName === targetName) {
      assert.equal(zipBuffer.readUInt32LE(localHeaderOffset), 0x04034b50, "XLSX local entry exists");
      const localFileNameLength = zipBuffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLength = zipBuffer.readUInt16LE(localHeaderOffset + 28);
      const dataOffset = localHeaderOffset + 30 + localFileNameLength + localExtraLength;
      const compressedData = zipBuffer.subarray(dataOffset, dataOffset + compressedSize);
      if (compressionMethod === 0) return compressedData.toString("utf8");
      assert.equal(compressionMethod, 8, "XLSX entry uses supported deflate compression");
      return inflateRawSync(compressedData).toString("utf8");
    }
    entryOffset += 46 + fileNameLength + extraLength + commentLength;
  }
  assert.fail(`XLSX entry not found: ${targetName}`);
}

test("custom export accepts supported data, filters, and orders", () => {
  const parsed = parseCustomExportRequest(validConfig);
  assert.equal(parsed.error, undefined);
  assert.deepEqual(parsed.config.dataTypes, validConfig.dataTypes);
  assert.equal(parsed.config.filters.minAmount, 100000n);
  assert.equal(parsed.config.fileName, "bao-cao-thang-10");
  assert.equal(MAX_EXPORT_ROWS, 10000);
});

test("custom export rejects invalid dates, fields, filters, and filenames", () => {
  for (const patch of [
    { to: "2026-02-30" },
    { from: "2026-11-01" },
    { dataTypes: ["income", "income"] },
    { fields: ["password_hash"] },
    { filters: { walletId: "1 OR 1=1" } },
    { filters: { minAmount: "500", maxAmount: "10" } },
    { sortBy: "user_id" },
    { fileName: "../private" },
  ]) {
    assert.ok(
      parseCustomExportRequest({ ...validConfig, ...patch }).error,
      JSON.stringify(patch),
    );
  }
  assert.ok(parseCustomExportRequest({ ...validConfig, fields: [] }).error);
});

test("custom export escapes untrusted spreadsheet formula text", () => {
  for (const value of ["=1+1", "  @SUM(A1:A2)", "+cmd", "-2+3", "\t=1"]) {
    assert.equal(safeExportText(value).startsWith("'"), true, value);
  }
  assert.equal(safeExportText("Ăn uống"), "Ăn uống");
});

test("custom export preview returns sample rows from the filtered transaction query", async () => {
  const originalQuery = pool.query;
  pool.query = async (sql, params) => {
    if (sql.includes("COUNT(*) AS total")) return [[{ total: 1 }], []];
    if (sql.includes("FROM transactions t")) {
      assert.match(sql, /t\.category_id=\?/);
      assert.match(sql, /t\.wallet_id=\?/);
      assert.match(sql, /t\.type=\?/);
      assert.match(sql, /t\.amount>=\?/);
      assert.match(sql, /t\.amount<=\?/);
      assert.ok(params.includes("42"));
      assert.ok(params.includes("12"));
      assert.ok(params.includes("7"));
      assert.ok(params.includes("2026-10-01 00:00:00"));
      assert.ok(params.includes("2026-11-01 00:00:00"));
      assert.match(sql, /LIMIT \?/);
      return [[{
        transaction_date: "2026-10-20",
        amount: "125000.50",
        currency: "VND",
        type: "income",
        note: "Lương tháng",
        category_name: "Lương",
        wallet_name: "Ví chính",
      }], []];
    }
    throw new Error("Unexpected query in export preview test.");
  };
  try {
    const config = parseCustomExportRequest({
      dataTypes: ["income"],
      from: "2026-10-01",
      to: "2026-10-31",
      fields: ["date", "amount", "category", "note", "type", "wallet"],
      filters: {
        categoryId: "12",
        walletId: "7",
        type: "income",
        minAmount: "1000",
        maxAmount: "200000",
      },
    }).config;
    const preview = await previewCustomExport("42", config);
    assert.equal(preview.counts.income, 1);
    assert.equal(preview.total, 1);
    assert.deepEqual(preview.samples.income.columns, [
      "Ngày", "Số tiền", "Danh mục", "Ghi chú", "Loại", "Ví",
    ]);
    assert.deepEqual(preview.samples.income.rows, [[
      "2026-10-20",
      "125000.50 VND",
      "Lương",
      "Lương tháng",
      "Thu nhập",
      "Ví chính",
    ]]);
  } finally {
    pool.query = originalQuery;
  }
});

test("custom export creates only selected columns and formats spreadsheet cells", async () => {
  const originalQuery = pool.query;
  pool.query = async (sql, params) => {
    assert.ok(params.includes("42"));
    if (sql.includes("COUNT(*) AS total")) return [[{ total: 1 }], []];
    if (sql.includes("FROM transactions t")) {
      assert.match(sql, /t\.transaction_date>=\?/);
      assert.match(sql, /t\.transaction_date<\?/);
      assert.equal(params[3], "2026-10-15 00:00:00");
      return [[{
        transaction_date: "2026-10-14",
        amount: "125000.50",
        currency: "VND",
        type: "income",
        note: "=1+1",
        category_name: "Lương",
        wallet_name: "Ví chính",
      }], []];
    }
    throw new Error("Unexpected query in export workbook test.");
  };
  try {
    const config = parseCustomExportRequest({
      dataTypes: ["income"],
      from: "2026-10-01",
      to: "2026-10-14",
      fields: ["date", "amount", "note"],
      filters: {},
      sortBy: "date",
      sortDirection: "desc",
    }).config;
    const workbook = await createCustomExportWorkbook("42", config);
    const output = await workbook.xlsx.writeBuffer();
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(output);
    const sheet = loaded.getWorksheet("Income");
    assert.deepEqual(sheet.getRow(1).values.slice(1), ["Ngày", "Số tiền", "Ghi chú"]);
    assert.equal(sheet.getCell("A2").numFmt, "dd/mm/yyyy");
    assert.equal(sheet.getCell("C2").value, "'=1+1");
    assert.equal(sheet.views[0].ySplit, 1);
    assert.equal(sheet.autoFilter, "A1:C3");
    assert.equal(loaded.worksheets.length, 1);
  } finally {
    pool.query = originalQuery;
  }
});

test("custom export produces only the selected multi-sheet datasets", async () => {
  const originalQuery = pool.query;
  const selectedTypes = [];
  pool.query = async (sql, params) => {
    assert.ok(params.includes("42"));
    if (sql.includes("COUNT(*) AS total")) return [[{ total: 1 }], []];
    if (sql.includes("FROM budgets b")) {
      assert.deepEqual(params.slice(0, 3), ["42", "2026-10-01", "2026-11-01"]);
      if (sql.includes("ORDER BY")) {
        return [[{
          id: "1",
          month: "2026-10-01",
          limit_amount: "500000.00",
          currency: "VND",
          warning_percent: 80,
          category_name: "Ăn uống",
          spent: "125000.00",
        }], []];
      }
    }
    if (sql.includes("FROM transactions t")) {
      const type = params[1];
      selectedTypes.push(type);
      return [[{
        transaction_date: "2026-10-14",
        amount: type === "income" ? "200000.00" : "125000.00",
        currency: "VND",
        type,
        note: "Giao dịch",
        category_name: type === "income" ? "Lương" : "Ăn uống",
        wallet_name: "Ví chính",
      }], []];
    }
    if (sql.includes("FROM categories c"))
      return [[{ name: "Ăn uống", type: "expense", icon: "food", is_default: 0 }], []];
    if (sql.includes("FROM wallets w"))
      return [[{
        name: "Ví chính",
        type: "cash",
        currency: "VND",
        initial_balance: "100000.00",
        balance: "-25000.00",
      }], []];
    throw new Error("Unexpected query in multi-sheet export test.");
  };
  try {
    const config = parseCustomExportRequest({
      dataTypes: ["income", "expense", "budget", "category", "wallet"],
      from: "2026-10-15",
      to: "2026-11-02",
      fields: ["date", "amount", "category", "note", "type", "wallet"],
      filters: {},
      sortBy: "date",
      sortDirection: "desc",
    }).config;
    const workbook = await createCustomExportWorkbook("42", config);
    const output = await workbook.xlsx.writeBuffer();
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(output);
    assert.deepEqual(
      loaded.worksheets.map((sheet) => sheet.name),
      ["Income", "Expense", "Budget", "Category", "Wallet"],
    );
    for (const [index, sheet] of loaded.worksheets.entries()) {
      assert.equal(sheet.state, "visible", `${sheet.name} worksheet visibility`);
      assert.equal(sheet.views[0].state, "frozen", `${sheet.name} frozen header`);
      assert.equal(sheet.views[0].xSplit || 0, 0, `${sheet.name} horizontal pane split`);
      assert.equal(sheet.views[0].topLeftCell, "A2", `${sheet.name} opens at column A`);
      assert.equal(sheet.views[0].activeCell, "A2", `${sheet.name} active cell`);
      assert.equal(sheet.properties.outlineLevelRow, 0, `${sheet.name} row outline level`);
      assert.equal(sheet.properties.outlineLevelCol, 0, `${sheet.name} column outline level`);
      for (const column of sheet.columns) {
        assert.equal(column.hidden, false, `${sheet.name} column ${column.number} visibility`);
        assert.equal(column.outlineLevel, 0, `${sheet.name} column ${column.number} outline level`);
      }
      sheet.eachRow((row) => {
        assert.equal(row.hidden, false, `${sheet.name} row ${row.number} visibility`);
        assert.equal(row.outlineLevel, 0, `${sheet.name} row ${row.number} outline level`);
        assert.equal(row.collapsed, false, `${sheet.name} row ${row.number} collapsed state`);
      });
      const xml = readZipEntry(output, `xl/worksheets/sheet${index + 1}.xml`);
      assert.doesNotMatch(xml, /<col\b[^>]*\bhidden="1"/, `${sheet.name} XML has no hidden columns`);
      assert.doesNotMatch(xml, /<row\b[^>]*\bhidden="1"/, `${sheet.name} XML has no hidden rows`);
    }
    assert.equal(loaded.getWorksheet("Income").columnCount, 6, "Income A-F columns are present");
    assert.equal(loaded.getWorksheet("Expense").columnCount, 6, "Expense A-F columns are present");
    assert.deepEqual([...new Set(selectedTypes)].sort(), ["expense", "income"]);
    assert.equal(loaded.getWorksheet("Budget").getCell("A2").numFmt, "mm/yyyy");
    assert.equal(loaded.getWorksheet("Wallet").getCell("A2").value, "Ví chính");
    assert.equal(loaded.getWorksheet("Wallet").getCell("E2").value, -25000);
  } finally {
    pool.query = originalQuery;
  }
});

test("custom export rejects oversized output before building a workbook", async () => {
  const originalQuery = pool.query;
  pool.query = async () => [[{ total: MAX_EXPORT_ROWS + 1 }], []];
  try {
    const config = parseCustomExportRequest({
      dataTypes: ["income"],
      from: "2026-10-01",
      to: "2026-10-31",
      fields: ["amount"],
      filters: {},
    }).config;
    await assert.rejects(
      createCustomExportWorkbook("42", config),
      (error) => error.status === 413,
    );
  } finally {
    pool.query = originalQuery;
  }
});

test("custom export rejects an empty result instead of creating header-only sheets", async () => {
  const originalQuery = pool.query;
  pool.query = async () => [[{ total: 0 }], []];
  try {
    const config = parseCustomExportRequest({
      dataTypes: ["income", "expense"],
      from: "2026-10-01",
      to: "2026-10-31",
      fields: ["date", "amount"],
      filters: {},
    }).config;
    await assert.rejects(
      createCustomExportWorkbook("42", config),
      (error) => error.status === 422 && /Không có dữ liệu phù hợp/.test(error.message),
    );
  } finally {
    pool.query = originalQuery;
  }
});
