import { test } from "node:test";
import assert from "node:assert/strict";
import { createSmsSender, smsConfigured } from "../src/services/sms.js";
const config = {
  TWILIO_ACCOUNT_SID: "AC" + "a".repeat(32),
  TWILIO_AUTH_TOKEN: "test-only-secret",
  TWILIO_SMS_FROM: "ApprovedBrand",
};
test("SMS adapter encodes approved sender, E.164 and zero-prefix OTP; no SMTP needed", async () => {
  let called = 0;
  const send = createSmsSender({
    config,
    fetchImpl: async (url, o) => {
      called++;
      assert.ok(url.endsWith("/Messages.json"));
      assert.equal(o.method, "POST");
      assert.equal(o.body.get("To"), "+84901234567");
      assert.equal(o.body.get("From"), "ApprovedBrand");
      assert.match(o.body.get("Body"), /001234/);
      assert.ok(o.signal);
      return {
        ok: true,
        json: async () => ({ sid: "SM" + "b".repeat(32), status: "queued" }),
      };
    },
  });
  await send("+84901234567", "001234");
  assert.equal(called, 1);
});
test("SMS adapter uses messaging service rather than From when present", async () => {
  const send = createSmsSender({
    config: { ...config, TWILIO_MESSAGING_SERVICE_SID: "MG" + "c".repeat(32) },
    fetchImpl: async (_, o) => {
      assert.equal(o.body.has("From"), false);
      assert.match(o.body.get("MessagingServiceSid"), /^MG/);
      return {
        ok: true,
        json: async () => ({ sid: "SM" + "b".repeat(32), status: "accepted" }),
      };
    },
  });
  await send("+84901234567", "001234");
});
test("SMS adapter fails closed on missing credentials, foreign numbers and provider rejection", async () => {
  assert.equal(smsConfigured({}), false);
  let called = 0;
  const send = createSmsSender({
    config,
    fetchImpl: async () => {
      called++;
      return {
        ok: false,
        json: async () => ({ message: "private provider error" }),
      };
    },
  });
  await assert.rejects(send("+15551234567", "001234"));
  assert.equal(called, 0);
  await assert.rejects(send("+84901234567", "001234"), /SMS_PROVIDER_REJECTED/);
  assert.equal(called, 1);
});
test("SMS adapter does not accept failed status or malformed acceptance", async () => {
  for (const reply of [
    { sid: "SM" + "b".repeat(32), status: "failed" },
    { status: "queued" },
  ]) {
    await assert.rejects(
      createSmsSender({
        config,
        fetchImpl: async () => ({ ok: true, json: async () => reply }),
      })("+84901234567", "001234"),
    );
  }
});
