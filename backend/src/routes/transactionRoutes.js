import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  createTransaction,
  deleteTransaction,
  listTransactionOptions,
  listTransactions,
  updateTransaction,
} from "../controllers/transactionController.js";

const router = Router();
router.use(requireAuth);
router.get("/options", listTransactionOptions);
router.get("/", listTransactions);
router.post("/", createTransaction);
router.put("/:id", updateTransaction);
router.delete("/:id", deleteTransaction);

export default router;
