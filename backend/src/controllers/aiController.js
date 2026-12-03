import { rateLimit } from "../middleware/rateLimit.js";
import crypto from "node:crypto";
import {
  buildPersonalFinanceAnswer,
  getPersonalFinanceSummary,
} from "../services/aiFinance.js";

const serviceUrl = () =>
  (process.env.AI_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");

function signAiIdentity(userId) {
  const secret = process.env.AI_INTERNAL_SECRET;
  if (!secret)
    return null;
  const payload = Buffer.from(JSON.stringify({
    userId: String(userId),
    expiresAt: Date.now() + 120_000,
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function verifyAiIdentity(identity) {
  const secret = process.env.AI_INTERNAL_SECRET;
  if (!secret || typeof identity !== "string")
    return null;
  const parts = identity.split(".");
  if (parts.length !== 2)
    return null;
  const [payload, signature] = parts;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
  )
    return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!claims.userId || !Number.isInteger(claims.expiresAt) || claims.expiresAt < Date.now())
      return null;
    return String(claims.userId);
  } catch {
    return null;
  }
}

export {
  buildPersonalFinanceAnswer,
  detectPersonalFinanceQuestion,
} from "../services/aiFinance.js";

async function forward(path, { timeoutMs = 190_000, ...options } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${serviceUrl()}${path}`, {
      ...options,
      signal: controller.signal,
    });
    let data;
    try {
      data = await response.json();
    } catch (error) {
      console.error("[AI proxy] AI service returned invalid JSON", {
        path,
        status: response.status,
        contentType: response.headers.get("content-type"),
        error: error.message,
      });
      data = {};
    }
    if (!response.ok) {
      console.error("[AI proxy] AI service returned an error", {
        path,
        status: response.status,
        message: data.error || data.message || "No error message provided",
      });
    }
    return { response, data };
  } catch (error) {
    const code = error.cause?.code || error.code;
    console.error("[AI proxy] Request to AI service failed", {
      path,
      code: code || "UNKNOWN",
      name: error.name,
      message: error.message,
    });
    return {
      response: null,
      data: {
        error:
          error.name === "AbortError"
            ? "AI xử lý quá lâu. Vui lòng thử lại."
            : code === "ECONNREFUSED"
              ? "Không kết nối được AI service (ECONNREFUSED). Hãy khởi động AI service trong thư mục AI."
              : "Không kết nối được AI service. Hãy kiểm tra log backend và trạng thái AI.",
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function aiHealth(req, res) {
  const { response, data } = await forward("/api/health", { timeoutMs: 5_000 });
  if (!response)
    return res.status(503).json({ status: "unavailable", message: data.error });
  return res.status(response.ok ? 200 : 503).json(data);
}

export const aiChatLimit = rateLimit({ limit: 20 });

export async function aiInternalFinance(req, res) {
  if (
    !process.env.AI_INTERNAL_SECRET ||
    req.headers["x-ai-internal-secret"] !== process.env.AI_INTERNAL_SECRET
  )
    return res.status(401).json({ error: "Truy cập nội bộ không hợp lệ." });
  const identity = req.body?.identity;
  const question = req.body?.question;
  const userId = verifyAiIdentity(identity);
  if (!userId)
    return res.status(401).json({ error: "Danh tính AI nội bộ không hợp lệ." });
  if (typeof question !== "string" || !question.trim())
    return res.status(400).json({ error: "Thiếu câu hỏi tài chính." });
  if (question.trim().length > 5000)
    return res.status(400).json({ error: "Câu hỏi tối đa 5000 ký tự." });

  try {
    const summary = await getPersonalFinanceSummary(userId, question.trim());
    return res.json({
      answer: buildPersonalFinanceAnswer(summary, question.trim()),
      summary,
      sources: [{ source: "Dữ liệu tài chính của tài khoản đang đăng nhập" }],
    });
  } catch (error) {
    console.error("[AI internal finance] Failed", error);
    return res.status(503).json({
      error: "Không thể truy xuất dữ liệu tài chính lúc này.",
    });
  }
}

export async function aiChat(req, res) {
  const question = req.body?.question;
  if (typeof question !== "string" || !question.trim())
    return res.status(400).json({ message: "Vui lòng nhập câu hỏi." });
  if (question.trim().length > 5000)
    return res.status(400).json({ message: "Câu hỏi tối đa 5000 ký tự." });

  const trimmedQuestion = question.trim();
  if (!req.user?.id)
    return res.status(401).json({ message: "Vui lòng đăng nhập." });
  const identity = signAiIdentity(req.user.id);
  if (!identity)
    return res.status(503).json({
      message: "Cấu hình AI nội bộ chưa được thiết lập.",
    });

  const { response, data } = await forward("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: trimmedQuestion, identity }),
  });
  if (!response) return res.status(503).json({ message: data.error });
  if (!response.ok)
    return res.status(response.status).json({
      message: data.error || "AI chưa thể trả lời lúc này. Vui lòng thử lại.",
    });
  if (typeof data.answer !== "string")
    return res.status(502).json({
      message: "AI trả về dữ liệu không hợp lệ. Vui lòng thử lại.",
    });
  return res.json({
    answer: data.answer,
    summary: data.summary || data.finance || null,
    finance: data.finance || data.summary || null,
    type: data.type || null,
    sources: Array.isArray(data.sources) ? data.sources : [],
  });
}
