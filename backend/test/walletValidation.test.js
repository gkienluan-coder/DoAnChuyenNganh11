import assert from "node:assert/strict";
import { test } from "node:test";
import { validateWalletInput } from "../src/controllers/walletController.js";

test("wallet validation accepts supported types, currencies, and decimal balances", () => {
  const result = validateWalletInput({
    name: "Quỹ dự phòng",
    type: "bank",
    currency: "USD",
    initialBalance: "1250.50",
  });
  assert.equal(result.error, undefined);
  assert.equal(result.initialBalance, 125050n);
});

test("wallet validation rejects invalid names, negative balances, and unsupported currencies", () => {
  for (const input of [
    { name: "", initialBalance: "0" },
    { name: "Ví", initialBalance: "-1" },
    { name: "Ví", initialBalance: "1.00.1" },
    { name: "Ví", currency: "EUR" },
    { name: "Ví", type: "crypto" },
  ]) {
    assert.ok(validateWalletInput(input).error, JSON.stringify(input));
  }
});
