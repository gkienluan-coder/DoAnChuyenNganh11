import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  listBudgets,
  getBudget,
  createBudget,
  updateBudget,
  deleteBudget,
} from "../controllers/budgetController.js";
const r = Router();
r.use(requireAuth);
r.get("/", listBudgets);
r.post("/", createBudget);
r.get("/:id", getBudget);
r.put("/:id", updateBudget);
r.delete("/:id", deleteBudget);
export default r;
