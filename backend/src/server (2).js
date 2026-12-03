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
app.use((err, req, res, next) => {
  console.error("API error:", err.code || err.name);
  if (err.type === "entity.parse.failed")
    return res.status(400).json({ message: "JSON không hợp lệ." });
  res.status(500).json({ message: "Đã có lỗi xảy ra. Vui lòng thử lại." });
});
app.listen(process.env.PORT || 5000, () =>
  console.log(`API: http://localhost:${process.env.PORT || 5000}`),
);
