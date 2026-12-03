import { Router } from "express";
import { downloadExport, previewExport } from "../controllers/exportController.js";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";

const router = Router();
router.use(requireAuth, rateLimit({ limit: 10, windowMs: 60 * 1000 }));
router.post("/preview", previewExport);
router.post("/xlsx", downloadExport);

export default router;
