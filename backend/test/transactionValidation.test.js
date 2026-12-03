import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTransactionFilters } from "../src/controllers/transactionController.js";

test("transaction list accepts valid date, type, amount, and pagination filters", () => {
  const result = parseTransactionFilters({
    from: "2026-10-01",
    to: "2026-10-31",
    minAmount: "1000",
    maxAmount: "2000.50",
    type: "expense",
    page: "2",
    limit: "25",
  });
  assert.equal(result.error, undefined);
  assert.equal(result.page, 2);
  assert.equal(result.limit, 25);
});

test("transaction list rejects malformed filters and unsafe pagination", () => {
  for (const filters of [
    { from: "2026-02-30" },
    { from: "2026-10-02", to: "2026-10-01" },
    { type: "transfer" },
    { minAmount: "1.00.1" },
    { page: "0" },
    { limit: "1000" },
  ]) {
    assert.ok(parseTransactionFilters(filters).error, JSON.stringify(filters));
  }
});
