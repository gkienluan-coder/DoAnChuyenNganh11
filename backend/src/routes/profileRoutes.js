import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  getProfile,
  updateProfile,
  changePassword,
  setOnboarding,
} from "../controllers/profileController.js";
const r = Router();
r.use(requireAuth);
r.get("/", getProfile);
r.put("/", updateProfile);
r.put("/password", changePassword);
r.put("/onboarding", setOnboarding);
export default r;
