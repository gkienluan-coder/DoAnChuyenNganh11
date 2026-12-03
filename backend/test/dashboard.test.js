import assert from "node:assert/strict";
import { test } from "node:test";
import {
  monthRange,
  periodRange,
  previousPeriodRange,
} from "../src/controllers/dashboardController.js";

test("dashboard month range covers exactly the selected calendar month", () => {
  assert.deepEqual(monthRange("2026-02"), {
    first: "2026-02-01 00:00:00",
    next: "2026-03-01 00:00:00",
    month: "2026-02",
  });
  assert.deepEqual(monthRange("2026-12"), {
    first: "2026-12-01 00:00:00",
    next: "2027-01-01 00:00:00",
    month: "2026-12",
  });
});

test("dashboard rejects malformed or out-of-range months", () => {
  for (const month of [
    "2026-00",
    "2026-13",
    "0999-12",
    "9999-01",
    "2026-2",
    "bad",
  ]) {
    assert.equal(monthRange(month), null);
  }
});

test("dashboard quarter and year ranges use exclusive calendar boundaries", () => {
  assert.deepEqual(
    periodRange({ period: "quarter", year: "2026", quarter: "4" }),
    {
      first: "2026-10-01 00:00:00",
      next: "2027-01-01 00:00:00",
      period: "quarter",
      year: 2026,
      quarter: 4,
    },
  );
  assert.deepEqual(periodRange({ period: "year", year: "2026" }), {
    first: "2026-01-01 00:00:00",
    next: "2027-01-01 00:00:00",
    period: "year",
    year: 2026,
  });
  assert.equal(
    periodRange({ period: "quarter", year: "2026", quarter: "5" }),
    null,
  );
  assert.equal(periodRange({ period: "week" }), null);
});

test("dashboard comparisons use the immediately preceding period", () => {
  assert.deepEqual(
    previousPeriodRange(periodRange({ period: "month", month: "2026-01" })),
    {
      first: "2025-12-01 00:00:00",
      next: "2026-01-01 00:00:00",
      month: "2025-12",
    },
  );
  assert.deepEqual(
    previousPeriodRange(
      periodRange({ period: "quarter", year: "2026", quarter: "1" }),
    ),
    {
      first: "2025-10-01 00:00:00",
      next: "2026-01-01 00:00:00",
      period: "quarter",
      year: 2025,
      quarter: 4,
    },
  );
  assert.deepEqual(
    previousPeriodRange(periodRange({ period: "year", year: "2026" })),
    {
      first: "2025-01-01 00:00:00",
      next: "2026-01-01 00:00:00",
      period: "year",
      year: 2025,
    },
  );
});
