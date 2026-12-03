import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  listSessions,
  revokeSession,
  revokeOthers,
  auditLogs,
} from "../controllers/securityController.js";
import { sessionEvents } from "../realtimeSessions.js";
const r = Router();
// Authenticated SSE is read using fetch with Authorization header.
r.get("/events", requireAuth, sessionEvents);
r.use(requireAuth);
r.get("/sessions", listSessions);
r.delete("/sessions/:id", revokeSession);
r.post("/sessions/revoke-others", revokeOthers);
r.get("/audit-logs", auditLogs);
export default r;
