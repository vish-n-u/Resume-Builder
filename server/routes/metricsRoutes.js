import express from "express";
import { recordSlowLoad } from "../controllers/metricsController.js";

const metricsRouter = express.Router();

// sendBeacon posts text/plain; parse it as text so the controller can read it
metricsRouter.post("/slow-load", express.text({ type: "text/plain", limit: "2kb" }), recordSlowLoad);

export default metricsRouter;
