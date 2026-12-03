import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, useLocation, useNavigate } from "react-router-dom";
import {
  WalletCards,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  Mail,
  Phone,
  CheckCircle2,
  UserRound,
  KeyRound,
  MonitorSmartphone,
  History,
  LogOut,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  MessageCircle,
  X,
  Send,
  Search,
  Plus,
  Pencil,
  Trash2,
  ChevronLeft,
  ChevronRight,
  FileDown,
} from "lucide-react";
import "./styles.css";
import "./workspace.css";
const API = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
const token = () => localStorage.getItem("token");
function dateInputValue(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function defaultCustomExportConfig() {
  const today = new Date();
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  return {
    dataTypes: ["income", "expense"],
    from: dateInputValue(monthStart),
    to: dateInputValue(today),
    fields: ["date", "amount", "category", "note", "type", "wallet"],
    filters: {
      categoryId: "",
      walletId: "",
      type: "",
      minAmount: "",
      maxAmount: "",
    },
    sortBy: "date",
    sortDirection: "desc",
    fileName: `so-thu-chi-${dateInputValue(today)}`,
  };
}
function isValidCustomExportPreset(config) {
  const dataTypes = ["income", "expense", "budget", "category", "wallet"];
  const fields = ["date", "amount", "category", "note", "type", "wallet"];
  const filterKeys = ["categoryId", "walletId", "type", "minAmount", "maxAmount"];
  return (
    config &&
    Array.isArray(config.dataTypes) &&
    config.dataTypes.length > 0 &&
    config.dataTypes.every((type) => dataTypes.includes(type)) &&
    new Set(config.dataTypes).size === config.dataTypes.length &&
    Array.isArray(config.fields) &&
    config.fields.every((field) => fields.includes(field)) &&
    new Set(config.fields).size === config.fields.length &&
    typeof config.from === "string" &&
    typeof config.to === "string" &&
    config.filters &&
    typeof config.filters === "object" &&
    !Array.isArray(config.filters) &&
    Object.keys(config.filters).every((key) => filterKeys.includes(key)) &&
    Object.values(config.filters).every((value) => typeof value === "string") &&
    ["date", "amount"].includes(config.sortBy) &&
    ["asc", "desc"].includes(config.sortDirection) &&
    typeof config.fileName === "string"
  );
}
async function api(path, options = {}) {
  let r;
  try {
    r = await fetch(API + path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
        ...(options.headers || {}),
      },
    });
  } catch {
    throw new Error(
      "Không kết nối được máy chủ. Kiểm tra cửa sổ backend và MySQL đang chạy.",
    );
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && token() && !path.startsWith("/auth/"))
      window.dispatchEvent(new Event("auth-expired"));
    throw new Error(d.message || "Có lỗi xảy ra.");
  }
  return d;
}

function browserName(ua = "") {
  return /Edg\//.test(ua)
    ? "Microsoft Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Trình duyệt khác";
}
function auditName(type) {
  return (
    {
      register: "Đăng ký",
      login_success: "Đăng nhập thành công",
      login_failed: "Đăng nhập thất bại",
      logout: "Đăng xuất",
      profile_updated: "Cập nhật hồ sơ",
      password_changed: "Đổi mật khẩu",
      session_revoked: "Thu hồi phiên",
      password_reset: "Đặt lại mật khẩu",
    }[type] || type
  );
}

function CurrencyTotals({ rows, emptyText = "Chưa có dữ liệu" }) {
  if (!rows?.length) return <p className="dashboardEmpty">{emptyText}</p>;
  return (
    <div className="currencyTotals">
      {rows.map(({ currency, amount }) => (
        <strong key={currency}>{formatMoney(amount, currency)}</strong>
      ))}
    </div>
  );
}

function formatMoney(amount, currency = "VND") {
  if (currency === "VND") {
    const value = String(amount ?? "0").trim();
    const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
    if (!match) return "0 ₫";
    const integer = new Intl.NumberFormat("vi-VN", {
      maximumFractionDigits: 0,
    }).format(BigInt(match[2]));
    const fraction = (match[3] || "").replace(/0+$/, "");
    return `${match[1]}${integer}${fraction ? `,${fraction}` : ""} ₫`;
  }
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(amount || 0));
}

function normalizeMoneyInput(value) {
  const input = String(value ?? "")
    .trim()
    .replace(/[\s\u00a0]/g, "");
  const grouped = /^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(input);
  if (grouped)
    return `${grouped[1].replace(/\./g, "")}${grouped[2] ? `.${grouped[2]}` : ""}`;
  const commaDecimal = /^(\d{1,16}),(\d{1,2})$/.exec(input);
  if (commaDecimal) return `${commaDecimal[1]}.${commaDecimal[2]}`;
  return /^\d{1,16}(?:\.\d{1,2})?$/.test(input) ? input : null;
}

function formatMoneyInput(amount, currency = "VND") {
  const value = String(amount ?? "0");
  if (currency !== "VND") return value;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return value;
  const integer = new Intl.NumberFormat("vi-VN", {
    maximumFractionDigits: 0,
  }).format(BigInt(match[1]));
  const fraction = (match[2] || "").replace(/0+$/, "");
  return `${integer}${fraction ? `,${fraction}` : ""}`;
}

function comparisonLabel(rows) {
  if (!rows?.length) return "Kỳ trước chưa có dữ liệu";
  return rows
    .map((row) => {
      const delta = String(row.delta);
      const negative = delta.startsWith("-");
      const nonZero = /[1-9]/.test(delta);
      const change =
        row.percent === null
          ? "mới phát sinh"
          : `${!negative && nonZero ? "+" : ""}${row.percent}%`;
      return `${row.currency}: ${nonZero ? (negative ? "giảm" : "tăng") : "không đổi"} ${formatMoney(delta.replace(/^-/, ""), row.currency)} (${change})`;
    })
    .join(" · ");
}

function moneyNumber(value) {
  const text = String(value ?? "0").replace(/,/g, ".");
  const number = Number(text);
  return Number.isFinite(number) ? number : 0;
}

function formatChatMoney(value, currency = "VND") {
  const number = moneyNumber(value);
  if (currency === "VND") {
    return `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(number)} ₫`;
  }
  return `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(number)} ${currency}`;
}

