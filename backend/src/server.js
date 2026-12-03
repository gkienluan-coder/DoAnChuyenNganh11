import express from "express";
import cors from "cors";
import "dotenv/config";
import { pool } from "./config/db.js";
import authRoutes from "./routes/authRoutes.js";
import profileRoutes from "./routes/profileRoutes.js";
import securityRoutes from "./routes/securityRoutes.js";
import budgetRoutes from "./routes/budgetRoutes.js";
import savingRoutes from "./routes/savingRoutes.js";
import alertRoutes from "./routes/alertRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";
import transactionRoutes from "./routes/transactionRoutes.js";
import walletRoutes from "./routes/walletRoutes.js";
import categoryRoutes from "./routes/categoryRoutes.js";
import exportRoutes from "./routes/exportRoutes.js";
import { ensureDefaultCategories } from "./services/defaultCategories.js";
if (
  !process.env.JWT_SECRET ||
  process.env.JWT_SECRET.startsWith("CHANGE_") ||
  process.env.JWT_SECRET.length < 32
)
  throw new Error(
    "JWT_SECRET phải là chuỗi riêng ngẫu nhiên ít nhất 32 ký tự.",
  );
const app = express();
app.use(
  cors({
    origin: (origin, cb) => {
      if (
        !origin ||
        /^http:\/\/(localhost|127\.0\.0\.1):517[3-9]$/.test(origin)
      )
        return cb(null, true);
      return cb(new Error("CORS_NOT_ALLOWED"));
    },
  }),
);
app.use(express.json({ limit: "1mb" }));
app.get("/api/health", async (req, res) => {
  await pool.query("SELECT 1");
  res.json({ message: "API và MySQL đang hoạt động." });
});
app.use("/api/auth", authRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/security", securityRoutes);
app.use("/api/budgets", budgetRoutes);
app.use("/api/saving-goals", savingRoutes);
app.use("/api/alerts", alertRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/transactions", transactionRoutes);
app.use("/api/wallets", walletRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/exports", exportRoutes);
app.use("/api/ai", aiRoutes);
app.use((err, req, res, next) => {
  console.error("API error:", err.code || err.name);
  if (err.type === "entity.parse.failed")
    return res.status(400).json({ message: "JSON không hợp lệ." });
  if (
    ["ECONNREFUSED", "ETIMEDOUT", "EHOSTUNREACH", "ENOTFOUND"].includes(
      err.code,
    )
  )
    return res.status(503).json({
      message:
        "Không kết nối được MySQL. Hãy kiểm tra MySQL Server và DB_HOST/DB_PORT trong backend/.env.",
    });
  if (err.code === "ER_ACCESS_DENIED_ERROR")
    return res.status(503).json({
      message:
        "MySQL từ chối kết nối. Hãy kiểm tra DB_USER/DB_PASSWORD trong backend/.env.",
    });
  if (err.code === "ER_BAD_DB_ERROR")
    return res.status(503).json({
      message:
        "Không tìm thấy database. Hãy kiểm tra DB_NAME và chạy database/INSTALL_ALL.sql trong MySQL Workbench.",
    });
  if (err.code === "ER_NO_SUCH_TABLE")
    return res.status(503).json({
      message:
        "CSDL thiếu bảng cần thiết. Hãy chạy database/INSTALL_ALL.sql trong MySQL Workbench.",
    });
  res.status(500).json({ message: "Đã có lỗi xảy ra. Vui lòng thử lại." });
});
ensureDefaultCategories(pool)
  .then(() => {
    app.listen(process.env.PORT || 5000, () =>
      console.log(`API: http://localhost:${process.env.PORT || 5000}`),
    );
  })
  .catch((error) => {
    console.error(
      "Không khởi tạo được danh mục mặc định:",
      error.code || error.message,
    );
    process.exitCode = 1;
  });
