import SlowLoad, { SLOW_LOAD_SCREENS, SLOW_LOAD_OUTCOMES } from "../models/SlowLoad.js";

// Public: the app reports a slow wait here. Leaving the page sends it with
// navigator.sendBeacon, which arrives as text/plain, so the body may be a string.
// POST /api/metrics/slow-load  { where, outcome, secondsWaited, switchedTabs }
export const recordSlowLoad = async (req, res) => {
    try {
        let body = req.body;
        if (typeof body === "string") {
            try { body = JSON.parse(body); } catch { body = {}; }
        }
        const { where, outcome } = body || {};
        if (!SLOW_LOAD_SCREENS.includes(where) || !SLOW_LOAD_OUTCOMES.includes(outcome)) {
            return res.status(400).json({ message: "Invalid slow-load report" });
        }
        const seconds = Math.min(3600, Math.max(0, Number(body.secondsWaited) || 0));
        await SlowLoad.create({ where, outcome, secondsWaited: Math.round(seconds * 10) / 10, switchedTabs: !!body.switchedTabs });
        return res.status(204).end();
    } catch (error) {
        return res.status(500).json({ message: "Server error" });
    }
};

// Admin: summary of slow waits for the last N days (default 30)
// GET /api/admin/slow-loads?days=30
export const getSlowLoadSummary = async (req, res) => {
    try {
        const days = Math.min(365, Math.max(1, parseInt(req.query.days, 10) || 30));
        const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

        const rows = await SlowLoad.aggregate([
            { $match: { createdAt: { $gte: since } } },
            { $group: {
                _id: { where: "$where", outcome: "$outcome" },
                count: { $sum: 1 },
                avgSeconds: { $avg: "$secondsWaited" },
            } },
        ]);

        const byScreen = {};
        const totals = { finished: 0, abandoned: 0, finishedSeconds: 0, abandonedSeconds: 0 };
        for (const row of rows) {
            const { where, outcome } = row._id;
            byScreen[where] = byScreen[where] || { where, finished: 0, abandoned: 0, avgWaitFinished: null, avgWaitAbandoned: null };
            byScreen[where][outcome] = row.count;
            byScreen[where][outcome === "finished" ? "avgWaitFinished" : "avgWaitAbandoned"] = Math.round(row.avgSeconds * 10) / 10;
            totals[outcome] += row.count;
            totals[outcome + "Seconds"] += row.avgSeconds * row.count;
        }

        const recent = await SlowLoad.find({ createdAt: { $gte: since } })
            .sort({ createdAt: -1 }).limit(20)
            .select("where outcome secondsWaited switchedTabs createdAt").lean();

        return res.json({
            days,
            totals: {
                slow: totals.finished + totals.abandoned,
                finished: totals.finished,
                abandoned: totals.abandoned,
                avgWaitFinished: totals.finished ? Math.round(totals.finishedSeconds / totals.finished * 10) / 10 : null,
                avgWaitAbandoned: totals.abandoned ? Math.round(totals.abandonedSeconds / totals.abandoned * 10) / 10 : null,
            },
            byScreen: Object.values(byScreen).sort((a, b) => (b.finished + b.abandoned) - (a.finished + a.abandoned)),
            recent,
        });
    } catch (error) {
        return res.status(500).json({ message: "Server error" });
    }
};
