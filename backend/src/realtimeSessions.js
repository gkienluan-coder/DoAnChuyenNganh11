import jwt from "jsonwebtoken";
import { pool } from "./config/db.js";

// SSE clients are keyed by JWT jti. This keeps real-time logout scoped to one login session.
const clients = new Map();

function addClient(jti, res) {
  if (!clients.has(jti)) clients.set(jti, new Set());
  clients.get(jti).add(res);
}
function removeClient(jti, res) {
  const set = clients.get(jti);
  if (!set) return;
  set.delete(res);
  if (!set.size) clients.delete(jti);
}

export async function sessionEvents(req, res) {
  try {
    const payload = req.user;
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    addClient(payload.jti, res);

    const heartbeat = setInterval(async () => {
      try {
        const [active] = await pool.query(
          `SELECT s.id FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.user_id=? AND s.token_jti=? AND s.revoked_at IS NULL AND s.expires_at>NOW() AND u.status='active' LIMIT 1`,
          [payload.id, payload.jti],
        );
        if (!active.length) {
          res.write("event: session_revoked\ndata: {}\n\n");
          res.end();
          clearInterval(heartbeat);
          removeClient(payload.jti, res);
          return;
        }
        res.write(": keep-alive\n\n");
      } catch {
        res.end();
        clearInterval(heartbeat);
        removeClient(payload.jti, res);
      }
    }, 15000);
    res.on("close", () => {
      clearInterval(heartbeat);
      removeClient(payload.jti, res);
    });
  } catch {
    return res.status(401).end();
  }
}

export function notifySessionRevoked(jti, reason = "session_revoked") {
  const set = clients.get(jti);
  if (!set) return;
  const packet = `event: session_revoked\ndata: ${JSON.stringify({ reason })}\n\n`;
  for (const res of [...set]) {
    try {
      res.write(packet);
      res.end();
    } catch {}
  }
}
