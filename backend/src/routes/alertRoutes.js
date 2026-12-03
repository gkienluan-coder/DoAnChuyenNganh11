import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  listAlerts,
  markRead,
  markAllRead,
} from "../controllers/alertController.js";
const r = Router();
r.use(requireAuth);
r.get("/", listAlerts);
r.post("/read-all", markAllRead);
r.put("/:id/read", markRead);
export default r;
