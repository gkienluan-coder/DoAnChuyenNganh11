// Tiền DECIMAL(18,2): đổi sang số nguyên "xu" (BigInt) để cộng/so sánh chính xác, không dùng float.
const MAX_CENTS = 999999999999999999n; // 9.999.999.999.999.999,99

export function normalizeMoneyInput(value) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    value = String(value);
  }
  if (typeof value !== "string") return null;
  const input = value.trim().replace(/[\s\u00a0]/g, "");
  const grouped = /^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(input);
  if (grouped)
    return `${grouped[1].replace(/\./g, "")}${grouped[2] ? `.${grouped[2]}` : ""}`;
  const commaDecimal = /^(\d{1,16}),(\d{1,2})$/.exec(input);
  if (commaDecimal) return `${commaDecimal[1]}.${commaDecimal[2]}`;
  if (!/^\d{1,16}(?:\.\d{1,2})?$/.test(input)) return null;
  return input;
}

export function toCents(value) {
  const normalized = normalizeMoneyInput(value);
  if (normalized === null) return null;
  const m = /^(\d{1,16})(?:\.(\d{1,2}))?$/.exec(normalized);
  if (!m) return null;
  const cents = BigInt(m[1]) * 100n + BigInt((m[2] || "").padEnd(2, "0"));
  return cents <= MAX_CENTS ? cents : null;
}

// mysql2 trả DECIMAL dạng chuỗi ("2500000.00"); dùng hàm này để đọc lại.
export function fromDb(value) {
  return toCents(String(value ?? "0")) ?? 0n;
}

export function fromCents(cents) {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const s = abs.toString().padStart(3, "0");
  return `${negative ? "-" : ""}${s.slice(0, -2)}.${s.slice(-2)}`;
}

// Phần trăm part/whole, làm tròn xuống 1 chữ số thập phân. whole <= 0 trả 0.
export function percent(partCents, wholeCents) {
  if (wholeCents <= 0n) return 0;
  return Number((partCents * 1000n) / wholeCents) / 10;
}
