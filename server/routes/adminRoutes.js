import express from "express";
import protect from "../middlewares/authMiddleware.js";
import adminOnly from "../middlewares/adminMiddleware.js";
import { getSlowLoadSummary } from "../controllers/metricsController.js";
import { getUserJourney } from "../controllers/journeyController.js";
import { getAllUsers, getUserResumes, getResumeById, getUserProfile, backfillResumeDownloads } from "../controllers/adminController.js";

const adminRouter = express.Router();

adminRouter.get("/users", protect, adminOnly, getAllUsers);
adminRouter.get("/slow-loads", protect, adminOnly, getSlowLoadSummary);
adminRouter.get("/users/:userId/resumes", protect, adminOnly, getUserResumes);
adminRouter.get("/users/:userId/profile", protect, adminOnly, getUserProfile);
adminRouter.get("/users/:userId/journey", protect, adminOnly, getUserJourney);
adminRouter.get("/resumes/:resumeId", protect, adminOnly, getResumeById);
adminRouter.post("/resumes/:resumeId/backfill-downloads", protect, adminOnly, backfillResumeDownloads);

export default adminRouter;
