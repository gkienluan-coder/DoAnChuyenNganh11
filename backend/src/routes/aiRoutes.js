import { Router } from "express";
import {
  aiChat,
  aiChatLimit,
  aiHealth,
  aiInternalFinance,
} from "../controllers/aiController.js";
import { requireAuth } from "../middleware/auth.js";

const r = Router();
r.get("/health", aiHealth);
r.post("/chat", requireAuth, aiChatLimit, aiChat);
r.post("/internal/finance", aiInternalFinance);

export default r;
