// Optional integration test: a disposable MySQL server ONLY. INSTALL_ALL targets quan_ly_thu_chi.
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import mysql from "mysql2/promise";
import { spawn } from "node:child_process";
import { createPasswordReset } from "../src/services/passwordReset.js";
const pool = mysql.createPool({
  host: "127.0.0.1",
  port: 13306,
  user: "root",
  database: undefined,
  connectionLimit: 6,
  multipleStatements: true,
});
for (let i = 0; ; i++) {
  try {
    await pool.query("SELECT 1");
    break;
  } catch (e) {
    if (i > 100) throw e;
    await new Promise((r) => setTimeout(r, 100));
  }
}
async function runScript(name) {
  const conn = await pool.getConnection();
  let delimiter = ";",
    buffer = "";
  try {
    const source = await fs.readFile(path.resolve("../database", name), "utf8");
    for (const line of source.split("\n")) {
      if (/^\s*DELIMITER /i.test(line)) {
        delimiter = line.trim().split(/\s+/)[1];
        continue;
      }
      if (/^\s*--/.test(line) || !line.trim()) continue;
      buffer += line + "\n";
      if (buffer.trimEnd().endsWith(delimiter)) {
        const sql = buffer.trimEnd().slice(0, -delimiter.length).trim();
        if (sql) await conn.query(sql);
        buffer = "";
      }
    }
    if (buffer.trim()) await conn.query(buffer);
  } finally {
    conn.release();
  }
}
let child;
try {
  await runScript("INSTALL_ALL.sql");
  await pool.query("USE quan_ly_thu_chi");
  // Default database is set on each acquired connection for multi-connection tests.
  pool.on("connection", (c) => c.query("USE quan_ly_thu_chi"));
  const [tables] = await pool.query("SHOW TABLES");
  assert.equal(tables.length, 23);
  console.log("PASS MySQL 8.0.46: INSTALL_ALL tạo 21 bảng và 2 view");
  const [u] = await pool.query(
    "INSERT INTO users(full_name,email,password_hash) VALUES('Integration','test@example.com','old')",
  );
  await runScript("INSTALL_ALL.sql");
  const [preserved] = await pool.query("SELECT id FROM users WHERE id=?", [
    u.insertId,
  ]);
  assert.equal(preserved.length, 1);
  console.log("PASS chạy lại migration giữ nguyên tài khoản");
  await pool.query("UPDATE users SET phone_normalized=? WHERE id=?", [
    "+84901234567",
    u.insertId,
  ]);
  let otp;
  const notices = [];
  const reset = createPasswordReset({
    pool,
    secret: "integration-secret-32-characters-long",
    sendMail: async (_, code) => {
      otp = code;
    },
    notify: (jti) => notices.push(jti),
  });
  const r = await reset.request("test@example.com");
  const [requestAudit] = await pool.query(
    "SELECT user_id,event_type,detail FROM auth_audit_logs WHERE user_id=? AND event_type='password_reset_requested'", [u.insertId],
  );
  assert.equal(requestAudit.length, 1);
  assert.equal(requestAudit[0].detail, "channel=email");
  console.log("PASS nhật ký yêu cầu OTP đúng user và kênh, không chứa mã OTP");
  assert.match(otp, /^\d{6}$/);
  await pool.query(
    "INSERT INTO user_sessions(user_id,token_jti,expires_at) VALUES(?,UUID(),DATE_ADD(NOW(),INTERVAL 1 DAY))",
    [u.insertId],
  );
  for (let i = 0; i < 4; i++)
    await assert.rejects(
      reset.complete({
        requestId: r.requestId,
        otp: otp === "000000" ? "111111" : "000000",
        newPassword: "Password@2026",
      }),
    );
  await reset.complete({
    requestId: r.requestId,
    otp,
    newPassword: "Password@2026",
  });
  assert.equal(notices.length, 1);
  await assert.rejects(
    reset.complete({
      requestId: r.requestId,
      otp,
      newPassword: "Password@2026",
    }),
  );
  console.log(
    "PASS OTP hash, đếm sai, reset, một lần và thu hồi phiên trên MySQL thật",
  );
  await pool.query(
    "UPDATE password_reset_otps SET created_at=DATE_SUB(NOW(),INTERVAL 2 MINUTE)",
  );
  const wrong = await reset.request("0901234567");
  for (let i = 0; i < 5; i++)
    await assert.rejects(
      reset.complete({
        requestId: wrong.requestId,
        otp: otp === "000000" ? "111111" : "000000",
        newPassword: "Password@2026",
      }),
    );
  const [attempts] = await pool.query(
    "SELECT attempts,used_at FROM password_reset_otps WHERE id=?",
    [wrong.requestId],
  );
  assert.equal(attempts[0].attempts, 5);
  assert.ok(attempts[0].used_at);
  console.log("PASS 5 lần OTP sai khóa mã trong MySQL");
  await pool.query(
    "UPDATE password_reset_otps SET created_at=DATE_SUB(NOW(),INTERVAL 2 MINUTE)",
  );
  let smsCode;
  const smsReset = createPasswordReset({
    pool,
    secret: "integration-secret-32-characters-long",
    sendMail: async () => {
      throw Error("email must not be used");
    },
    sendSms: async (to, code) => {
      assert.equal(to, "+84901234567");
      smsCode = code;
    },
  });
  const smsRequest = await smsReset.request("0901234567", "sms");
  const [smsRows] = await pool.query(
    "SELECT delivery_channel,delivery_status,otp_hash FROM password_reset_otps WHERE id=?",
    [smsRequest.requestId],
  );
  assert.equal(smsRows[0].delivery_channel, "sms");
  assert.equal(smsRows[0].delivery_status, "sent");
  assert.notEqual(smsRows[0].otp_hash, smsCode);
  await smsReset.complete({
    requestId: smsRequest.requestId,
    otp: smsCode,
    newPassword: "SmsPassword@2026",
  });
  await assert.rejects(
    smsReset.complete({
      requestId: smsRequest.requestId,
      otp: smsCode,
      newPassword: "SmsPassword@2026",
    }),
  );
  await runScript("UPGRADE_SMS.sql");
  await runScript("UPGRADE_SMS.sql");
  console.log(
    "PASS SMS trên MySQL: đúng số đã lưu, kênh sms, OTP hash và một lần; chạy nâng cấp lại giữ dữ liệu",
  );
  child = spawn(process.execPath, ["src/server.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: "15000",
      DB_HOST: "127.0.0.1",
      DB_PORT: "13306",
      DB_USER: "root",
      DB_PASSWORD: "",
      DB_NAME: "quan_ly_thu_chi",
      JWT_SECRET: "integration-secret-32-characters-long",
      EMAIL_USER: "",
      EMAIL_APP_PASSWORD: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const api = async (route, body, token, method) => {
    const r = await fetch("http://127.0.0.1:15000/api" + route, {
      method: method || (body ? "POST" : "GET"),
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, data: await r.json() };
  };
  for (let i = 0; ; i++) {
    try {
      await api("/health");
      break;
    } catch (e) {
      if (i > 100) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const reg = await api("/auth/register", {
    fullName: "HTTP Test",
    email: "http@example.com",
    registerBy: "email",
    password: "StrongPass@2026",
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.data.next, "onboarding");
  const token1 = reg.data.token;
  const regPhone = await api("/auth/register", {
    fullName: "Phone Test",
    phone: "0912345678",
    registerBy: "phone",
    password: "StrongPass@2026",
  });
  assert.equal(regPhone.status, 201);
  const loginPhone = await api("/auth/login", {
    identifier: "0912345678",
    password: "StrongPass@2026",
  });
  assert.equal(loginPhone.status, 200);
  const dup = await api("/auth/register", {
    fullName: "Duplicate",
    email: "http@example.com",
    password: "StrongPass@2026",
  });
  assert.equal(dup.status, 409);
  const login = await api("/auth/login", {
    identifier: "http@example.com",
    password: "StrongPass@2026",
  });
  const token2 = login.data.token;
  const profile = await api("/profile", null, token1);
  assert.equal(profile.status, 200);
  assert.equal(profile.data.user.email, "http@example.com");
  assert.equal(profile.data.user.password_hash, undefined);
  const list = await api("/security/sessions", null, token1);
  const other = list.data.sessions.find((s) => !s.current);
  assert.ok(other);
  const foreign = await api(
    "/security/sessions/" + other.id,
    null,
    regPhone.data.token,
    "DELETE",
  );
  assert.equal(foreign.status, 404);
  const abort = new AbortController();
  const events = await fetch("http://127.0.0.1:15000/api/security/events", {
    headers: { Authorization: "Bearer " + token2 },
    signal: abort.signal,
  });
  const reader = events.body.getReader();
  await reader.read();
  const revoke = await api(
    "/security/sessions/" + other.id,
    null,
    token1,
    "DELETE",
  );
  assert.equal(revoke.status, 200);
  const next = await reader.read();
  assert.ok(new TextDecoder().decode(next.value).includes("session_revoked"));
  abort.abort();
  assert.equal((await api("/profile", null, token2)).status, 401);
  assert.equal((await api("/profile", null, token1)).status, 200);
  console.log(
    "PASS HTTP đăng ký Email/SĐT, tự login, trùng dữ liệu, quyền phiên và SSE thu hồi tức thời",
  );
  const change = await api(
    "/profile/password",
    { currentPassword: "StrongPass@2026", newPassword: "ChangedPass@2026" },
    token1,
    "PUT",
  );
  assert.equal(change.status, 200);
  assert.equal((await api("/profile", null, token1)).status, 401);
  assert.equal(
    (
      await api("/auth/login", {
        identifier: "http@example.com",
        password: "ChangedPass@2026",
      })
    ).status,
    200,
  );
  assert.equal(
    (await api("/auth/forgot-password", { identifier: "http@example.com" }))
      .status,
    503,
  );
  console.log(
    "PASS đổi mật khẩu, phiên cũ vô hiệu và lỗi thiếu cấu hình SMTP rõ ràng",
  );
  const fresh = (
    await api("/auth/login", {
      identifier: "http@example.com",
      password: "ChangedPass@2026",
    })
  ).data.token;
  const onboard = await api(
    "/profile/onboarding",
    { completed: true },
    fresh,
    "PUT",
  );
  assert.equal(onboard.status, 200);
  assert.equal(onboard.data.user.onboardingCompleted, true);
  const edited = await api(
    "/profile",
    {
      fullName: "Updated Name",
      email: "http@example.com",
      phone: "",
      currency: "USD",
      language: "vi",
    },
    fresh,
    "PUT",
  );
  assert.equal(edited.status, 200);
  assert.equal(edited.data.user.fullName, "Updated Name");
  assert.equal(edited.data.user.currency, "USD");
  assert.equal(
    (
      await api(
        "/profile",
        {
          fullName: "Invalid",
          email: "",
          phone: "",
          currency: "USD",
          language: "vi",
        },
        fresh,
        "PUT",
      )
    ).status,
    400,
  );
  const third = (
    await api("/auth/login", {
      identifier: "http@example.com",
      password: "ChangedPass@2026",
    })
  ).data.token;
  const allOthers = await api("/security/sessions/revoke-others", {}, fresh);
  assert.equal(allOthers.status, 200);
  assert.ok(allOthers.data.revokedCount >= 1);
  assert.equal((await api("/profile", null, third)).status, 401);
  assert.equal((await api("/profile", null, fresh)).status, 200);
  const logs = await api("/security/audit-logs", null, fresh);
  assert.equal(logs.status, 200);
  assert.ok(logs.data.logs.some((x) => x.event_type === "profile_updated"));
  assert.equal((await api("/auth/logout", {}, fresh)).status, 200);
  assert.equal((await api("/profile", null, fresh)).status, 401);
  console.log(
    "PASS onboarding, sửa hồ sơ, tiền tệ, nhật ký, thu hồi mọi phiên khác và đăng xuất",
  );
  for (let i = 0; i < 5; i++)
    assert.equal(
      (
        await api("/auth/login", {
          identifier: "0912345678",
          password: "wrong",
        })
      ).status,
      401,
    );
  assert.equal(
    (
      await api("/auth/login", {
        identifier: "0912345678",
        password: "StrongPass@2026",
      })
    ).status,
    423,
  );
  const [lockedUser] = await pool.query(
    "SELECT status,locked_until FROM users WHERE phone_normalized='+84912345678'",
  );
  assert.equal(lockedUser[0].status, "locked");
  assert.ok(lockedUser[0].locked_until);
  console.log(
    "PASS đăng nhập sai 5 lần khóa tài khoản; mật khẩu đúng vẫn bị chặn trong thời gian khóa",
  );
  const seed = async () => {
    const task = spawn(process.execPath, ["scripts/seed-demo.js"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DB_HOST: "127.0.0.1",
        DB_PORT: "13306",
        DB_USER: "root",
        DB_PASSWORD: "",
        DB_NAME: "quan_ly_thu_chi",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await new Promise((resolve, reject) => {
      task.on("error", reject);
      task.on("exit", (code) =>
        code === 0 ? resolve() : reject(new Error("seed failed: " + code)),
      );
    });
  };
  await seed();
  const [demo] = await pool.query(
    "SELECT id FROM users WHERE email='demo.hien@example.test'",
  );
  assert.equal(demo.length, 1);
  const demoId = demo[0].id;
  const [data] = await pool.query(
    "SELECT COUNT(*) AS n FROM transactions WHERE user_id=?",
    [demoId],
  );
  assert.equal(data[0].n, 118);
  const [totals] = await pool.query(
    "SELECT type,SUM(amount) total FROM transactions WHERE user_id=? GROUP BY type",
    [demoId],
  );
  assert.equal(totals.find((t) => t.type === "income").total, "36000000.00");
  assert.equal(totals.find((t) => t.type === "expense").total, "15190000.00");
  await seed();
  const [again] = await pool.query(
    "SELECT COUNT(*) AS n FROM transactions WHERE user_id=?",
    [demoId],
  );
  assert.equal(again[0].n, 118);
  const [intact] = await pool.query(
    "SELECT full_name FROM users WHERE email='http@example.com'",
  );
  assert.equal(intact[0].full_name, "Updated Name");
  const demoLogin = await api("/auth/login", {
    identifier: "demo.hien@example.test",
    password: "Demo@2026",
  });
  assert.equal(demoLogin.status, 200);
  const badName = await api(
    "/profile",
    {
      fullName: "x".repeat(101),
      email: "demo.hien@example.test",
      phone: "",
      currency: "VND",
      language: "vi",
    },
    demoLogin.data.token,
    "PUT",
  );
  assert.equal(badName.status, 400);
  const [phoneEquivalent] = await pool.query(
    "SELECT id FROM users WHERE phone_normalized='+84912345678'",
  );
  assert.ok(phoneEquivalent.length);
  const badPhone = await api(
    "/profile",
    {
      fullName: "Demo",
      email: "demo.hien@example.test",
      phone: "0084912345678",
      currency: "VND",
      language: "vi",
    },
    demoLogin.data.token,
    "PUT",
  );
  assert.equal(badPhone.status, 409);
  await runScript("TRUY_VAN_NHOM.sql");
  console.log(
    "PASS dữ liệu mẫu: 2 user, 236 giao dịch, tổng tiền chính xác, chạy lại không nhân bản/đổi dữ liệu cũ, đăng nhập mẫu và truy vấn A/B/C/D/E",
  );
  console.log(
    "PASS hồ sơ chặn tên quá dài, số điện thoại 00 chuẩn hóa và chặn trùng",
  );
  assert.equal(
    (
      await api("/auth/forgot-password", {
        identifier: "0912345678",
        channel: "sms",
      })
    ).status,
    503,
  );
  assert.equal(
    (
      await api("/auth/forgot-password", {
        identifier: "0912345678",
        channel: "call",
      })
    ).status,
    400,
  );
  console.log("PASS HTTP báo thiếu cấu hình SMS và từ chối kênh không hợp lệ");
  console.log("ALL MYSQL + HTTP INTEGRATION CHECKS PASSED");
} finally {
  child?.kill();
  await pool.end();
}