function ChatDataVisualization({ summary }) {
  if (!summary) return null;
  const comparison = Array.isArray(summary.comparison) ? summary.comparison : [];
  const categoryRows = Array.isArray(summary.categorySpending)
    ? summary.categorySpending
    : Array.isArray(summary.topCategories)
      ? summary.topCategories
      : [];
  const transactions = Array.isArray(summary.transactions) ? summary.transactions : [];
  const forecast = Array.isArray(summary.forecast) ? summary.forecast : [];
  const totals = Array.isArray(summary.totals) ? summary.totals : [];
  if (!comparison.length && !categoryRows.length && !transactions.length && !forecast.length && !totals.length)
    return null;

  const maxComparison = Math.max(
    1,
    ...comparison.flatMap((row) => [
      moneyNumber(row.currentIncome),
      moneyNumber(row.previousIncome),
      moneyNumber(row.currentExpense),
      moneyNumber(row.previousExpense),
    ]),
  );
  const maxCategory = Math.max(1, ...categoryRows.map((row) => moneyNumber(row.amount)));
  const categoryColors = ["#118268", "#e58b2a", "#5577d8", "#d55353", "#7a64bd", "#6aa83f"];
  const categoryPieStyle = (() => {
    if (!categoryRows.length) return undefined;
    let cursor = 0;
    const segments = categoryRows.map((row, index) => {
      const share = categoryRows.reduce((sum, item) => sum + moneyNumber(item.amount), 0)
        ? (moneyNumber(row.amount) / categoryRows.reduce((sum, item) => sum + moneyNumber(item.amount), 0)) * 100
        : 0;
      const start = cursor;
      cursor += share;
      return `${categoryColors[index % categoryColors.length]} ${start}% ${cursor}%`;
    });
    return { background: `conic-gradient(${segments.join(", ")})` };
  })();

  return (
    <div className="chatVisualization">
      {totals.length > 0 && (
        <div className="chatDataSection">
          <strong>Bảng thu chi</strong>
          <div className="chatTableWrap">
            <table className="chatTable">
              <thead><tr><th>Tiền tệ</th><th>Thu</th><th>Chi</th><th>Còn lại</th><th>Số GD</th></tr></thead>
              <tbody>
                {totals.map((row) => (
                  <tr key={row.currency}>
                    <td>{row.currency}</td>
                    <td className="chatIncome">{formatChatMoney(row.income, row.currency)}</td>
                    <td className="chatExpense">{formatChatMoney(row.expense, row.currency)}</td>
                    <td>{formatChatMoney(row.net, row.currency)}</td>
                    <td>{row.transactionCount ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {transactions.length > 0 && (
        <div className="chatDataSection">
          <strong>Giao dịch thực tế</strong>
          <div className="chatTableWrap">
            <table className="chatTable">
              <thead><tr><th>Thời gian</th><th>Loại</th><th>Danh mục</th><th>Số tiền</th><th>Ghi chú</th></tr></thead>
              <tbody>
                {transactions.map((row, index) => (
                  <tr key={`${row.date}-${row.time}-${index}`}>
                    <td>{row.date}{row.time ? ` ${row.time}` : ""}</td>
                    <td>{row.type === "income" ? "Thu" : "Chi"}</td>
                    <td>{row.category}</td>
                    <td className={row.type === "income" ? "chatIncome" : "chatExpense"}>{formatChatMoney(row.amount, row.currency)}</td>
                    <td>{row.note || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {comparison.length > 0 && (
        <div className="chatDataSection">
          <strong>Biểu đồ so sánh thu chi</strong>
          <div className="chatBarChart" role="img" aria-label="Biểu đồ cột so sánh thu nhập và chi tiêu">
            {comparison.map((row) => (
              <div className="chatBarGroup" key={row.currency}>
                <div className="chatBars">
                  <div className="chatBar current" style={{ height: `${Math.max(4, moneyNumber(row.currentIncome) / maxComparison * 100)}%` }} title={`Thu ${formatChatMoney(row.currentIncome, row.currency)}`} />
                  <div className="chatBar previous" style={{ height: `${Math.max(4, moneyNumber(row.previousIncome) / maxComparison * 100)}%` }} title={`Thu kỳ trước ${formatChatMoney(row.previousIncome, row.currency)}`} />
                  <div className="chatBar expense" style={{ height: `${Math.max(4, moneyNumber(row.currentExpense) / maxComparison * 100)}%` }} title={`Chi ${formatChatMoney(row.currentExpense, row.currency)}`} />
                </div>
                <span>{row.currency}</span>
              </div>
            ))}
          </div>
          <div className="chatChartLegend"><span className="incomeKey">Thu hiện tại</span><span className="previousKey">Thu kỳ trước</span><span className="expenseKey">Chi hiện tại</span></div>
        </div>
      )}

      {categoryRows.length > 0 && (
        <div className="chatDataSection">
          <strong>Tỷ trọng chi theo danh mục</strong>
          <div className="chatCategoryPieWrap">
            <div className="chatCategoryPie" style={categoryPieStyle} role="img" aria-label="Biểu đồ tròn tỷ trọng chi tiêu theo danh mục" />
          </div>
          <div className="chatCategoryRows">
            {categoryRows.map((row, index) => (
              <div className="chatCategoryRow" key={`${row.name}-${row.currency}-${index}`}>
                <div className="chatCategoryLabel"><span>{row.name}</span><b>{formatChatMoney(row.amount, row.currency)}</b></div>
                <div className="chatCategoryTrack"><span style={{ width: `${Math.max(2, moneyNumber(row.amount) / maxCategory * 100)}%`, background: categoryColors[index % categoryColors.length] }} /></div>
              </div>
            ))}
          </div>
        </div>
      )}

      {forecast.length > 0 && (
        <div className="chatDataSection chatForecast">
          <strong>Dự báo cuối tháng</strong>
          {forecast.map((row) => (
            <div className="chatForecastGrid" key={row.currency}>
              <div><span>Số dư thực tế</span><b>{formatChatMoney(row.balance, row.currency)}</b></div>
              <div><span>Chi thực tế đã qua</span><b>{formatChatMoney(row.expense, row.currency)}</b></div>
              <div><span>Dự báo tổng chi</span><b>{row.sufficient ? formatChatMoney(row.projectedExpense, row.currency) : "Chưa đủ dữ liệu"}</b></div>
              <div><span>Dự báo số dư</span><b>{row.sufficient ? formatChatMoney(row.projectedBalance, row.currency) : "Chưa đủ dữ liệu"}</b></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [serviceStatus, setServiceStatus] = useState("idle");
  const [serviceMessage, setServiceMessage] = useState("");
  const nextMessageId = useRef(1);
  const messageList = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setServiceStatus("checking");
    fetch(`${API}/ai/health`)
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          const message =
            data?.message ||
            data?.error ||
            (response.status === 404
              ? "Không tìm thấy API chatbot trên backend (HTTP 404). Hãy khởi động lại backend từ thư mục backend để nạp route AI."
              : `AI chưa sẵn sàng (HTTP ${response.status}). Kiểm tra log backend.`);
          throw new Error(message);
        }
        return data;
      })
      .then(() => {
        if (active) {
          setServiceStatus("ready");
          setServiceMessage("");
        }
      })
      .catch((error) => {
        if (active) {
          setServiceStatus("unavailable");
          setServiceMessage(error.message);
        }
      });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    const openChat = () => setOpen(true);
    window.addEventListener("open-ai-chat", openChat);
    return () => window.removeEventListener("open-ai-chat", openChat);
  }, []);

  useEffect(() => {
    messageList.current?.scrollTo({
      top: messageList.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, busy]);

  const ask = async (text, assistantId) => {
    setBusy(true);
    setMessages((items) =>
      items.map((item) =>
        item.id === assistantId
          ? { ...item, content: "", loading: true, error: false, sources: [], summary: null }
          : item,
      ),
    );
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 195_000);
    try {
      let response;
      try {
        response = await fetch(`${API}/ai/chat`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
          },
          body: JSON.stringify({ question: text }),
          signal: controller.signal,
        });
      } catch (error) {
        if (error.name === "AbortError")
          throw new Error("AI xử lý quá lâu. Hãy thử gửi lại câu hỏi.");
        throw new Error(
          "Không kết nối được AI. Hãy kiểm tra backend và AI service đang chạy.",
        );
      }
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          data?.message ||
          data?.error ||
          (response.status === 404
            ? "Không tìm thấy API chatbot trên backend (HTTP 404). Hãy khởi động lại backend từ thư mục backend để nạp route AI."
            : `Chatbot gặp lỗi HTTP ${response.status}. Kiểm tra log backend để biết chi tiết.`);
        throw new Error(message);
      }
      if (typeof data?.answer !== "string")
        throw new Error(
          "Backend trả về dữ liệu không đúng định dạng cho chatbot. Kiểm tra log backend.",
        );
      setMessages((items) =>
        items.map((item) =>
          item.id === assistantId
            ? {
                ...item,
                content: data.answer,
                summary: data.summary || data.finance || null,
                sources: Array.isArray(data.sources) ? data.sources : [],
                loading: false,
                error: false,
              }
            : item,
        ),
      );
      setServiceStatus("ready");
      setServiceMessage("");
    } catch (error) {
      setServiceStatus("unavailable");
      setServiceMessage(error.message);
      setMessages((items) =>
        items.map((item) =>
          item.id === assistantId
            ? {
                ...item,
                content: error.message,
                loading: false,
                error: true,
                question: text,
              }
            : item,
        ),
      );
    } finally {
      clearTimeout(timeout);
      setBusy(false);
    }
  };

  const send = (event) => {
    event.preventDefault();
    const text = question.trim();
    if (!text || busy) return;
    const userId = nextMessageId.current++;
    const assistantId = nextMessageId.current++;
    setQuestion("");
    setMessages((items) => [
      ...items,
      { id: userId, role: "user", content: text },
      { id: assistantId, role: "assistant", content: "", loading: true },
    ]);
    ask(text, assistantId);
  };

  return (
    <div className="chatWidget">
      {open && (
        <section className="chatPanel" aria-label="Trợ lý AI">
          <header className="chatHeader">
            <div>
              <strong>Trợ lý tài chính AI</strong>
              <span
                className={`chatServiceStatus ${serviceStatus}`}
                role="status"
              >
                {serviceStatus === "checking"
                  ? "Đang kết nối..."
                  : serviceStatus === "ready"
                    ? "AI sẵn sàng"
                    : serviceStatus === "unavailable"
                        ? "RAG kiến thức chưa sẵn sàng"
                        : "Dữ liệu cá nhân & kiến thức tài chính"}
              </span>
            </div>
            <button
              className="chatClose"
              onClick={() => setOpen(false)}
              aria-label="Đóng chatbot"
            >
              <X />
            </button>
          </header>
          {serviceMessage && (
            <div className="chatServiceMessage" role="status">
              <p>{serviceMessage}</p>
              <p>
                Câu hỏi về số dư và giao dịch vẫn được trả lời từ dữ liệu tài
                khoản của bạn.
              </p>
            </div>
          )}
          <div className="chatMessages" ref={messageList} aria-live="polite">
            {messages.length === 0 && (
              <p className="chatWelcome">
                Xin chào! Bạn có thể hỏi số dư từng ví, tổng thu/chi tháng này,
                danh mục chi nhiều nhất hoặc xin gợi ý tiết kiệm dựa trên giao
                dịch. Với câu hỏi kiến thức, trợ lý sẽ tra cứu tài liệu tài
                chính.
              </p>
            )}
            {messages.map((item) => (
              <article
                className={`chatMessage ${item.role}${item.error ? " failed" : ""}`}
                key={item.id}
              >
                <div className="chatBubble">
                  {item.loading ? (
                    <span className="chatThinking">
                      <span className="chatSpinner" /> Đang xử lý câu hỏi...
                    </span>
                  ) : (
                    <span className="chatAnswer">{item.content}</span>
                  )}
                </div>
                {item.summary && (
                  <ChatDataVisualization summary={item.summary} />
                )}
                {item.sources?.length > 0 && (
                  <div className="chatSources">
                    <span>Nguồn tham khảo</span>
                    {item.sources.map((source, index) => (
                      <div key={`${source.source}-${source.chunk}-${index}`}>
                        {source.source}
                        {source.chunk != null && ` · đoạn ${source.chunk}`}
                      </div>
                    ))}
                  </div>
                )}
                {item.error && (
                  <button
                    className="chatRetry"
                    onClick={() => ask(item.question, item.id)}
                    disabled={busy}
                  >
                    Thử lại
                  </button>
                )}
              </article>
            ))}
          </div>
          <form className="chatComposer" onSubmit={send}>
            <textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form.requestSubmit();
                }
              }}
              placeholder="Nhập câu hỏi..."
              aria-label="Nhập câu hỏi cho trợ lý AI"
              maxLength={5000}
              rows={2}
              disabled={busy}
            />
            <button
              className="chatSend"
              type="submit"
              disabled={busy || !question.trim()}
              aria-label="Gửi câu hỏi"
            >
              <Send />
            </button>
          </form>
          <p className="chatHint">Enter để gửi · Shift + Enter để xuống dòng</p>
        </section>
      )}
      <button
        className="chatLauncher"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? "Đóng chatbot" : "Mở chatbot"}
        aria-expanded={open}
      >
        {open ? <X /> : <MessageCircle />}
      </button>
    </div>
  );
}

function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const initialPath = location.pathname.replace(/^\//, "");
  const [screen, setScreenState] = useState(() =>
      token() ? initialPath || "dashboard" : "auth",
    ),
    [mode, setMode] = useState("login"),
    [registerBy, setRegisterBy] = useState("email"),
    [show, setShow] = useState(false),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState("");
  const [form, setForm] = useState({
    fullName: "",
    email: "",
    phone: "",
    identifier: "",
    password: "",
  });
  const [profile, setProfile] = useState(null),
    [sessions, setSessions] = useState([]),
    [logs, setLogs] = useState([]),
    [dashboard, setDashboard] = useState(null),
    [dashboardBusy, setDashboardBusy] = useState(false),
    [wallets, setWallets] = useState([]),
    [walletForm, setWalletForm] = useState({
      name: "",
      type: "cash",
      currency: "VND",
      initialBalance: "0",
    }),
    [walletBusy, setWalletBusy] = useState(false),
    [categories, setCategories] = useState([]),
    [categoryForm, setCategoryForm] = useState({ name: "", type: "expense" }),
    [editingCategoryId, setEditingCategoryId] = useState(null),
    [categoryBusy, setCategoryBusy] = useState(false),
    [resetToken, setResetToken] = useState(""),
    [newPassword, setNewPassword] = useState(""),
    [requestId, setRequestId] = useState(""),
    [resetChannel, setResetChannel] = useState("email"),
    [dashboardPeriod, setDashboardPeriod] = useState("month"),
    [dashboardCurrency, setDashboardCurrency] = useState(""),
    [transactions, setTransactions] = useState([]),
    [transactionOptions, setTransactionOptions] = useState({
      wallets: [],
      categories: [],
    }),
    [transactionPagination, setTransactionPagination] = useState({
      page: 1,
      limit: 20,
      total: 0,
      pages: 0,
    }),
    [transactionBusy, setTransactionBusy] = useState(false),
    [transactionFilters, setTransactionFilters] = useState({
      search: "",
      type: "",
      categoryId: "",
      from: "",
      to: "",
      minAmount: "",
      maxAmount: "",
      page: 1,
    }),
    [showAddModal, setShowAddModal] = useState(false),
    [editingTransactionId, setEditingTransactionId] = useState(null),
    [transactionForm, setTransactionForm] = useState({
      type: "expense",
      amount: "",
      categoryId: "",
      walletId: "",
      date: new Date().toISOString().slice(0, 10),
      note: "",
    });
  const [exportConfig, setExportConfig] = useState(defaultCustomExportConfig);
  const [exportPreview, setExportPreview] = useState(null);
  const [exportPreviewBusy, setExportPreviewBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportPresets, setExportPresets] = useState([]);
  const [exportPresetName, setExportPresetName] = useState("");
  const [exportPresetSelected, setExportPresetSelected] = useState("");
  const setScreen = (next) => {
    setScreenState(next);
    const routeViews = [
      "dashboard",
      "wallets",
      "categories",
      "transactions",
      "income",
      "expenses",
      "reports",
      "custom-export",
      "profile",
      "password",
      "security",
      "forgot",
      "onboarding",
    ];
    const path = routeViews.includes(next) ? `/${next}` : "/";
    if (location.pathname !== path) navigate(path);
  };
  const checks = useMemo(
    () => ({
      "8–72 ký tự": form.password.length >= 8 && form.password.length <= 72,
      "Chữ hoa": /[A-Z]/.test(form.password),
      "Chữ thường": /[a-z]/.test(form.password),
      "Chữ số": /\d/.test(form.password),
      "Ký tự đặc biệt": /[^A-Za-z0-9\s]/.test(form.password),
      "Không có khoảng trắng": !/\s/.test(form.password),
    }),
    [form.password],
  );
  const clearAuth = () => {
    setProfile(null);
    setSessions([]);
    setLogs([]);
    setExportConfig(defaultCustomExportConfig());
    setExportPreview(null);
    setExportPresets([]);
    setExportPresetSelected("");
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    setScreen("auth");
    setMode("login");
    setForm((v) => ({ ...v, password: "" }));
    setNewPassword("");
    setResetToken("");
    setShow(false);
  };
  const loadProfile = async () => {
    try {
      const d = await api("/profile");
      setProfile(d.user);
      if (!d.user.onboardingCompleted && !d.user.onboardingSkipped)
        setScreen("onboarding");
    } catch (e) {
      setMsg(e.message);
    }
  };
  const loadDashboard = async () => {
    setDashboardBusy(true);
    try {
      const now = new Date();
      const quarter = Math.floor(now.getMonth() / 3) + 1;
      const query = new URLSearchParams({ period: dashboardPeriod });
      if (dashboardPeriod === "quarter") {
        query.set("year", String(now.getFullYear()));
        query.set("quarter", String(quarter));
      } else if (dashboardPeriod === "year") {
        query.set("year", String(now.getFullYear()));
      }
      const data = await api(`/dashboard?${query}`);
      setDashboard(data);
      setMsg("");
    } catch (e) {
      setMsg(e.message);
    } finally {
      setDashboardBusy(false);
    }
  };
  const loadTransactionOptions = async () => {
    try {
      setTransactionOptions(await api("/transactions/options"));
    } catch (e) {
      setMsg(e.message);
    }
  };
  const updateExportConfig = (next) => {
    setExportConfig((current) => ({ ...current, ...next }));
    setExportPreview(null);
  };
  const updateExportFilter = (key, value) => {
    setExportConfig((current) => ({
      ...current,
      filters: { ...current.filters, [key]: value },
    }));
    setExportPreview(null);
  };
  const previewExport = async () => {
    setExportPreviewBusy(true);
    setMsg("");
    try {
      const result = await api("/exports/preview", {
        method: "POST",
        body: JSON.stringify(exportConfig),
      });
      setExportPreview(result);
    } catch (error) {
      setExportPreview(null);
      setMsg(error.message);
    } finally {
      setExportPreviewBusy(false);
    }
  };
  const saveExportPreset = () => {
    const name = exportPresetName.trim();
    if (!name || name.length > 60) {
      setMsg("Tên cấu hình phải có từ 1 đến 60 ký tự.");
      return;
    }
    if (!profile?.id) {
      setMsg("Không xác định được tài khoản để lưu cấu hình.");
      return;
    }
    try {
      const next = [
        ...exportPresets.filter(
          (preset) => preset.name.toLocaleLowerCase() !== name.toLocaleLowerCase(),
        ),
        { name, config: exportConfig },
      ].slice(-20);
      localStorage.setItem(
        `custom-export-presets:${profile.id}`,
        JSON.stringify(next),
      );
      setExportPresets(next);
      setExportPresetName("");
      setMsg("✓ Đã lưu cấu hình xuất.");
    } catch {
      setMsg("Không thể lưu cấu hình trên thiết bị này.");
    }
  };
  const downloadCustomExport = async () => {
    if (!exportPreview) {
      setMsg("Hãy xem trước cấu hình trước khi xuất file.");
      return;
    }
    setExportBusy(true);
    setMsg("");
    try {
      let response;
      try {
        response = await fetch(`${API}/exports/xlsx`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
          },
          body: JSON.stringify(exportConfig),
        });
      } catch {
        throw new Error("Không kết nối được máy chủ. Kiểm tra backend và MySQL.");
      }
      if (!response.ok) {
        const detail = await response.json().catch(() => ({}));
        if (response.status === 401 && token())
          window.dispatchEvent(new Event("auth-expired"));
        throw new Error(detail.message || "Không thể tạo file Excel.");
      }
      const blob = await response.blob();
      if (!blob.size) throw new Error("Máy chủ trả về file Excel rỗng.");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${exportConfig.fileName.trim().replace(/\.xlsx$/i, "") || "so-thu-chi"}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMsg("✓ Đã tải file Excel tùy chỉnh.");
    } catch (error) {
      setMsg(error.message);
    } finally {
      setExportBusy(false);
    }
  };
  const loadWallets = async () => {
    setWalletBusy(true);
    try {
      const data = await api("/wallets");
      setWallets(data.wallets || []);
    } catch (e) {
      setMsg(e.message);
    } finally {
      setWalletBusy(false);
    }
  };
  const saveWallet = async (event) => {
    event.preventDefault();
    const initialBalance = normalizeMoneyInput(walletForm.initialBalance);
    if (initialBalance === null) {
      setMsg("Số dư phải là số không âm, tối đa 2 chữ số thập phân.");
      return;
    }
    setWalletBusy(true);
    try {
      await api("/wallets", {
        method: "POST",
        body: JSON.stringify({ ...walletForm, initialBalance }),
      });
      setWalletForm({
        name: "",
        type: "cash",
        currency: "VND",
        initialBalance: "0",
      });
      await Promise.all([
        loadWallets(),
        loadTransactionOptions(),
        loadDashboard(),
      ]);
      setMsg("✓ Đã tạo ví.");
    } catch (e) {
      setMsg(e.message);
    } finally {
      setWalletBusy(false);
    }
  };
  const loadCategories = async () => {
    setCategoryBusy(true);
    try {
      const data = await api("/categories");
      setCategories(data.categories || []);
    } catch (e) {
      setMsg(e.message);
    } finally {
      setCategoryBusy(false);
    }
  };
  const saveCategory = async (event) => {
    event.preventDefault();
    setCategoryBusy(true);
    try {
      const path = editingCategoryId
        ? `/categories/${editingCategoryId}`
        : "/categories";
      await api(path, {
        method: editingCategoryId ? "PUT" : "POST",
        body: JSON.stringify(categoryForm),
      });
      setCategoryForm({ name: "", type: "expense" });
      setEditingCategoryId(null);
      await Promise.all([loadCategories(), loadTransactionOptions()]);
      setMsg(
        editingCategoryId ? "✓ Đã cập nhật danh mục." : "✓ Đã tạo danh mục.",
      );
    } catch (e) {
      setMsg(e.message);
    } finally {
      setCategoryBusy(false);
    }
  };
  const removeCategory = async (id) => {
    if (!window.confirm("Bạn có chắc muốn xóa danh mục này?")) return;
    try {
      await api(`/categories/${id}`, { method: "DELETE" });
      await Promise.all([loadCategories(), loadTransactionOptions()]);
      setMsg("✓ Đã xóa danh mục.");
    } catch (e) {
      setMsg(e.message);
    }
  };
  const loadTransactions = async (page = transactionFilters.page) => {
    setTransactionBusy(true);
    try {
      const query = new URLSearchParams({ page: String(page), limit: "20" });
      const activeType =
        screen === "income"
          ? "income"
          : screen === "expenses"
            ? "expense"
            : transactionFilters.type;
      if (activeType) query.set("type", activeType);
      for (const key of [
        "search",
        "categoryId",
        "from",
        "to",
        "minAmount",
        "maxAmount",
      ]) {
        if (!transactionFilters[key]) continue;
        if (key === "minAmount" || key === "maxAmount") {
          const normalized = normalizeMoneyInput(transactionFilters[key]);
          if (normalized === null) {
            setMsg("Số tiền lọc không hợp lệ.");
            return;
          }
          query.set(key, normalized);
        } else query.set(key, transactionFilters[key]);
      }
      const data = await api(`/transactions?${query}`);
      setTransactions(data.transactions || []);
      setTransactionPagination(
        data.pagination || { page, limit: 20, total: 0, pages: 0 },
      );
    } catch (e) {
      setMsg(e.message);
      setTransactions([]);
    } finally {
      setTransactionBusy(false);
    }
  };
  const openTransactionForm = (transaction = null) => {
    setEditingTransactionId(transaction?.id || null);
    setTransactionForm(
      transaction
        ? {
            type: transaction.type,
            amount: formatMoneyInput(transaction.amount, transaction.currency),
            categoryId: transaction.categoryId || "",
            walletId: transaction.walletId,
            date: transaction.date,
            note: transaction.note || "",
          }
        : {
            type: screen === "income" ? "income" : "expense",
            amount: "",
            categoryId: "",
            walletId: transactionOptions.wallets[0]?.id || "",
            date: new Date().toISOString().slice(0, 10),
            note: "",
          },
    );
    setShowAddModal(true);
    if (!transactionOptions.wallets.length) loadTransactionOptions();
  };
  const saveTransaction = async (event) => {
    event.preventDefault();
    const amount = normalizeMoneyInput(transactionForm.amount);
    if (
      !transactionForm.walletId ||
      amount === null ||
      BigInt(amount.replace(".", "")) <= 0n
    ) {
      setMsg("Chọn ví và nhập số tiền lớn hơn 0.");
      return;
    }
    setTransactionBusy(true);
    try {
      const payload = {
        ...transactionForm,
        amount,
        walletId: transactionForm.walletId,
        categoryId: transactionForm.categoryId || null,
      };
      const path = editingTransactionId
        ? `/transactions/${editingTransactionId}`
        : "/transactions";
      await api(path, {
        method: editingTransactionId ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      setShowAddModal(false);
      setEditingTransactionId(null);
      await Promise.all([loadTransactions(), loadDashboard()]);
      setMsg(
        editingTransactionId
          ? "✓ Đã cập nhật giao dịch."
          : "✓ Đã thêm giao dịch.",
      );
    } catch (e) {
      setMsg(e.message);
    } finally {
      setTransactionBusy(false);
    }
  };
  const removeTransaction = async (id) => {
    if (!window.confirm("Bạn có chắc muốn xóa giao dịch này?")) return;
    try {
      await api(`/transactions/${id}`, { method: "DELETE" });
      await Promise.all([loadTransactions(), loadDashboard()]);
      setMsg("✓ Đã xóa giao dịch.");
    } catch (e) {
      setMsg(e.message);
    }
  };
  useEffect(() => {
    if (token()) loadProfile();
  }, []);
  useEffect(() => {
    if (["dashboard", "reports"].includes(screen) && token()) loadDashboard();
  }, [screen, dashboardPeriod]);
  useEffect(() => {
    if (["transactions", "income", "expenses"].includes(screen) && token()) {
      loadTransactionOptions();
      loadTransactions(transactionFilters.page);
    }
  }, [screen, transactionFilters]);
  useEffect(() => {
    if (screen === "wallets" && token()) loadWallets();
    if (screen === "categories" && token()) loadCategories();
  }, [screen]);
  useEffect(() => {
    if (screen === "custom-export" && token()) {
      loadTransactionOptions();
      setExportPreview(null);
    }
  }, [screen]);
  useEffect(() => {
    if (!profile?.id) return;
    try {
      const saved = localStorage.getItem(`custom-export-presets:${profile.id}`);
      const parsed = saved ? JSON.parse(saved) : [];
      setExportPresets(
        Array.isArray(parsed)
          ? parsed.filter(
              (preset) =>
                preset &&
                typeof preset.name === "string" &&
                preset.name.length <= 60 &&
                isValidCustomExportPreset(preset.config),
            )
          : [],
      );
    } catch {
      setExportPresets([]);
      setMsg("Không thể đọc cấu hình xuất đã lưu trên thiết bị này.");
    }
  }, [profile?.id]);
  useEffect(() => {
    const path = location.pathname.replace(/^\//, "");
    const protectedViews = [
      "dashboard",
      "wallets",
      "categories",
      "transactions",
      "income",
      "expenses",
      "reports",
      "custom-export",
      "profile",
      "password",
      "security",
      "onboarding",
    ];
    if (token())
      setScreenState(protectedViews.includes(path) ? path : "dashboard");
    else setScreenState(path === "forgot" ? "forgot" : "auth");
  }, [location.pathname]);
  // SSE dùng Authorization header, không đưa JWT vào URL. Có kiểm tra dự phòng.
  useEffect(() => {
    const t = token();
    if (!t || screen === "auth" || screen === "forgot") return;
    let stopped = false;
    const controller = new AbortController();
    const kicked = () => {
      if (!stopped) {
        setMsg("Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.");
        clearAuth();
      }
    };
    window.addEventListener("auth-expired", kicked);
    const check = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const r = await fetch(API + "/profile", {
          headers: { Authorization: `Bearer ${t}` },
          signal: controller.signal,
        });
        if (r.status === 401) kicked();
      } catch {}
    };
    const stream = async () => {
      try {
        const r = await fetch(API + "/security/events", {
          headers: { Authorization: `Bearer ${t}` },
          signal: controller.signal,
        });
        if (r.status === 401) {
          kicked();
          return;
        }
        if (!r.ok || !r.body) return;
        const reader = r.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (!stopped) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let split;
          while ((split = buffer.indexOf("\n\n")) >= 0) {
            const packet = buffer.slice(0, split);
            buffer = buffer.slice(split + 2);
            if (packet.includes("event: session_revoked")) {
              kicked();
              return;
            }
          }
        }
      } catch {}
    };
    stream();
    const timer = setInterval(check, 15000);
    document.addEventListener("visibilitychange", check);
    check();
    return () => {
      stopped = true;
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("auth-expired", kicked);
      document.removeEventListener("visibilitychange", check);
    };
  }, [screen]);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      const payload =
        mode === "register"
          ? {
              fullName: form.fullName,
              password: form.password,
              registerBy,
              [registerBy]: form[registerBy],
            }
          : { identifier: form.identifier, password: form.password };
      const d = await api("/auth/" + mode, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      localStorage.setItem("token", d.token);
      localStorage.setItem("user", JSON.stringify(d.user));
      setProfile(d.user);
      setForm((v) => ({ ...v, password: "" }));
      setScreen(d.next === "onboarding" ? "onboarding" : "dashboard");
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };
  const logout = async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {}
    clearAuth();
  };
  const finishOnboarding = async (skipped) => {
    if (busy) return;
    setBusy(true);
    setMsg("");
    try {
      const d = await api("/profile/onboarding", {
        method: "PUT",
        body: JSON.stringify(skipped ? { skipped: true } : { completed: true }),
      });
      setProfile(d.user);
      setScreen("dashboard");
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };
  const forgot = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      const d = await api("/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({
          identifier: form.identifier,
          channel: resetChannel,
        }),
      });
      setRequestId(d.requestId);
      setResetToken("");
      setMsg(d.message);
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };
  const reset = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      const d = await api("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ requestId, otp: resetToken, newPassword }),
      });
      clearAuth();
      setMsg("✓ " + d.message);
      setNewPassword("");
      setRequestId("");
      setResetToken("");
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };
  const saveProfile = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg("");
    try {
      const d = await api("/profile", {
        method: "PUT",
        body: JSON.stringify(profile),
      });
      setProfile(d.user);
      setMsg("✓ Đã cập nhật hồ sơ.");
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };
  const changePassword = async (e) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setMsg("");
    try {
      const d = await api("/profile/password", {
        method: "PUT",
        body: JSON.stringify({
          currentPassword: fd.get("currentPassword"),
          newPassword: fd.get("newPassword"),
        }),
      });
      clearAuth();
      setMsg("✓ " + d.message);
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };
  const openSecurity = async () => {
    setScreen("security");
    setMsg("");
    try {
      const [s, l] = await Promise.all([
        api("/security/sessions"),
        api("/security/audit-logs"),
      ]);
      setSessions(s.sessions);
      setLogs(l.logs);
    } catch (e) {
      setMsg(e.message);
    }
  };
  const revoke = async (id) => {
    try {
      await api("/security/sessions/" + id, { method: "DELETE" });
      openSecurity();
    } catch (e) {
      setMsg(e.message);
    }
  };
  const revokeOthers = async () => {
    try {
      setMsg("");
      const d = await api("/security/sessions/revoke-others", {
        method: "POST",
      });
      setMsg((d.revokedCount || 0) > 0 ? "✓ " + d.message : d.message);
      const [s, l] = await Promise.all([
        api("/security/sessions"),
        api("/security/audit-logs"),
      ]);
      setSessions(s.sessions);
      setLogs(l.logs);
    } catch (e) {
      setMsg(e.message);
    }
  };

  if (screen === "onboarding")
    return (
      <main className="simplePage">
        <div className="welcomeCard">
          <WalletCards className="successBig" />
          <h2>Chào mừng đến với Sổ Thu Chi!</h2>
          <p>
            Tài khoản của bạn đã sẵn sàng. Dưới đây là các bước sử dụng web.
          </p>
          <ol className="guideSteps">
            <li>Tạo ví và nhập số dư ban đầu.</li>
            <li>Ghi khoản thu hoặc chi, chọn ví và danh mục.</li>
            <li>Đặt ngân sách theo tháng và mục tiêu tiết kiệm.</li>
            <li>Xem thống kê và hỏi trợ lý AI khi cần.</li>
            <li>
              Cập nhật email và số điện thoại trong Hồ sơ để nhận OTP khôi phục.
            </li>
          </ol>
          {msg && (
            <div role="alert" className="message">
              {msg}
            </div>
          )}
          <button
            disabled={busy}
            className="primary"
            onClick={() => finishOnboarding(false)}
          >
            Bắt đầu sử dụng <ArrowRight />
          </button>
          <button
            disabled={busy}
            className="skip"
            onClick={() => finishOnboarding(true)}
          >
            Bỏ qua
          </button>
        </div>
      </main>
    );
  if (screen === "custom-export") {
    const dataTypeOptions = [
      ["income", "Thu nhập"],
      ["expense", "Chi tiêu"],
      ["budget", "Ngân sách"],
      ["category", "Danh mục"],
      ["wallet", "Ví và tài khoản"],
    ];
    const fieldOptions = [
      ["date", "Ngày"],
      ["amount", "Số tiền"],
      ["category", "Danh mục"],
      ["note", "Ghi chú"],
      ["type", "Loại giao dịch"],
      ["wallet", "Ví"],
    ];
    const hasTransactions = exportConfig.dataTypes.some(
      (type) => type === "income" || type === "expense",
    );
    return (
      <main className="finance-shell">
        <aside className="sidebar">
          <div className="brand-block">
            <div className="app-logo">
              <WalletCards />
              <span>Sổ Thu Chi</span>
            </div>
          </div>
          <nav className="nav-menu" aria-label="Menu chính">
            <button className="nav-item" type="button" onClick={() => setScreen("dashboard")}>
              <TrendingUp /><span>Tổng quan</span>
            </button>
            <button className="nav-item" type="button" onClick={() => setScreen("wallets")}>
              <WalletCards /><span>Ví</span>
            </button>
            <button className="nav-item" type="button" onClick={() => setScreen("categories")}>
              <History /><span>Danh mục</span>
            </button>
            <button className="nav-item" type="button" onClick={() => setScreen("transactions")}>
              <WalletCards /><span>Giao dịch</span>
            </button>
            <button className="nav-item" type="button" onClick={() => setScreen("reports")}>
              <FileDown /><span>Báo cáo thống kê</span>
            </button>
            <button className="nav-item active" type="button" aria-current="page">
              <FileDown /><span>Xuất tùy chỉnh</span>
            </button>
          </nav>
          <div className="sidebar-card">
            <p className="eyebrow small">Tài khoản</p>
            <strong>{profile?.fullName || "Người dùng"}</strong>
            <small>{profile?.email || "Chưa có email"}</small>
            <button className="link-btn" type="button" onClick={logout}>
              Đăng xuất
            </button>
          </div>
        </aside>
        <section className="main-panel custom-export-page">
          <header className="topbar">
            <div>
              <p className="eyebrow">Báo cáo dữ liệu</p>
              <h1>Xuất dữ liệu tùy chỉnh</h1>
              <p className="export-intro">Chọn dữ liệu và điều kiện cần đưa vào báo cáo Excel.</p>
            </div>
            <div className="export-actions">
              <button
                className="ghost-btn"
                type="button"
                onClick={previewExport}
                disabled={exportPreviewBusy || exportBusy}
              >
                <RefreshCw className={exportPreviewBusy ? "spinning" : ""} />
                {exportPreviewBusy ? "Đang xem trước..." : "Xem trước"}
              </button>
              <button
                className="primary-btn"
                type="button"
                onClick={downloadCustomExport}
                disabled={!exportPreview || exportPreview.total === 0 || exportPreview.total > exportPreview.maxRows || exportBusy || exportPreviewBusy}
              >
                <FileDown />
                {exportBusy ? "Đang tạo Excel..." : "Xuất Excel"}
              </button>
            </div>
          </header>

          {msg && (
            <div role="status" className={`message ${msg.startsWith("✓") ? "ok" : ""}`}>
              {msg}
            </div>
          )}

          <div className="export-layout">
            <section className="panel export-panel">
              <div className="panel-header">
                <div>
                  <p className="eyebrow small">Bước 1</p>
                  <h3>Loại dữ liệu</h3>
                </div>
              </div>
              <div className="export-check-grid">
                {dataTypeOptions.map(([value, label]) => (
                  <label className="export-check" key={value}>
                    <input
                      type="checkbox"
                      checked={exportConfig.dataTypes.includes(value)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setExportConfig((current) => ({
                          ...current,
                          dataTypes: checked
                            ? [...current.dataTypes, value]
                            : current.dataTypes.filter((item) => item !== value),
                        }));
                        setExportPreview(null);
                      }}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>

              <div className="export-section-heading">
                <p className="eyebrow small">Bước 2</p>
                <h3>Khoảng thời gian</h3>
              </div>
              <div className="export-form-grid">
                <label>
                  Từ ngày
                  <input
                    type="date"
                    value={exportConfig.from}
                    onChange={(event) => updateExportConfig({ from: event.target.value })}
                  />
                </label>
                <label>
                  Đến ngày
                  <input
                    type="date"
                    value={exportConfig.to}
                    onChange={(event) => updateExportConfig({ to: event.target.value })}
                  />
                </label>
              </div>
              <p className="export-hint">
                Giao dịch gồm trọn ngày kết thúc; ngân sách lấy các tháng giao nhau với khoảng đã chọn. Danh mục và ví không lọc theo ngày.
              </p>

              <div className="export-section-heading">
                <p className="eyebrow small">Bước 3</p>
                <h3>Trường giao dịch</h3>
              </div>
              <div className="export-check-grid fields">
                {fieldOptions.map(([value, label]) => (
                  <label className="export-check" key={value}>
                    <input
                      type="checkbox"
                      disabled={!hasTransactions}
                      checked={exportConfig.fields.includes(value)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setExportConfig((current) => {
                          const fields = checked
                            ? [...current.fields, value]
                            : current.fields.filter((item) => item !== value);
                          return fields.length ? { ...current, fields } : current;
                        });
                        setExportPreview(null);
                      }}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <p className="export-hint">
                Cột của ngân sách, danh mục và ví được xác định theo từng loại dữ liệu.
              </p>

              <div className="export-section-heading">
                <p className="eyebrow small">Bước 4</p>
                <h3>Bộ lọc và sắp xếp</h3>
              </div>
              <div className="export-form-grid">
                <label>
                  Danh mục
                  <select
                    value={exportConfig.filters.categoryId}
                    onChange={(event) => updateExportFilter("categoryId", event.target.value)}
                    disabled={!hasTransactions}
                  >
                    <option value="">Tất cả danh mục</option>
                    {transactionOptions.categories.map((category) => (
                      <option key={category.id} value={category.id}>{category.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Ví
                  <select
                    value={exportConfig.filters.walletId}
                    onChange={(event) => updateExportFilter("walletId", event.target.value)}
                    disabled={!hasTransactions}
                  >
                    <option value="">Tất cả ví</option>
                    {transactionOptions.wallets.map((wallet) => (
                      <option key={wallet.id} value={wallet.id}>{wallet.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Loại thu/chi
                  <select
                    value={exportConfig.filters.type}
                    onChange={(event) => updateExportFilter("type", event.target.value)}
                    disabled={!hasTransactions}
                  >
                    <option value="">Tất cả</option>
                    <option value="income">Thu nhập</option>
                    <option value="expense">Chi tiêu</option>
                  </select>
                </label>
                <label>
                  Số tiền tối thiểu
                  <input
                    type="text"
                    inputMode="decimal"
                    value={exportConfig.filters.minAmount}
                    onChange={(event) => updateExportFilter("minAmount", event.target.value)}
                    disabled={!hasTransactions}
                  />
                </label>
                <label>
                  Số tiền tối đa
                  <input
                    type="text"
                    inputMode="decimal"
                    value={exportConfig.filters.maxAmount}
                    onChange={(event) => updateExportFilter("maxAmount", event.target.value)}
                    disabled={!hasTransactions}
                  />
                </label>
                <label>
                  Sắp xếp theo
                  <select
                    value={exportConfig.sortBy}
                    onChange={(event) => updateExportConfig({ sortBy: event.target.value })}
                    disabled={!hasTransactions}
                  >
                    <option value="date">Ngày</option>
                    <option value="amount">Số tiền</option>
                  </select>
                </label>
                <label>
                  Thứ tự
                  <select
                    value={exportConfig.sortDirection}
                    onChange={(event) => updateExportConfig({ sortDirection: event.target.value })}
                    disabled={!hasTransactions}
                  >
                    <option value="desc">Giảm dần</option>
                    <option value="asc">Tăng dần</option>
                  </select>
                </label>
              </div>

              <div className="export-section-heading">
                <p className="eyebrow small">Bước 5</p>
                <h3>Định dạng và tên file</h3>
              </div>
              <div className="export-form-grid">
                <label>
                  Định dạng
                  <select value="xlsx" disabled aria-label="Định dạng file hiện được hỗ trợ">
                    <option value="xlsx">Excel (.xlsx)</option>
                  </select>
                  <small>PDF, CSV và JSON sẽ được bổ sung sau.</small>
                </label>
                <label>
                  Tên file (không cần phần mở rộng)
                  <input
                    type="text"
                    maxLength={100}
                    value={exportConfig.fileName}
                    onChange={(event) => updateExportConfig({ fileName: event.target.value })}
                    placeholder="bao-cao-thu-chi"
                  />
                </label>
              </div>

              <div className="export-section-heading">
                <p className="eyebrow small">Tái sử dụng</p>
                <h3>Cấu hình đã lưu</h3>
              </div>
              <div className="export-preset-row">
                <select
                  value={exportPresetSelected}
                  onChange={(event) => {
                    const selected = event.target.value;
                    setExportPresetSelected(selected);
                    const preset = exportPresets.find((item) => item.name === selected);
                    if (preset) {
                      setExportConfig(preset.config);
                      setExportPreview(null);
                    }
                  }}
                  aria-label="Chọn cấu hình đã lưu"
                >
                  <option value="">Chọn cấu hình đã lưu</option>
                  {exportPresets.map((preset) => (
                    <option key={preset.name} value={preset.name}>{preset.name}</option>
                  ))}
                </select>
                <input
                  type="text"
                  maxLength={60}
                  value={exportPresetName}
                  onChange={(event) => setExportPresetName(event.target.value)}
                  placeholder="Tên cấu hình mới"
                  aria-label="Tên cấu hình mới"
                />
                <button className="ghost-btn" type="button" onClick={saveExportPreset}>
                  Lưu cấu hình
                </button>
              </div>
            </section>

            <aside className="panel export-preview-panel">
              <div className="panel-header">
                <div>
                  <p className="eyebrow small">Kiểm tra trước khi xuất</p>
                  <h3>Xem trước cấu hình</h3>
                </div>
                <CheckCircle2 />
              </div>
              <dl className="export-summary">
                <div><dt>Định dạng</dt><dd>Excel (.xlsx)</dd></div>
                <div><dt>Khoảng ngày</dt><dd>{exportConfig.from || "—"} → {exportConfig.to || "—"}</dd></div>
                <div><dt>Loại dữ liệu</dt><dd>{exportConfig.dataTypes.length} sheet</dd></div>
                <div><dt>Tên file</dt><dd>{exportConfig.fileName.replace(/\.xlsx$/i, "") || "so-thu-chi"}.xlsx</dd></div>
              </dl>
              {exportPreview ? (
                <>
                  <div className="export-count">
                    <strong>{exportPreview.total.toLocaleString("vi-VN")}</strong>
                    <span>bản ghi dự kiến</span>
                  </div>
                  <ul className="export-count-list">
                    {Object.entries(exportPreview.counts).map(([type, count]) => (
                      <li key={type}>
                        <span>{dataTypeOptions.find(([value]) => value === type)?.[1] || type}</span>
                        <strong>{count.toLocaleString("vi-VN")}</strong>
                      </li>
                    ))}
                  </ul>
                  <p className="export-hint">
                    Giới hạn tối đa {exportPreview.maxRows.toLocaleString("vi-VN")} bản ghi mỗi lần xuất.
                  </p>
                  {exportPreview.total > exportPreview.maxRows && (
                    <p className="export-limit-warning" role="alert">
                      Hãy thu hẹp khoảng ngày hoặc bộ lọc để xuất file.
                    </p>
                  )}
                  {exportPreview.total === 0 && (
                    <p className="export-empty-warning" role="status">
                      Không có dữ liệu phù hợp với khoảng ngày và bộ lọc đã chọn. Hãy điều chỉnh cấu hình rồi xem trước lại.
                    </p>
                  )}
                  {Object.entries(exportPreview.samples || {})
                    .filter(([, sample]) => sample.rows.length > 0)
                    .map(([type, sample]) => (
                      <section className="export-sample" key={type}>
                        <h4>
                          {dataTypeOptions.find(([value]) => value === type)?.[1] || type}
                          {" "}— dữ liệu mẫu
                        </h4>
                        <div className="export-sample-scroll">
                          <table className="export-sample-table">
                            <thead>
                              <tr>
                                {sample.columns.map((column) => <th key={column}>{column}</th>)}
                              </tr>
                            </thead>
                            <tbody>
                              {sample.rows.map((row, rowIndex) => (
                                <tr key={rowIndex}>
                                  {row.map((value, columnIndex) => (
                                    <td key={columnIndex}>{value ?? "—"}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    ))}
                </>
              ) : (
                <p className="empty-state export-empty">
                  Bấm “Xem trước” để kiểm tra số bản ghi và sheet sẽ tạo.
                </p>
              )}
              <div className="export-sheet-list">
                <strong>Sheet sẽ được tạo</strong>
                {dataTypeOptions
                  .filter(([type]) => exportConfig.dataTypes.includes(type))
                  .map(([type, label], index) => (
                    <span key={type}>{index + 1}. {label}</span>
                  ))}
              </div>
            </aside>
          </div>
        </section>
      </main>
    );
  }
  if (["dashboard", "reports"].includes(screen)) {
    const monthLabel = dashboard?.month
      ? `Tháng ${dashboard.month.slice(5, 7)}/${dashboard.month.slice(0, 4)}`
      : dashboard?.period === "year"
        ? `Năm ${new Date().getFullYear()}`
        : dashboard?.period === "quarter"
          ? `Quý ${Math.floor(new Date().getMonth() / 3) + 1}/${new Date().getFullYear()}`
          : "Tháng này";
    const chartCurrencies = [
      ...new Set((dashboard?.timeline || []).map((item) => item.currency)),
    ].sort();
    const chartTimeline = (dashboard?.timeline || []).filter(
      (item) => !dashboardCurrency || item.currency === dashboardCurrency,
    );
    const chartCategories = (dashboard?.categories || []).filter(
      (item) => !dashboardCurrency || item.currency === dashboardCurrency,
    );
    const maxTimelineValue = Math.max(
      1,
      ...chartTimeline.flatMap((item) => [
        Number(item.income),
        Number(item.expense),
      ]),
    );
    const colors = [
      "#1d9f78",
      "#7dd3b0",
      "#d9a441",
      "#7996d2",
      "#c67f69",
      "#a6b6ae",
    ];
    const exportReport = () => {
      const lines = ["ky,loai,so_tien,don_vi"];
      for (const row of dashboard?.timeline || []) {
        lines.push(`${row.bucket},thu,${row.income},${row.currency}`);
        lines.push(`${row.bucket},chi,${row.expense},${row.currency}`);
      }
      const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `so-thu-chi-${dashboardPeriod}-${new Date().getFullYear()}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    };

    return (
      <main className="finance-shell">
        <aside className="sidebar">
          <div className="brand-block">
            <div className="app-logo">
              <WalletCards />
              <span>Sổ Thu Chi</span>
            </div>
          </div>

          <nav className="nav-menu" aria-label="Menu chính">
            <button
              className={`nav-item ${screen === "dashboard" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("dashboard")}
            >
              <TrendingUp />
              <span>Tổng quan</span>
            </button>
            <button
              className={`nav-item ${screen === "wallets" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("wallets")}
            >
              <WalletCards />
              <span>Ví</span>
            </button>
            <button
              className={`nav-item ${screen === "categories" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("categories")}
            >
              <History />
              <span>Danh mục</span>
            </button>
            <button
              className={`nav-item ${screen === "transactions" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("transactions")}
            >
              <WalletCards />
              <span>Giao dịch</span>
            </button>
            <button
              className={`nav-item ${screen === "income" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("income")}
            >
              <TrendingUp />
              <span>Thu nhập</span>
            </button>
            <button
              className={`nav-item ${screen === "expenses" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("expenses")}
            >
              <TrendingDown />
              <span>Chi tiêu</span>
            </button>
            <button
              className={`nav-item ${screen === "reports" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("reports")}
            >
              <History />
              <span>Báo cáo thống kê</span>
            </button>
            <button
              className={`nav-item ${screen === "custom-export" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("custom-export")}
            >
              <FileDown />
              <span>Xuất tùy chỉnh</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => window.dispatchEvent(new Event("open-ai-chat"))}
            >
              <MessageCircle />
              <span>Trợ lý AI</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("profile")}
            >
              <UserRound />
              <span>Hồ sơ</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("password")}
            >
              <KeyRound />
              <span>Cài đặt</span>
            </button>
            <button className="nav-item" type="button" onClick={logout}>
              <LogOut />
              <span>Đăng xuất</span>
            </button>
          </nav>

          <div className="sidebar-card">
            <p className="eyebrow small">Bảo mật</p>
            <strong>{profile?.fullName || "Người dùng"}</strong>
            <small>{profile?.email || "Chưa có email"}</small>
            <button className="link-btn" type="button" onClick={openSecurity}>
              Quản lý phiên
            </button>
          </div>
        </aside>

        <div className="main-panel">
          <header className="topbar">
            <div>
              <p className="eyebrow">
                {screen === "reports" ? "Báo cáo thống kê" : "Tổng quan"}
              </p>
              <h1>
                {screen === "reports"
                  ? "Báo cáo tài chính"
                  : `Xin chào, ${profile?.fullName || "bạn"}!`}
              </h1>
            </div>

            <div className="topbar-actions">
              <div className="time-filter" aria-label="Bộ lọc thời gian">
                <button
                  className={`time-pill ${dashboardPeriod === "month" ? "active" : ""}`}
                  type="button"
                  onClick={() => setDashboardPeriod("month")}
                >
                  Tháng này
                </button>
                <button
                  className={`time-pill ${dashboardPeriod === "quarter" ? "active" : ""}`}
                  type="button"
                  onClick={() => setDashboardPeriod("quarter")}
                >
                  Quý này
                </button>
                <button
                  className={`time-pill ${dashboardPeriod === "year" ? "active" : ""}`}
                  type="button"
                  onClick={() => setDashboardPeriod("year")}
                >
                  Năm nay
                </button>
              </div>

              {screen === "reports" && (
                <>
                  <button
                    className="ghost-btn"
                    type="button"
                    onClick={() => setScreen("custom-export")}
                  >
                    <FileDown /> Xuất tùy chỉnh
                  </button>
                  <button
                    className="ghost-btn"
                    type="button"
                    onClick={exportReport}
                  >
                    <FileDown /> Xuất CSV
                  </button>
                </>
              )}
              <button
                className="refresh-btn"
                type="button"
                onClick={loadDashboard}
                disabled={dashboardBusy}
              >
                <RefreshCw className={dashboardBusy ? "spinning" : ""} />
                Làm mới
              </button>
            </div>
          </header>

          <section className="stats-grid" aria-live="polite">
            <article className="stat-card income">
              <div className="stat-header">
                <span className="icon-badge income">
                  <TrendingUp />
                </span>
                <span className="label">Tổng thu</span>
              </div>
              {dashboardBusy && !dashboard ? (
                <p className="dashboardLoading">Đang tải...</p>
              ) : (
                <CurrencyTotals rows={dashboard?.income} />
              )}
              <small>{monthLabel} · dữ liệu giao dịch</small>
              <small className="comparison-note">
                {comparisonLabel(dashboard?.comparison?.income)}
              </small>
            </article>

            <article className="stat-card expense">
              <div className="stat-header">
                <span className="icon-badge expense">
                  <TrendingDown />
                </span>
                <span className="label">Tổng chi</span>
              </div>
              {dashboardBusy && !dashboard ? (
                <p className="dashboardLoading">Đang tải...</p>
              ) : (
                <CurrencyTotals rows={dashboard?.expense} />
              )}
              <small>{monthLabel} · dữ liệu giao dịch</small>
              <small className="comparison-note">
                {comparisonLabel(dashboard?.comparison?.expense)}
              </small>
            </article>

            <article className="stat-card balance">
              <div className="stat-header">
                <span className="icon-badge balance">
                  <WalletCards />
                </span>
                <span className="label">Số dư hiện tại</span>
              </div>
              {dashboardBusy && !dashboard ? (
                <p className="dashboardLoading">Đang tải...</p>
              ) : (
                <CurrencyTotals
                  rows={dashboard?.balance}
                  emptyText="Chưa có ví"
                />
              )}
              <small>Sau khi cộng số dư đầu kỳ, thu, chi và chuyển ví</small>
            </article>
          </section>

          <section className="chart-grid">
            <article className="panel large-panel">
              <div className="panel-header">
                <div>
                  <p className="eyebrow small">Biểu đồ</p>
                  <h3>Thu chi theo thời gian</h3>
                </div>
                <div className="chart-controls">
                  <span className="period-caption">{monthLabel}</span>
                  {chartCurrencies.length > 1 && (
                    <select
                      aria-label="Đơn vị tiền tệ biểu đồ"
                      value={dashboardCurrency}
                      onChange={(event) =>
                        setDashboardCurrency(event.target.value)
                      }
                    >
                      <option value="">Chọn đơn vị</option>
                      {chartCurrencies.map((currency) => (
                        <option key={currency}>{currency}</option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
              <div
                className="bar-chart"
                aria-label="Biểu đồ thu chi theo thời gian"
              >
                {chartTimeline.map((item) => (
                  <div
                    className="bar-column"
                    key={`${item.bucket}-${item.currency}`}
                    title={`${item.bucket} · Thu ${formatMoney(item.income, item.currency)} · Chi ${formatMoney(item.expense, item.currency)}`}
                  >
                    <div className="bar-stack">
                      <span
                        className="bar income-bar"
                        style={{
                          height: `${(Number(item.income) / maxTimelineValue) * 100}%`,
                        }}
                      />
                      <span
                        className="bar expense-bar"
                        style={{
                          height: `${(Number(item.expense) / maxTimelineValue) * 100}%`,
                        }}
                      />
                    </div>
                    <small>
                      {item.bucket.slice(-2)}
                      {chartCurrencies.length > 1 ? ` ${item.currency}` : ""}
                    </small>
                  </div>
                ))}
                {!dashboardBusy && !chartTimeline.length && (
                  <p className="empty-state">Chưa có giao dịch trong kỳ này.</p>
                )}
              </div>
            </article>

            <article className="panel">
              <div className="panel-header">
                <div>
                  <p className="eyebrow small">Phân loại</p>
                  <h3>Chi tiêu theo danh mục</h3>
                </div>
              </div>
              <div className="pie-list">
                {chartCategories.map((item, index) => (
                  <div className="pie-row" key={`${item.id}-${item.currency}`}>
                    <div className="legend-left">
                      <span
                        className="dot"
                        style={{ background: colors[index % colors.length] }}
                      />
                      <span>{item.name}</span>
                    </div>
                    <div className="legend-right">
                      <strong>
                        {item.percent}% ·{" "}
                        {formatMoney(item.amount, item.currency)}
                      </strong>
                    </div>
                  </div>
                ))}
                {!dashboardBusy && !chartCategories.length && (
                  <p className="empty-state">Chưa có khoản chi trong kỳ này.</p>
                )}
              </div>
            </article>
          </section>

          <section className="content-grid">
            <article className="panel transaction-panel">
              <div className="panel-header">
                <div>
                  <p className="eyebrow small">Giao dịch</p>
                  <h3>Giao dịch gần đây</h3>
                </div>
                <button
                  className="primary-btn"
                  type="button"
                  onClick={() => openTransactionForm()}
                >
                  <Plus />
                  Thêm giao dịch
                </button>
              </div>

              <div className="transaction-list">
                {(dashboard?.recentTransactions || []).map((tx) => (
                  <div className="transaction-item" key={tx.id}>
                    <div className="transaction-main">
                      <span className={`tx-badge ${tx.type}`}>
                        {tx.type === "income" ? "Thu" : "Chi"}
                      </span>
                      <div>
                        <strong>{tx.categoryName}</strong>
                        <small>{tx.note}</small>
                      </div>
                    </div>

                    <div className="transaction-meta">
                      <span>{tx.date}</span>
                      <span>{tx.walletName}</span>
                    </div>

                    <div className={`amount-text ${tx.type}`}>
                      {tx.type === "income" ? "+" : "-"}
                      {formatMoney(tx.amount, tx.currency)}
                    </div>

                    <span className="status-tag ok">Đã ghi nhận</span>
                  </div>
                ))}
                {!dashboardBusy && !dashboard?.recentTransactions?.length && (
                  <p className="empty-state">
                    Chưa có giao dịch trong kỳ được chọn.
                  </p>
                )}
              </div>
            </article>

            <aside className="panel insight-panel">
              <div className="panel-header">
                <div>
                  <p className="eyebrow small">Cảnh báo</p>
                  <h3>Thông tin tài chính</h3>
                </div>
              </div>

              <div className="alert-stack">
                {(dashboard?.budgetWarnings || []).map((warning) => (
                  <div
                    className={`alert-item ${warning.exceeded ? "warn" : "info"}`}
                    key={warning.id}
                  >
                    <strong>
                      {warning.categoryName}
                      {warning.exceeded ? " · Vượt ngân sách" : " · Gần ngưỡng"}
                    </strong>
                    <span>
                      Đã chi {formatMoney(warning.spent, warning.currency)} /{" "}
                      {formatMoney(warning.limit, warning.currency)} (
                      {warning.usedPercent}%)
                    </span>
                  </div>
                ))}
                {!dashboardBusy && !dashboard?.budgetWarnings?.length && (
                  <p className="empty-state">
                    Không có cảnh báo ngân sách trong kỳ này.
                  </p>
                )}
              </div>
            </aside>
          </section>

          {msg && (
            <div role="alert" className="message dashboard-message">
              {msg}
            </div>
          )}
        </div>

        {showAddModal && (
          <div className="modal-mask" onClick={() => setShowAddModal(false)}>
            <div
              className="modal-card"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="panel-header">
                <div>
                  <p className="eyebrow small">Giao dịch</p>
                  <h3>
                    {editingTransactionId ? "Sửa giao dịch" : "Thêm giao dịch"}
                  </h3>
                </div>
                <button
                  className="close-btn"
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  aria-label="Đóng"
                >
                  ×
                </button>
              </div>

              <form className="transaction-form" onSubmit={saveTransaction}>
                <div className="form-row two-col">
                  <label>
                    Loại giao dịch
                    <select
                      value={transactionForm.type}
                      onChange={(e) =>
                        setTransactionForm({
                          ...transactionForm,
                          type: e.target.value,
                          categoryId: "",
                        })
                      }
                    >
                      <option value="expense">Chi tiêu</option>
                      <option value="income">Thu nhập</option>
                    </select>
                  </label>
                  <label>
                    Số tiền
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      value={transactionForm.amount}
                      onChange={(e) =>
                        setTransactionForm({
                          ...transactionForm,
                          amount: e.target.value,
                        })
                      }
                    />
                  </label>
                </div>

                <div className="form-row two-col">
                  <label>
                    Danh mục
                    <select
                      value={transactionForm.categoryId}
                      onChange={(e) =>
                        setTransactionForm({
                          ...transactionForm,
                          categoryId: e.target.value,
                        })
                      }
                    >
                      <option value="">Chưa phân loại</option>
                      {transactionOptions.categories
                        .filter((item) => item.type === transactionForm.type)
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Ví
                    <select
                      required
                      value={transactionForm.walletId}
                      onChange={(e) =>
                        setTransactionForm({
                          ...transactionForm,
                          walletId: e.target.value,
                        })
                      }
                    >
                      <option value="">Chọn ví</option>
                      {transactionOptions.wallets.map((wallet) => (
                        <option key={wallet.id} value={wallet.id}>
                          {wallet.name} ({wallet.currency})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="form-row two-col">
                  <label>
                    Ngày
                    <input
                      type="date"
                      required
                      value={transactionForm.date}
                      onChange={(e) =>
                        setTransactionForm({
                          ...transactionForm,
                          date: e.target.value,
                        })
                      }
                    />
                  </label>
                </div>

                <label>
                  Ghi chú
                  <input
                    maxLength={255}
                    value={transactionForm.note}
                    onChange={(e) =>
                      setTransactionForm({
                        ...transactionForm,
                        note: e.target.value,
                      })
                    }
                    placeholder="Ví dụ: mua thực phẩm, tiền nhà..."
                  />
                </label>

                <div className="modal-actions">
                  <button
                    className="ghost-btn"
                    type="button"
                    onClick={() => setShowAddModal(false)}
                  >
                    Hủy
                  </button>
                  <button
                    className="primary-btn"
                    type="submit"
                    disabled={transactionBusy}
                  >
                    {transactionBusy ? "Đang lưu..." : "Lưu giao dịch"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    );
  }
  if (screen === "categories") {
    return (
      <main className="finance-shell">
        <aside className="sidebar">
          <div className="brand-block">
            <div className="app-logo">
              <WalletCards />
              <span>Sổ Thu Chi</span>
            </div>
          </div>
          <nav className="nav-menu" aria-label="Menu chính">
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("dashboard")}
            >
              <TrendingUp />
              <span>Tổng quan</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("wallets")}
            >
              <WalletCards />
              <span>Ví</span>
            </button>
            <button
              className="nav-item active"
              type="button"
              onClick={() => setScreen("categories")}
            >
              <History />
              <span>Danh mục</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("transactions")}
            >
              <WalletCards />
              <span>Giao dịch</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("income")}
            >
              <TrendingUp />
              <span>Thu nhập</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("expenses")}
            >
              <TrendingDown />
              <span>Chi tiêu</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("reports")}
            >
              <History />
              <span>Báo cáo thống kê</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => window.dispatchEvent(new Event("open-ai-chat"))}
            >
              <MessageCircle />
              <span>Trợ lý AI</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("profile")}
            >
              <UserRound />
              <span>Hồ sơ</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("password")}
            >
              <KeyRound />
              <span>Cài đặt</span>
            </button>
            <button className="nav-item" type="button" onClick={logout}>
              <LogOut />
              <span>Đăng xuất</span>
            </button>
          </nav>
          <div className="sidebar-card">
            <p className="eyebrow small">Tài khoản</p>
            <strong>{profile?.fullName || "Người dùng"}</strong>
            <small>{profile?.email || "Chưa có email"}</small>
            <button className="link-btn" type="button" onClick={openSecurity}>
              Quản lý phiên
            </button>
          </div>
        </aside>
        <section className="main-panel">
          <header className="topbar">
            <div>
              <p className="eyebrow">Thiết lập</p>
              <h1>Danh mục thu chi</h1>
            </div>
            <button
              className="refresh-btn"
              type="button"
              onClick={loadCategories}
              disabled={categoryBusy}
            >
              <RefreshCw className={categoryBusy ? "spinning" : ""} /> Làm mới
            </button>
          </header>
          {msg && (
            <div
              role="status"
              className={`message ${msg.startsWith("✓") ? "ok" : ""}`}
            >
              {msg}
            </div>
          )}
          <section className="wallet-layout">
            <article className="panel">
              <div className="panel-header">
                <div>
                  <p className="eyebrow small">
                    Dùng trong bộ lọc và giao dịch
                  </p>
                  <h3>Danh sách danh mục</h3>
                </div>
              </div>
              {categories.length ? (
                <div className="category-list">
                  {categories.map((category) => (
                    <div className="wallet-row" key={category.id}>
                      <span className={`tx-badge ${category.type}`}>
                        {category.type === "income" ? "Thu" : "Chi"}
                      </span>
                      <div className="wallet-name">
                        <strong>{category.name}</strong>
                        <small>
                          {category.isDefault
                            ? "Danh mục mặc định"
                            : "Danh mục của bạn"}
                        </small>
                      </div>
                      {!category.isDefault && (
                        <div className="row-actions">
                          <button
                            className="icon-action"
                            type="button"
                            aria-label="Sửa danh mục"
                            onClick={() => {
                              setEditingCategoryId(category.id);
                              setCategoryForm({
                                name: category.name,
                                type: category.type,
                              });
                            }}
                          >
                            <Pencil />
                          </button>
                          <button
                            className="icon-action danger"
                            type="button"
                            aria-label="Xóa danh mục"
                            onClick={() => removeCategory(category.id)}
                          >
                            <Trash2 />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state transaction-empty">
                  {categoryBusy ? "Đang tải danh mục..." : "Chưa có danh mục."}
                </div>
              )}
            </article>
            <article className="panel wallet-create">
              <div className="panel-header">
                <div>
                  <p className="eyebrow small">Tùy chỉnh</p>
                  <h3>{editingCategoryId ? "Sửa danh mục" : "Tạo danh mục"}</h3>
                </div>
              </div>
              <form className="transaction-form" onSubmit={saveCategory}>
                <label>
                  Tên danh mục
                  <input
                    required
                    maxLength={80}
                    value={categoryForm.name}
                    onChange={(event) =>
                      setCategoryForm({
                        ...categoryForm,
                        name: event.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Loại
                  <select
                    value={categoryForm.type}
                    onChange={(event) =>
                      setCategoryForm({
                        ...categoryForm,
                        type: event.target.value,
                      })
                    }
                  >
                    <option value="expense">Chi tiêu</option>
                    <option value="income">Thu nhập</option>
                  </select>
                </label>
                <div className="modal-actions">
                  <button
                    className="ghost-btn"
                    type="button"
                    onClick={() => {
                      setEditingCategoryId(null);
                      setCategoryForm({ name: "", type: "expense" });
                    }}
                  >
                    Làm mới
                  </button>
                  <button
                    className="primary-btn"
                    type="submit"
                    disabled={categoryBusy}
                  >
                    {categoryBusy ? (
                      "Đang lưu..."
                    ) : editingCategoryId ? (
                      "Lưu thay đổi"
                    ) : (
                      <>
                        <Plus /> Tạo danh mục
                      </>
                    )}
                  </button>
                </div>
              </form>
            </article>
          </section>
        </section>
      </main>
    );
  }
  if (screen === "wallets") {
    return (
      <main className="finance-shell">
        <aside className="sidebar">
          <div className="brand-block">
            <div className="app-logo">
              <WalletCards />
              <span>Sổ Thu Chi</span>
            </div>
          </div>
          <nav className="nav-menu" aria-label="Menu chính">
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("dashboard")}
            >
              <TrendingUp />
              <span>Tổng quan</span>
            </button>
            <button
              className="nav-item active"
              type="button"
              onClick={() => setScreen("wallets")}
            >
              <WalletCards />
              <span>Ví</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("transactions")}
            >
              <WalletCards />
              <span>Giao dịch</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("income")}
            >
              <TrendingUp />
              <span>Thu nhập</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("expenses")}
            >
              <TrendingDown />
              <span>Chi tiêu</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("reports")}
            >
              <History />
              <span>Báo cáo thống kê</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => window.dispatchEvent(new Event("open-ai-chat"))}
            >
              <MessageCircle />
              <span>Trợ lý AI</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("profile")}
            >
              <UserRound />
              <span>Hồ sơ</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("password")}
            >
              <KeyRound />
              <span>Cài đặt</span>
            </button>
            <button className="nav-item" type="button" onClick={logout}>
              <LogOut />
              <span>Đăng xuất</span>
            </button>
          </nav>
          <div className="sidebar-card">
            <p className="eyebrow small">Tài khoản</p>
            <strong>{profile?.fullName || "Người dùng"}</strong>
            <small>{profile?.email || "Chưa có email"}</small>
            <button className="link-btn" type="button" onClick={openSecurity}>
              Quản lý phiên
            </button>
          </div>
        </aside>
        <section className="main-panel">
          <header className="topbar">
            <div>
              <p className="eyebrow">Tài chính cá nhân</p>
              <h1>Ví của tôi</h1>
            </div>
            <button
              className="refresh-btn"
              type="button"
              onClick={loadWallets}
              disabled={walletBusy}
            >
              <RefreshCw className={walletBusy ? "spinning" : ""} /> Làm mới
            </button>
          </header>
          {msg && (
            <div
              role="status"
              className={`message ${msg.startsWith("✓") ? "ok" : ""}`}
            >
              {msg}
            </div>
          )}
          <section className="wallet-layout">
            <article className="panel">
              <div className="panel-header">
                <div>
                  <p className="eyebrow small">Số dư và tài khoản</p>
                  <h3>Danh sách ví</h3>
                </div>
              </div>
              {wallets.length ? (
                <div className="wallet-list">
                  {wallets.map((wallet) => (
                    <div className="wallet-row" key={wallet.id}>
                      <span className="wallet-icon">
                        <WalletCards />
                      </span>
                      <div className="wallet-name">
                        <strong>{wallet.name}</strong>
                        <small>
                          {
                            {
                              cash: "Tiền mặt",
                              bank: "Ngân hàng",
                              ewallet: "Ví điện tử",
                              other: "Khác",
                            }[wallet.type]
                          }{" "}
                          · Số dư đầu kỳ{" "}
                          {formatMoney(wallet.initialBalance, wallet.currency)}
                        </small>
                      </div>
                      <strong className="wallet-balance">
                        {formatMoney(wallet.balance, wallet.currency)}
                      </strong>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state transaction-empty">
                  {walletBusy
                    ? "Đang tải ví..."
                    : "Bạn chưa có ví. Tạo ví để bắt đầu ghi giao dịch."}
                </div>
              )}
            </article>
            <article className="panel wallet-create">
              <div className="panel-header">
                <div>
                  <p className="eyebrow small">Khởi tạo</p>
                  <h3>Tạo ví mới</h3>
                </div>
              </div>
              <form className="transaction-form" onSubmit={saveWallet}>
                <label>
                  Tên ví
                  <input
                    required
                    maxLength={100}
                    value={walletForm.name}
                    onChange={(event) =>
                      setWalletForm({ ...walletForm, name: event.target.value })
                    }
                    placeholder="Ví dụ: Tiền mặt, Ngân hàng"
                  />
                </label>
                <label>
                  Loại ví
                  <select
                    value={walletForm.type}
                    onChange={(event) =>
                      setWalletForm({ ...walletForm, type: event.target.value })
                    }
                  >
                    <option value="cash">Tiền mặt</option>
                    <option value="bank">Ngân hàng</option>
                    <option value="ewallet">Ví điện tử</option>
                    <option value="other">Khác</option>
                  </select>
                </label>
                <label>
                  Tiền tệ
                  <select
                    value={walletForm.currency}
                    onChange={(event) =>
                      setWalletForm({
                        ...walletForm,
                        currency: event.target.value,
                      })
                    }
                  >
                    <option value="VND">VND</option>
                    <option value="USD">USD</option>
                  </select>
                </label>
                <label>
                  Số dư ban đầu
                  <input
                    required
                    type="text"
                    inputMode="decimal"
                    value={walletForm.initialBalance}
                    onChange={(event) =>
                      setWalletForm({
                        ...walletForm,
                        initialBalance: event.target.value,
                      })
                    }
                  />
                </label>
                <button
                  className="primary-btn"
                  type="submit"
                  disabled={walletBusy}
                >
                  {walletBusy ? (
                    "Đang lưu..."
                  ) : (
                    <>
                      <Plus /> Tạo ví
                    </>
                  )}
                </button>
              </form>
            </article>
          </section>
        </section>
      </main>
    );
  }
  if (["transactions", "income", "expenses"].includes(screen)) {
    const title =
      screen === "income"
        ? "Thu nhập"
        : screen === "expenses"
          ? "Chi tiêu"
          : "Giao dịch";
    const categoryFilterType =
      screen === "income"
        ? "income"
        : screen === "expenses"
          ? "expense"
          : transactionFilters.type;
    const pageRows = transactions;
    return (
      <main className="finance-shell">
        <aside className="sidebar">
          <div className="brand-block">
            <div className="app-logo">
              <WalletCards />
              <span>Sổ Thu Chi</span>
            </div>
          </div>
          <nav className="nav-menu" aria-label="Menu chính">
            <button
              className={`nav-item ${screen === "dashboard" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("dashboard")}
            >
              <TrendingUp />
              <span>Tổng quan</span>
            </button>
            <button
              className={`nav-item ${screen === "wallets" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("wallets")}
            >
              <WalletCards />
              <span>Ví</span>
            </button>
            <button
              className={`nav-item ${screen === "transactions" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("transactions")}
            >
              <WalletCards />
              <span>Giao dịch</span>
            </button>
            <button
              className={`nav-item ${screen === "income" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("income")}
            >
              <TrendingUp />
              <span>Thu nhập</span>
            </button>
            <button
              className={`nav-item ${screen === "expenses" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("expenses")}
            >
              <TrendingDown />
              <span>Chi tiêu</span>
            </button>
            <button
              className={`nav-item ${screen === "reports" ? "active" : ""}`}
              type="button"
              onClick={() => setScreen("reports")}
            >
              <History />
              <span>Báo cáo thống kê</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => window.dispatchEvent(new Event("open-ai-chat"))}
            >
              <MessageCircle />
              <span>Trợ lý AI</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("profile")}
            >
              <UserRound />
              <span>Hồ sơ</span>
            </button>
            <button
              className="nav-item"
              type="button"
              onClick={() => setScreen("password")}
            >
              <KeyRound />
              <span>Cài đặt</span>
            </button>
          </nav>
          <div className="sidebar-card">
            <p className="eyebrow small">Tài khoản</p>
            <strong>{profile?.fullName || "Người dùng"}</strong>
            <small>{profile?.email || "Chưa có email"}</small>
            <button className="link-btn" type="button" onClick={openSecurity}>
              Quản lý phiên
            </button>
          </div>
        </aside>
        <section className="main-panel">
          <header className="topbar">
            <div>
              <p className="eyebrow">Quản lý tài chính</p>
              <h1>{title}</h1>
            </div>
            <button
              className="primary-btn"
              type="button"
              onClick={() => openTransactionForm()}
            >
              <Plus /> Thêm giao dịch
            </button>
          </header>

          <section
            className="panel filters-panel"
            aria-label="Bộ lọc giao dịch"
          >
            <div className="filter-grid">
              <label className="search-field">
                <span>Tìm kiếm</span>
                <span className="input-with-icon">
                  <Search />
                  <input
                    value={transactionFilters.search}
                    placeholder="Nội dung, danh mục hoặc ví"
                    onChange={(event) =>
                      setTransactionFilters({
                        ...transactionFilters,
                        search: event.target.value,
                        page: 1,
                      })
                    }
                  />
                </span>
              </label>
              {screen === "transactions" && (
                <label>
                  Loại giao dịch
                  <select
                    value={transactionFilters.type}
                    onChange={(event) =>
                      setTransactionFilters({
                        ...transactionFilters,
                        type: event.target.value,
                        page: 1,
                      })
                    }
                  >
                    <option value="">Tất cả</option>
                    <option value="income">Thu nhập</option>
                    <option value="expense">Chi tiêu</option>
                  </select>
                </label>
              )}
              <label>
                Danh mục
                <select
                  value={transactionFilters.categoryId}
                  onChange={(event) =>
                    setTransactionFilters({
                      ...transactionFilters,
                      categoryId: event.target.value,
                      page: 1,
                    })
                  }
                >
                  <option value="">Tất cả danh mục</option>
                  {transactionOptions.categories
                    .filter(
                      (item) =>
                        !categoryFilterType || item.type === categoryFilterType,
                    )
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Từ ngày
                <input
                  type="date"
                  value={transactionFilters.from}
                  onChange={(event) =>
                    setTransactionFilters({
                      ...transactionFilters,
                      from: event.target.value,
                      page: 1,
                    })
                  }
                />
              </label>
              <label>
                Đến ngày
                <input
                  type="date"
                  value={transactionFilters.to}
                  onChange={(event) =>
                    setTransactionFilters({
                      ...transactionFilters,
                      to: event.target.value,
                      page: 1,
                    })
                  }
                />
              </label>
              <label>
                Từ số tiền
                <input
                  type="text"
                  inputMode="decimal"
                  value={transactionFilters.minAmount}
                  onChange={(event) =>
                    setTransactionFilters({
                      ...transactionFilters,
                      minAmount: event.target.value,
                      page: 1,
                    })
                  }
                />
              </label>
              <label>
                Đến số tiền
                <input
                  type="text"
                  inputMode="decimal"
                  value={transactionFilters.maxAmount}
                  onChange={(event) =>
                    setTransactionFilters({
                      ...transactionFilters,
                      maxAmount: event.target.value,
                      page: 1,
                    })
                  }
                />
              </label>
            </div>
            <button
              className="ghost-btn clear-filter"
              type="button"
              onClick={() =>
                setTransactionFilters({
                  search: "",
                  type: "",
                  categoryId: "",
                  from: "",
                  to: "",
                  minAmount: "",
                  maxAmount: "",
                  page: 1,
                })
              }
            >
              Xóa bộ lọc
            </button>
          </section>

          {msg && (
            <div
              role="status"
              className={`message ${msg.startsWith("✓") ? "ok" : ""}`}
            >
              {msg}
            </div>
          )}

          <section className="panel transaction-table-panel">
            <div className="table-summary">
              <strong>{transactionPagination.total} giao dịch</strong>
              <span>
                {transactionBusy
                  ? "Đang tải dữ liệu..."
                  : "Dữ liệu từ tài khoản của bạn"}
              </span>
            </div>
            {pageRows.length > 0 ? (
              <div className="table-scroll">
                <table className="transaction-table">
                  <thead>
                    <tr>
                      <th>Loại</th>
                      <th>Danh mục và nội dung</th>
                      <th>Ví</th>
                      <th>Ngày</th>
                      <th>Số tiền</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <span className={`tx-badge ${item.type}`}>
                            {item.type === "income" ? "Thu" : "Chi"}
                          </span>
                        </td>
                        <td>
                          <strong>{item.categoryName}</strong>
                          <small>{item.note || "Không có ghi chú"}</small>
                        </td>
                        <td>{item.walletName}</td>
                        <td>
                          {new Date(`${item.date}T00:00:00`).toLocaleDateString(
                            "vi-VN",
                          )}
                        </td>
                        <td className={`amount-text ${item.type}`}>
                          {item.type === "income" ? "+" : "−"}
                          {formatMoney(item.amount, item.currency)}
                        </td>
                        <td>
                          <div className="row-actions">
                            <button
                              type="button"
                              className="icon-action"
                              aria-label="Sửa giao dịch"
                              title="Sửa giao dịch"
                              onClick={() => openTransactionForm(item)}
                            >
                              <Pencil />
                            </button>
                            <button
                              type="button"
                              className="icon-action danger"
                              aria-label="Xóa giao dịch"
                              title="Xóa giao dịch"
                              onClick={() => removeTransaction(item.id)}
                            >
                              <Trash2 />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state transaction-empty">
                {transactionBusy
                  ? "Đang tải giao dịch..."
                  : "Không có giao dịch phù hợp. Thử đổi bộ lọc hoặc thêm giao dịch mới."}
              </div>
            )}
            <div className="pagination">
              <span>
                Trang {transactionPagination.page} /{" "}
                {Math.max(1, transactionPagination.pages)}
              </span>
              <div>
                <button
                  type="button"
                  className="icon-action"
                  aria-label="Trang trước"
                  disabled={transactionPagination.page <= 1 || transactionBusy}
                  onClick={() =>
                    setTransactionFilters({
                      ...transactionFilters,
                      page: transactionPagination.page - 1,
                    })
                  }
                >
                  <ChevronLeft />
                </button>
                <button
                  type="button"
                  className="icon-action"
                  aria-label="Trang sau"
                  disabled={
                    transactionPagination.page >= transactionPagination.pages ||
                    transactionBusy
                  }
                  onClick={() =>
                    setTransactionFilters({
                      ...transactionFilters,
                      page: transactionPagination.page + 1,
                    })
                  }
                >
                  <ChevronRight />
                </button>
              </div>
            </div>
          </section>
        </section>

        {showAddModal && (
          <div className="modal-mask" onClick={() => setShowAddModal(false)}>
            <div
              className="modal-card"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="panel-header">
                <div>
                  <p className="eyebrow small">Giao dịch</p>
                  <h3>
                    {editingTransactionId ? "Sửa giao dịch" : "Thêm giao dịch"}
                  </h3>
                </div>
                <button
                  className="close-btn"
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  aria-label="Đóng"
                >
                  ×
                </button>
              </div>
              <form className="transaction-form" onSubmit={saveTransaction}>
                {!transactionOptions.wallets.length && (
                  <p className="message">
                    Tài khoản chưa có ví. Cần tạo ví trước khi thêm giao dịch.
                  </p>
                )}
                <div className="form-row two-col">
                  <label>
                    Loại giao dịch
                    <select
                      required
                      value={transactionForm.type}
                      onChange={(event) =>
                        setTransactionForm({
                          ...transactionForm,
                          type: event.target.value,
                          categoryId: "",
                        })
                      }
                    >
                      <option value="expense">Chi tiêu</option>
                      <option value="income">Thu nhập</option>
                    </select>
                  </label>
                  <label>
                    Số tiền
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      value={transactionForm.amount}
                      onChange={(event) =>
                        setTransactionForm({
                          ...transactionForm,
                          amount: event.target.value,
                        })
                      }
                    />
                  </label>
                </div>
                <div className="form-row two-col">
                  <label>
                    Danh mục
                    <select
                      value={transactionForm.categoryId}
                      onChange={(event) =>
                        setTransactionForm({
                          ...transactionForm,
                          categoryId: event.target.value,
                        })
                      }
                    >
                      <option value="">Chưa phân loại</option>
                      {transactionOptions.categories
                        .filter((item) => item.type === transactionForm.type)
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Ví
                    <select
                      required
                      value={transactionForm.walletId}
                      onChange={(event) =>
                        setTransactionForm({
                          ...transactionForm,
                          walletId: event.target.value,
                        })
                      }
                    >
                      <option value="">Chọn ví</option>
                      {transactionOptions.wallets.map((wallet) => (
                        <option key={wallet.id} value={wallet.id}>
                          {wallet.name} ({wallet.currency})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  Ngày giao dịch
                  <input
                    type="date"
                    required
                    value={transactionForm.date}
                    onChange={(event) =>
                      setTransactionForm({
                        ...transactionForm,
                        date: event.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Ghi chú
                  <input
                    maxLength={255}
                    value={transactionForm.note}
                    onChange={(event) =>
                      setTransactionForm({
                        ...transactionForm,
                        note: event.target.value,
                      })
                    }
                  />
                </label>
                <div className="modal-actions">
                  <button
                    className="ghost-btn"
                    type="button"
                    onClick={() => setShowAddModal(false)}
                  >
                    Hủy
                  </button>
                  <button
                    className="primary-btn"
                    type="submit"
                    disabled={
                      transactionBusy || !transactionOptions.wallets.length
                    }
                  >
                    {transactionBusy ? "Đang lưu..." : "Lưu giao dịch"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    );
  }
  if (screen === "profile")
    return (
      <main className="simplePage">
        <div className="welcomeCard wide">
          <h2>Hồ sơ cá nhân</h2>
          <form onSubmit={saveProfile}>
            <label>
              Họ và tên
              <input
                value={profile?.fullName || ""}
                onChange={(e) =>
                  setProfile({ ...profile, fullName: e.target.value })
                }
              />
            </label>
            <label>
              Email
              <input
                value={profile?.email || ""}
                onChange={(e) =>
                  setProfile({ ...profile, email: e.target.value })
                }
              />
            </label>
            <label>
              Số điện thoại
              <input
                value={profile?.phone || ""}
                onChange={(e) =>
                  setProfile({ ...profile, phone: e.target.value })
                }
              />
            </label>
            <label>
              Tiền tệ
              <select
                value={profile?.currency || "VND"}
                onChange={(e) =>
                  setProfile({ ...profile, currency: e.target.value })
                }
              >
                <option>VND</option>
                <option>USD</option>
              </select>
            </label>
            <label>
              Ngôn ngữ
              <select
                value={profile?.language || "vi"}
                onChange={(e) =>
                  setProfile({ ...profile, language: e.target.value })
                }
              >
                <option value="vi">Tiếng Việt</option>
                <option value="en">English</option>
              </select>
            </label>
            <button disabled={busy} className="primary">
              Lưu thay đổi
            </button>
          </form>
          {msg && (
            <div className={msg.startsWith("✓") ? "message ok" : "message"}>
              {msg}
            </div>
          )}
          <button className="skip" onClick={() => setScreen("dashboard")}>
            Quay lại
          </button>
        </div>
      </main>
    );
  if (screen === "password")
    return (
      <main className="simplePage">
        <div className="welcomeCard">
          <h2>Đổi mật khẩu</h2>
          <form onSubmit={changePassword}>
            <label>
              Mật khẩu hiện tại
              <input
                autoComplete="current-password"
                name="currentPassword"
                type="password"
                required
              />
            </label>
            <label>
              Mật khẩu mới
              <input
                autoComplete="new-password"
                name="newPassword"
                type="password"
                required
              />
            </label>
            <button disabled={busy} className="primary">
              Đổi mật khẩu
            </button>
          </form>
          {msg && (
            <div className={msg.startsWith("✓") ? "message ok" : "message"}>
              {msg}
            </div>
          )}
          <button className="skip" onClick={() => setScreen("dashboard")}>
            Quay lại
          </button>
        </div>
      </main>
    );
  if (screen === "security")
    return (
      <main className="simplePage">
        <div className="welcomeCard wide">
          <h2>Bảo mật & phiên đăng nhập</h2>
          <div className="sectionHead">
            <h3>
              <MonitorSmartphone /> Phiên đang hoạt động
            </h3>
            <button
              className="smallBtn"
              onClick={revokeOthers}
              disabled={!sessions.some((s) => !s.current)}
              title={
                !sessions.some((s) => !s.current)
                  ? "Không có thiết bị khác đang đăng nhập"
                  : "Đăng xuất tất cả phiên trừ thiết bị hiện tại"
              }
            >
              Đăng xuất thiết bị khác
            </button>
          </div>
          {sessions.map((s) => (
            <div className="dataRow" key={s.id}>
              <div>
                <b>
                  {s.current ? "Thiết bị hiện tại" : "Thiết bị khác"} ·{" "}
                  {browserName(s.user_agent)}
                </b>
                <small>
                  {s.ip_address || "IP không xác định"} ·{" "}
                  {new Date(s.created_at).toLocaleString("vi-VN")}
                </small>
              </div>
              {!s.current && (
                <button className="dangerBtn" onClick={() => revoke(s.id)}>
                  Thu hồi
                </button>
              )}
            </div>
          ))}
          <h3>
            <History /> Nhật ký bảo mật
          </h3>
          {logs.map((l) => (
            <div className="dataRow" key={l.id}>
              <div>
                <b>{auditName(l.event_type)}</b>
                <small>
                  {new Date(l.created_at).toLocaleString("vi-VN")} ·{" "}
                  {l.ip_address || ""} {l.detail ? "· " + l.detail : ""}
                </small>
              </div>
            </div>
          ))}
          {msg && <div className="message">{msg}</div>}
          <button className="skip" onClick={() => setScreen("dashboard")}>
            Quay lại
          </button>
        </div>
      </main>
    );
  if (screen === "forgot")
    return (
      <main className="simplePage">
        <div className="welcomeCard">
          <h2>Quên mật khẩu</h2>
          <p>
            Chọn nhận mã qua email hoặc SMS. Mã được gửi tới thông tin đã lưu
            trong tài khoản.
          </p>
          <div className="contactTabs" aria-label="Cách nhận OTP">
            <button
              type="button"
              disabled={busy}
              className={resetChannel === "email" ? "selected" : ""}
              onClick={() => {
                setResetChannel("email");
                setRequestId("");
                setResetToken("");
                setMsg("");
              }}
            >
              <Mail />
              Email
            </button>
            <button
              type="button"
              disabled={busy}
              className={resetChannel === "sms" ? "selected" : ""}
              onClick={() => {
                setResetChannel("sms");
                setRequestId("");
                setResetToken("");
                setMsg("");
              }}
            >
              <Phone />
              SMS
            </button>
          </div>
          <p>
            {resetChannel === "sms"
              ? "Tài khoản cần có số điện thoại. SMS hiện hỗ trợ số Việt Nam (+84)."
              : "Tài khoản cần có email. Nếu đăng ký bằng SĐT, hãy thêm email trong Hồ sơ để nhận mã qua email."}
          </p>
          <form onSubmit={forgot}>
            <label>
              Email / số điện thoại
              <input
                value={form.identifier}
                onChange={(e) => {
                  setForm({ ...form, identifier: e.target.value });
                  setRequestId("");
                  setResetToken("");
                }}
                required
              />
            </label>
            <button className="primary" disabled={busy}>
              {busy ? "Đang xử lý..." : requestId ? "Gửi lại OTP" : "Gửi OTP"}
            </button>
          </form>
          {requestId && (
            <>
              <p>
                Mã có hạn 10 phút. Gửi lại sau ít nhất 60 giây; khi có mã mới,
                mã cũ hết hiệu lực.
              </p>
              <form onSubmit={reset}>
                <label>
                  OTP 6 số
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    pattern="[0-9]{6}"
                    required
                    value={resetToken}
                    onChange={(e) =>
                      setResetToken(e.target.value.replace(/\D/g, ""))
                    }
                  />
                </label>
                <label>
                  Mật khẩu mới
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                </label>
                <small>
                  Ít nhất 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc
                  biệt.
                </small>
                <button className="primary" disabled={busy}>
                  Đặt lại mật khẩu
                </button>
              </form>
            </>
          )}
          {msg && (
            <div className={msg.startsWith("✓") ? "message ok" : "message"}>
              {msg}
            </div>
          )}
          <button
            className="skip"
            onClick={() => {
              setScreen("auth");
              setMode("login");
              setMsg("");
              setRequestId("");
            }}
          >
            Quay lại đăng nhập
          </button>
        </div>
      </main>
    );

  return (
    <main className="shell">
      <section className="brand">
        <div className="logo">
          <WalletCards /> Sổ Thu Chi
        </div>
        <div>
          <span className="pill">Quản lý tài chính đơn giản hơn</span>
          <h1>
            Hiểu tiền của bạn.
            <br />
            Chủ động cho tương lai.
          </h1>
          <p>Theo dõi thu chi và tiến độ tiết kiệm trong một nơi.</p>
          <div className="benefits">
            <span>✓ Quản lý thiết bị đăng nhập</span>
            <span>✓ Bảo vệ tài khoản</span>
            <span>✓ Khôi phục bằng OTP email / SMS</span>
          </div>
        </div>
        <div className="secure">
          <ShieldCheck /> Chủ động quản lý tài khoản của bạn
        </div>
      </section>
      <section className="auth">
        <div className="card">
          <div className="tabs">
            <button
              className={mode === "login" ? "active" : ""}
              onClick={() => {
                setMode("login");
                setMsg("");
              }}
            >
              Đăng nhập
            </button>
            <button
              className={mode === "register" ? "active" : ""}
              onClick={() => {
                setMode("register");
                setMsg("");
              }}
            >
              Đăng ký
            </button>
          </div>
          <h2>
            {mode === "login"
              ? "Chào mừng bạn trở lại 👋"
              : "Tạo tài khoản mới"}
          </h2>
          <form onSubmit={submit}>
            {mode === "register" && (
              <>
                <label>
                  Họ và tên
                  <input
                    required
                    value={form.fullName}
                    onChange={(e) =>
                      setForm({ ...form, fullName: e.target.value })
                    }
                  />
                </label>
                <div className="contactTabs">
                  <button
                    type="button"
                    className={registerBy === "email" ? "selected" : ""}
                    onClick={() => setRegisterBy("email")}
                  >
                    <Mail /> Email
                  </button>
                  <button
                    type="button"
                    className={registerBy === "phone" ? "selected" : ""}
                    onClick={() => setRegisterBy("phone")}
                  >
                    <Phone /> Số điện thoại
                  </button>
                </div>
                {registerBy === "email" ? (
                  <label>
                    Email
                    <input
                      required
                      type="email"
                      value={form.email}
                      onChange={(e) =>
                        setForm({ ...form, email: e.target.value })
                      }
                    />
                  </label>
                ) : (
                  <label>
                    Số điện thoại
                    <input
                      required
                      value={form.phone}
                      onChange={(e) =>
                        setForm({ ...form, phone: e.target.value })
                      }
                    />
                  </label>
                )}
              </>
            )}
            {mode === "login" && (
              <label>
                Email hoặc số điện thoại
                <input
                  required
                  value={form.identifier}
                  onChange={(e) =>
                    setForm({ ...form, identifier: e.target.value })
                  }
                />
              </label>
            )}
            <label>
              Mật khẩu
              <div className="password">
                <input
                  required
                  type={show ? "text" : "password"}
                  value={form.password}
                  onChange={(e) =>
                    setForm({ ...form, password: e.target.value })
                  }
                />
                <button
                  type="button"
                  aria-label={show ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  onClick={() => setShow(!show)}
                >
                  {show ? <EyeOff /> : <Eye />}
                </button>
              </div>
            </label>
            {mode === "register" && (
              <div className="passwordRules">
                {Object.entries(checks).map(([k, v]) => (
                  <span key={k} className={v ? "pass" : ""}>
                    ✓ {k}
                  </span>
                ))}
              </div>
            )}
            {mode === "login" && (
              <button
                type="button"
                className="link forgotLink"
                onClick={() => {
                  setScreen("forgot");
                  setMsg("");
                }}
              >
                Quên mật khẩu?
              </button>
            )}
            <button className="primary" disabled={busy}>
              {busy
                ? "Đang xử lý..."
                : mode === "login"
                  ? "Đăng nhập"
                  : "Tạo tài khoản"}{" "}
              <ArrowRight />
            </button>
            {msg && <div className="message">{msg}</div>}
          </form>
        </div>
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <>
      <App />
      <ChatWidget />
    </>
  </BrowserRouter>,
);
