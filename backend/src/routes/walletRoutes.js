import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { createWallet, listWallets } from "../controllers/walletController.js";

const router = Router();
router.use(requireAuth);
router.get("/", listWallets);
router.post("/", createWallet);

export default router;
