import { Router } from "express";
import { login, register, logout } from "../controllers/authController.js";
import {
  forgotPassword,
  resetPassword,
} from "../controllers/securityController.js";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
const r = Router();
const resetLimit = rateLimit({ limit: 20 });
const loginLimit = rateLimit({ limit: 60 });
r.post("/register", loginLimit, register);
r.post("/login", loginLimit, login);
r.post("/forgot-password", resetLimit, forgotPassword);
r.post("/reset-password", resetLimit, resetPassword);
r.post("/logout", requireAuth, logout);
export default r;
