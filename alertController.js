import { fromCents, percent } from "./money.js";

export const CURRENCIES = ["VND", "USD"];

// "2026-10" hoặc "2026-10-01" -> { first: "2026-10-01" }. Ngày khác 01 bị từ chối (CHECK DAY(month)=1).
export function parseMonth(value) {
  if (typeof value !== "string") return null;
  const m = /^(\d{4})-(0[1-9]|1[0-2])(?:-01)?$/.exec(value.trim());
  if (!m) return null;
  const year = Number(m[1]);
  if (year < 2000 || year > 2100) return null;
  return { first: `${m[1]}-${m[2]}-01` };
}

export function currentMonth(now = new Date()) {
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  return `${now.getFullYear()}-${mm}-01`;
}

export function todayString(now = new Date()) {
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${mm}-${dd}`;
}

// YYYY-MM-DD hợp lệ thật (không chấp nhận 2026-02-30).
export function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// warning_percent: số nguyên 1–100, mặc định 80.
export function parseWarningPercent(value) {
  if (value === undefined || value === null || value === "") return 80;
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : null;
}

// Từ warning% trở lên báo "near"; vượt hạn mức (spent > limit) báo "exceeded".
// Đúng 100% vẫn là "near", đúng quy ước của đề tài.
export function budgetStatus(spentCents, limitCents, warningPercent) {
  let status = "ok";
  if (spentCents > limitCents) status = "exceeded";
  else if (spentCents * 100n >= limitCents * BigInt(warningPercent))
    status = "near";
  return {
    status,
    usedPercent: percent(spentCents, limitCents),
    remaining: fromCents(limitCents - spentCents),
  };
}

// Tiến độ = tổng deposit - tổng withdraw (đã tính sẵn trong savedCents).
export function goalProgress(savedCents, targetCents, deadline, today) {
  const achieved = savedCents >= targetCents;
  const pct = Math.min(percent(savedCents < 0n ? 0n : savedCents, targetCents), 100);
  const remainingCents = targetCents - savedCents;
  let status = "active";
  if (achieved) status = "achieved";
  else if (deadline && deadline < today) status = "overdue";
  return {
    saved: fromCents(savedCents),
    percent: pct,
    remaining: fromCents(remainingCents > 0n ? remainingCents : 0n),
    status,
  };
}

export function cleanText(value, max) {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t && t.length <= max ? t : null;
}

export function isId(value) {
  return typeof value === "string" ? /^[1-9]\d{0,17}$/.test(value) : false;
}
