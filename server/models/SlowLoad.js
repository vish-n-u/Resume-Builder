import mongoose from "mongoose";

// One record per slow wait on the server (more than 3 seconds, when the
// "Lots of people are using Flower Resume right now" message appears).
export const SLOW_LOAD_SCREENS = ["app_start", "login", "signup", "guest_login", "shared_resume"];
export const SLOW_LOAD_OUTCOMES = ["finished", "abandoned"];

const SlowLoadSchema = new mongoose.Schema({
    where: { type: String, enum: SLOW_LOAD_SCREENS, required: true },
    // finished = waited and got in; abandoned = closed / refreshed / went back while waiting
    outcome: { type: String, enum: SLOW_LOAD_OUTCOMES, required: true },
    secondsWaited: { type: Number, min: 0, max: 3600 },
    switchedTabs: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
}, { minimize: false });

// Keep a year of records
SlowLoadSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 365, name: "expire_after_1y" });

const SlowLoad = mongoose.model("SlowLoad", SlowLoadSchema);

export default SlowLoad;
