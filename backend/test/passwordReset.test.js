import { test } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { createPasswordReset } from "../src/services/passwordReset.js";
function fixture() {
  const state = {
    user: {
      id: 1,
      email: "test@example.com",
      phone_normalized: "+84901234567",
      status: "active",
      password_hash: "old",
    },
    otps: [],
    sessions: [
      { user_id: 1, token_jti: "s1" },
      { user_id: 1, token_jti: "s2" },
    ],
    logs: [],
  };
  let snapshot,
    code,
    fail = false;
  const notices = [];
  async function query(sql, p = []) {
    if (sql.startsWith("SELECT id,email,phone_normalized,status FROM users"))
      return [
        [state.user].filter((u) =>
          sql.includes("WHERE phone_normalized")
            ? u.phone_normalized === p[0]
            : u.email === p[0],
        ),
      ];
    if (sql === "SELECT id FROM users WHERE id=? FOR UPDATE")
      return [[{ id: p[0] }]];
    if (sql.startsWith("SELECT status FROM users")) return [[state.user]];
    if (sql.startsWith("SELECT id,delivery_channel"))
      return [state.otps.filter((o) => o.created_at > Date.now() - 60000)];
    if (sql.startsWith("SELECT COUNT(*) AS total FROM password_reset_otps"))
      return [
        [
          {
            total: state.otps.filter(
              (o) =>
                o.delivery_channel === "sms" &&
                o.created_at > Date.now() - 86400000,
            ).length,
          },
        ],
      ];
    if (sql.startsWith("SELECT user_id FROM password_reset_otps"))
      return [state.otps.filter((o) => o.id === p[0])];
    if (sql.startsWith("SELECT otp_hash,attempts FROM password_reset_otps"))
      return [
        state.otps.filter(
          (o) =>
            o.id === p[0] &&
            !o.used_at &&
            o.expires_at > Date.now() &&
            o.delivery_status === "sent",
        ),
      ];
    if (sql.startsWith("INSERT INTO password_reset_otps")) {
      state.otps.push({
        id: p[0],
        user_id: p[1],
        otp_hash: p[2],
        delivery_channel: p[3],
        attempts: 0,
        used_at: null,
        created_at: Date.now(),
        expires_at: Date.now() + 600000,
        delivery_status: "pending",
      });
      return [{}];
    }
    if (sql.startsWith("UPDATE password_reset_otps SET attempts")) {
      const o = state.otps.find((o) => o.id === p[0]);
      o.attempts++;
      if (o.attempts >= 5) o.used_at = Date.now();
      return [{}];
    }
    if (sql.includes("delivery_status='sent'")) {
      const o = state.otps.find((o) => o.id === p[0] && !o.used_at);
      if (o) o.delivery_status = "sent";
      return [{}];
    }
    if (sql.includes("delivery_status='failed'")) {
      const o = state.otps.find((o) => o.id === p[0]);
      o.delivery_status = "failed";
      o.used_at = Date.now();
      return [{}];
    }
    if (sql.startsWith("UPDATE password_reset_otps SET used_at")) {
      for (const o of state.otps) if (!o.used_at) o.used_at = Date.now();
      return [{}];
    }
    if (sql.startsWith("SELECT token_jti FROM user_sessions"))
      return [state.sessions.filter((o) => !o.revoked_at)];
    if (sql.startsWith("UPDATE user_sessions")) {
      for (const o of state.sessions) o.revoked_at = Date.now();
      return [{}];
    }
    if (sql.startsWith("UPDATE users SET password_hash")) {
      state.user.password_hash = p[0];
      state.user.status = "active";
      return [{}];
    }
    if (sql.startsWith("UPDATE password_reset_tokens")) return [{}];
    if (sql.startsWith("INSERT INTO auth_audit_logs")) {
      state.logs.push({ user_id: p[0], event_type: sql.includes("password_reset_requested") ? "password_reset_requested" : "password_reset_completed", detail: p[1] });
      return [{}];
    }
    throw new Error("Unexpected query: " + sql);
  }
  const pool = {
    query,
    async getConnection() {
      return {
        query,
        async beginTransaction() {
          snapshot = structuredClone(state);
        },
        async commit() {
          snapshot = null;
        },
        async rollback() {
          if (snapshot) {
            Object.assign(state, snapshot);
            snapshot = null;
          }
        },
        release() {},
      };
    },
  };
  const service = createPasswordReset({
    pool,
    secret: "test-secret-at-least-32-characters",
    sendMail: async (to, otp) => {
      assert.equal(to, "test@example.com");
      code = otp;
      if (fail) throw new Error("smtp failed");
    },
    sendSms: async (to, otp) => {
      assert.equal(to, "+84901234567");
      code = otp;
      if (fail) throw new Error("sms failed");
    },
    notify: (jti) => notices.push(jti),
  });
  return {
    state,
    service,
    getCode: () => code,
    notices,
    failMail: () => {
      fail = true;
    },
  };
}
const password = "NewPassword@2026";
test("OTP hash, success, session revocation, one-use code", async () => {
  const f = fixture(),
    r = await f.service.request("TEST@example.com"),
    otp = f.getCode();
  assert.match(otp, /^\d{6}$/);
  assert.equal(Object.hasOwn(r, "otp"), false);
  assert.notEqual(f.state.otps[0].otp_hash, otp);
  await f.service.complete({
    requestId: r.requestId,
    otp,
    newPassword: password,
  });
  assert.ok(await bcrypt.compare(password, f.state.user.password_hash));
  assert.deepEqual(f.notices, ["s1", "s2"]);
  assert.ok(f.state.sessions.every((s) => s.revoked_at));
  await assert.rejects(
    f.service.complete({ requestId: r.requestId, otp, newPassword: password }),
  );
});
test("five wrong attempts invalidate OTP without updating password", async () => {
  const f = fixture(),
    r = await f.service.request("test@example.com"),
    otp = f.getCode(),
    bad = otp === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++)
    await assert.rejects(
      f.service.complete({
        requestId: r.requestId,
        otp: bad,
        newPassword: password,
      }),
    );
  assert.equal(f.state.otps[0].attempts, 5);
  assert.ok(f.state.otps[0].used_at);
  assert.equal(f.state.user.password_hash, "old");
  await assert.rejects(
    f.service.complete({ requestId: r.requestId, otp, newPassword: password }),
  );
});
test("expired OTP rejected", async () => {
  const f = fixture(),
    r = await f.service.request("test@example.com");
  f.state.otps[0].expires_at = Date.now() - 1;
  await assert.rejects(
    f.service.complete({
      requestId: r.requestId,
      otp: f.getCode(),
      newPassword: password,
    }),
  );
  assert.equal(f.state.user.password_hash, "old");
});
test("cooldown and resend invalidate old request", async () => {
  const f = fixture(),
    r = await f.service.request("test@example.com"),
    otp = f.getCode();
  const c = await f.service.request("0901234567");
  assert.equal(c.requestId, r.requestId);
  assert.equal(f.state.otps.length, 1);
  f.state.otps[0].created_at -= 61000;
  const n = await f.service.request("0901234567");
  assert.notEqual(n.requestId, r.requestId);
  assert.ok(f.state.otps[0].used_at);
  await assert.rejects(
    f.service.complete({ requestId: r.requestId, otp, newPassword: password }),
  );
});
test("unknown or phone-only account issues no OTP", async () => {
  const f = fixture();
  await f.service.request("missing@example.com");
  assert.equal(f.state.otps.length, 0);
  f.state.user.email = null;
  await f.service.request("0901234567");
  assert.equal(f.state.otps.length, 0);
});
test("failed SMTP invalidates request", async () => {
  const f = fixture();
  f.failMail();
  await assert.rejects(f.service.request("test@example.com"), /Chưa gửi/);
  assert.equal(f.state.otps[0].delivery_status, "failed");
  assert.ok(f.state.otps[0].used_at);
});
test("disabled account cannot be reactivated", async () => {
  const f = fixture(),
    r = await f.service.request("test@example.com");
  f.state.user.status = "disabled";
  await assert.rejects(
    f.service.complete({
      requestId: r.requestId,
      otp: f.getCode(),
      newPassword: password,
    }),
  );
  assert.equal(f.state.user.status, "disabled");
});
test("weak password rejected without consuming OTP", async () => {
  const f = fixture(),
    r = await f.service.request("test@example.com");
  await assert.rejects(
    f.service.complete({
      requestId: r.requestId,
      otp: f.getCode(),
      newPassword: "123456",
    }),
  );
  assert.equal(f.state.otps[0].used_at, null);
});

