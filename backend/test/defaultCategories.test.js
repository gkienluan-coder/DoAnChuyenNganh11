import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_CATEGORIES,
  ensureDefaultCategories,
} from "../src/services/defaultCategories.js";

test("default income and expense categories seed idempotently", async () => {
  const seeded = new Map();
  let lockCount = 0;
  const fakeConnection = {
    async query(sql, values) {
      if (sql.includes("GET_LOCK")) {
        lockCount += 1;
        return [[{ acquired: 1 }]];
      }
      if (sql.includes("RELEASE_LOCK")) return [[{ released: 1 }]];
      const [name, type] = values;
      const key = `${type}:${name.toLocaleLowerCase("vi")}`;
      if (!seeded.has(key)) seeded.set(key, { name, type });
      return [{ affectedRows: 1 }];
    },
    release() {},
  };
  const fakePool = {
    async getConnection() {
      return fakeConnection;
    },
  };

  await ensureDefaultCategories(fakePool);
  await ensureDefaultCategories(fakePool);

  assert.equal(DEFAULT_CATEGORIES.length, 20);
  assert.equal(
    DEFAULT_CATEGORIES.filter((category) => category.type === "income").length,
    8,
  );
  assert.equal(
    DEFAULT_CATEGORIES.filter((category) => category.type === "expense").length,
    12,
  );
  assert.equal(seeded.size, DEFAULT_CATEGORIES.length);
  assert.equal(lockCount, 2);
});
