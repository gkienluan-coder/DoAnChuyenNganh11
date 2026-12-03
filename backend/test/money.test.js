import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeMoneyInput, toCents } from "../src/services/money.js";

test("money parser accepts plain and Vietnamese grouped amounts exactly", () => {
  for (const [input, expected] of [
    ["1000", 100000n],
    ["1.000", 100000n],
    ["1.000.000", 100000000n],
    ["1000000", 100000000n],
    ["1.250.000,5", 125000050n],
    ["1250000.5", 125000050n],
    ["10,25", 1025n],
  ]) {
    assert.equal(toCents(input), expected, input);
  }
});

test("money parser rejects malformed groups, excess decimals, and negative amounts", () => {
  for (const input of ["1.00.000", "1.000,123", "-1000", "1,000", "abc"]) {
    assert.equal(normalizeMoneyInput(input), null, input);
    assert.equal(toCents(input), null, input);
  }
});
