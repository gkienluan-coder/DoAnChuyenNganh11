import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { requireAuth } from "../src/middleware/auth.js";
import { aiChat } from "../src/controllers/aiController.js";

test("AI authentication middleware rejects a client-supplied user id without a session token", async () => {
  let statusCode;
  let responseBody;
  let nextCalled = false;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  await requireAuth(
    {
      headers: {},
      body: { user_id: 999 },
      query: { user_id: 999 },
    },
    res,
    () => {
      nextCalled = true;
    },
  );

  assert.equal(statusCode, 401);
  assert.match(responseBody.message, /đăng nhập/i);
  assert.equal(nextCalled, false);
});

test("AI chat forwards authenticated identity as a signed claim, not client user_id", async () => {
  const previousSecret = process.env.AI_INTERNAL_SECRET;
  const previousUrl = process.env.AI_SERVICE_URL;
  const previousFetch = globalThis.fetch;
  process.env.AI_INTERNAL_SECRET = "test-internal-secret";
  process.env.AI_SERVICE_URL = "http://ai.test";
  let requestUrl;
  let forwarded;
  globalThis.fetch = async (url, options) => {
    requestUrl = url;
    forwarded = JSON.parse(options.body);
    return new Response(
      JSON.stringify({
        answer: "Đã đối chiếu dữ liệu.",
        type: "finance",
        summary: { intent: "expense" },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  const res = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  try {
    await aiChat(
      {
        body: { question: "Tháng 10/2026 tôi đã chi bao nhiêu?", user_id: 999 },
        user: { id: 42 },
      },
      res,
    );
  } finally {
    globalThis.fetch = previousFetch;
    if (previousSecret === undefined)
      delete process.env.AI_INTERNAL_SECRET;
    else process.env.AI_INTERNAL_SECRET = previousSecret;
    if (previousUrl === undefined) delete process.env.AI_SERVICE_URL;
    else process.env.AI_SERVICE_URL = previousUrl;
  }

  assert.equal(requestUrl, "http://ai.test/api/chat");
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.type, "finance");
  assert.equal(forwarded.question, "Tháng 10/2026 tôi đã chi bao nhiêu?");
  const [payload, signature] = forwarded.identity.split(".");
  const expected = crypto
    .createHmac("sha256", "test-internal-secret")
    .update(payload)
    .digest("base64url");
  assert.equal(signature, expected);
  assert.equal(JSON.parse(Buffer.from(payload, "base64url")).userId, "42");
  assert.notEqual(JSON.parse(Buffer.from(payload, "base64url")).userId, "999");
});