test("SMS resets phone-only account without requiring email", async () => {
  const f = fixture();
  f.state.user.email = null;
  const r = await f.service.request("0901234567", "sms");
  assert.equal(f.state.otps[0].delivery_channel, "sms");
  assert.equal(Object.hasOwn(r, "otp"), false);
  await f.service.complete({
    requestId: r.requestId,
    otp: f.getCode(),
    newPassword: password,
  });
  assert.ok(await bcrypt.compare(password, f.state.user.password_hash));
  assert.equal(f.notices.length, 2);
});
test("SMS rejects unsupported channel and enforces global cooldown across channels", async () => {
  const f = fixture();
  await assert.rejects(f.service.request("0901234567", "call"));
  assert.equal(f.state.otps.length, 0);
  await f.service.request("0901234567", "sms");
  await assert.rejects(
    f.service.request("test@example.com", "email"),
    (e) => e.status === 429,
  );
  assert.equal(f.state.otps.length, 1);
});
test("SMS provider failure invalidates request and retry cannot return it as sent", async () => {
  const f = fixture();
  f.failMail();
  await assert.rejects(
    f.service.request("0901234567", "sms"),
    (e) => e.status === 503,
  );
  assert.equal(f.state.otps[0].delivery_status, "failed");
  assert.ok(f.state.otps[0].used_at);
  await assert.rejects(
    f.service.request("0901234567", "sms"),
    (e) => e.status === 429,
  );
});
test("SMS 24-hour cap survives old codes and email can still be used", async () => {
  const f = fixture();
  for (let i = 0; i < 5; i++) {
    await f.service.request("0901234567", "sms");
    f.state.otps.at(-1).created_at -= 61000;
  }
  await assert.rejects(
    f.service.request("0901234567", "sms"),
    (e) => e.status === 429,
  );
  assert.equal(f.state.otps.length, 5);
  const r = await f.service.request("test@example.com", "email");
  assert.ok(r.requestId);
  assert.equal(f.state.otps.at(-1).delivery_channel, "email");
});

// Nhật ký ghi một yêu cầu tạo mã; không ghi lại khi đang cooldown, không lộ OTP.
test("OTP request audit records channel once without secrets", async () => {
  const f = fixture();
  await f.service.request("test@example.com");
  assert.deepEqual(f.state.logs, [{ user_id: 1, event_type: "password_reset_requested", detail: "channel=email" }]);
  await f.service.request("test@example.com");
  assert.equal(f.state.logs.length, 1);
  await f.service.request("missing@example.com");
  assert.equal(f.state.logs.length, 1);
});
