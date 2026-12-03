import assert from "node:assert/strict";
import { test } from "node:test";
import { login, register } from "../src/controllers/authController.js";

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };
}

test("login rejects malformed bodies without throwing", async () => {
  for (const body of [undefined, null, [], { identifier: 123, password: "x" }, {
    identifier: "user@example.com",
    password: 123,
  }]) {
    const res = response();
    await login({ body }, res);
    assert.equal(res.statusCode, 400);
    assert.ok(res.body.message);
  }
});

test("registration rejects malformed field types without throwing", async () => {
  const bodies = [
    undefined,
    null,
    [],
    { fullName: 123, email: "user@example.com", password: "Demo@2026" },
    { fullName: "User", email: 123, password: "Demo@2026" },
    { fullName: "User", phone: 123, registerBy: "phone", password: "Demo@2026" },
  ];

  for (const body of bodies) {
    const res = response();
    await register({ body }, res);
    assert.equal(res.statusCode, 400);
    assert.ok(res.body.message);
  }
});
