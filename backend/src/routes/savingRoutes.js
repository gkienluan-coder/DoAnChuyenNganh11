import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  listGoals,
  getGoal,
  createGoal,
  updateGoal,
  deleteGoal,
  listEntries,
  addEntry,
} from "../controllers/savingController.js";
const r = Router();
r.use(requireAuth);
r.get("/", listGoals);
r.post("/", createGoal);
r.get("/:id", getGoal);
r.put("/:id", updateGoal);
r.delete("/:id", deleteGoal);
r.get("/:id/entries", listEntries);
r.post("/:id/entries", addEntry);
export default r;
