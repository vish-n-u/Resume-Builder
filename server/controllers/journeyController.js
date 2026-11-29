import User from "../models/User.js";
import Resume from "../models/Resume.js";
import DetailedResume from "../models/DetailedResume.js";
import Application from "../models/Application.js";

// ---------------------------------------------------------------------------
// User journey for the admin panel.
// Steps come from our own database. Visits / where they came from / recordings
// come from PostHog, only when POSTHOG_PERSONAL_API_KEY is set on the server
// (the key never goes to the browser).
// ---------------------------------------------------------------------------

export const JOURNEY_STEPS = [
  { key: "signed_up", label: "Signed up" },
  { key: "profile", label: "Profile added" },
  { key: "resume", label: "Resume created" },
  { key: "downloaded", label: "Downloaded" },
  { key: "applied", label: "Applied to a job" },
];

// Downloads have been recorded on the server since this date; before it, only PostHog knew.
const DOWNLOAD_TRACKING_START = new Date("2026-11-28T12:00:00Z");
// PostHog started recording app activity on this date.
const POSTHOG_START = new Date("2026-09-18T00:00:00Z");
const APPLIED_STATUSES = ["sent", "applied_externally"];
const GUEST_EMAIL = "guest@gmail.com";

const isGuest = (email) => (email || "").toLowerCase() === GUEST_EMAIL;

// How far each user got, for the Journey column in the user list (one query per collection)
export const getJourneyStages = async (userIds) => {
  const [profiles, resumeStats, applied] = await Promise.all([
    DetailedResume.find({ userId: { $in: userIds } }, "userId").lean(),
    Resume.aggregate([
      { $match: { userId: { $in: userIds } } },
      { $group: { _id: "$userId", count: { $sum: 1 }, downloads: { $sum: { $ifNull: ["$downloadCount", 0] } }, lastActive: { $max: "$updatedAt" } } },
    ]),
    Application.aggregate([
      { $match: { userId: { $in: userIds }, status: { $in: APPLIED_STATUSES } } },
      { $group: { _id: "$userId", count: { $sum: 1 } } },
    ]),
  ]);

  const hasProfile = new Set(profiles.map((p) => p.userId.toString()));
  const resumeMap = Object.fromEntries(resumeStats.map((r) => [r._id.toString(), r]));
  const appliedMap = Object.fromEntries(applied.map((a) => [a._id.toString(), a.count]));

  const stages = {};
  for (const id of userIds) {
    const key = id.toString();
    const r = resumeMap[key];
    const done = [
      true,
      hasProfile.has(key),
      !!r?.count,
      !!r?.downloads,
      !!appliedMap[key],
    ];
    // Furthest step reached, counting steps in order (a later step done also counts earlier ones)
    let reached = 0;
    done.forEach((d, i) => { if (d) reached = i; });
    stages[key] = {
      done,
      reached,
      resumeCount: r?.count || 0,
      downloads: r?.downloads || 0,
      applications: appliedMap[key] || 0,
      lastActive: r?.lastActive || null,
    };
  }
  return stages;
};

// ---------------------------- PostHog ------------------------------------

const posthogConfig = () => ({
  key: process.env.POSTHOG_PERSONAL_API_KEY,
  host: (process.env.POSTHOG_HOST || "https://us.posthog.com").replace(/\/$/, ""),
  project: process.env.POSTHOG_PROJECT_ID || "616609",
});

const cache = new Map(); // userId -> { at, data }
const CACHE_MS = 5 * 60 * 1000;

const runHogQL = async (query, values) => {
  const { key, host, project } = posthogConfig();
  const res = await fetch(`${host}/api/projects/${project}/query/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ query: { kind: "HogQLQuery", query, values } }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`PostHog answered ${res.status}`);
  const data = await res.json();
  return data.results || [];
};

const PAGE_NAMES = [
  [/^\/app\/builder/, "the resume editor"],
  [/^\/app\/profile/, "their profile"],
  [/^\/app\/jobs/, "Job Swipe"],
  [/^\/app\/applied/, "Applied jobs"],
  [/^\/app\/admin/, null],
  [/^\/view\//, "a shared resume"],
  [/^\/app\/?$/, "the dashboard"],
];
const pageName = (path) => {
  for (const [re, name] of PAGE_NAMES) if (re.test(path || "")) return name;
  return path || "a page";
};

const METHOD_NAMES = { pdf: "PDF upload", paste: "pasted text", quick_form: "quick form" };

const describe = (e) => {
  switch (e.event) {
    case "user_registered": return "Signed up";
    case "user_logged_in": return e.method === "guest" ? "Logged in as guest" : "Logged in";
    case "onboarding_resume_uploaded": return `Added their profile (${METHOD_NAMES[e.method] || "upload"})`;
    case "onboarding_skipped": return "Skipped onboarding";
    case "tailored_resume_generated": return "Created a tailored resume";
    case "resume_saved": return "Saved a resume";
    case "resume_downloaded": return "Downloaded a resume";
    case "resume_print_closed": return e.likelySaved === false ? "Closed the PDF window straight away (likely cancelled)" : null;
    case "slow_load_finished": return `Waited ${Math.round(e.seconds || 0)}s for the app to load`;
    case "slow_load_abandoned": return `Left during a slow load after ${Math.round(e.seconds || 0)}s`;
    default: return null;
  }
};

const buildPosthogJourney = async (userId) => {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;

  const rows = await runHogQL(
    `select timestamp, event, properties.$session_id, properties.$pathname, properties.$referring_domain,
            properties.$geoip_country_name, properties.$device_type, properties.utm_source,
            properties.method, properties.seconds_waited, properties.likely_saved
     from events
     where distinct_id in (select distinct_id from person_distinct_ids
                           where person_id = (select person_id from person_distinct_ids where distinct_id = {uid} limit 1))
       and timestamp > now() - interval 180 day
       and event in ('$pageview', 'user_registered', 'user_logged_in', 'onboarding_resume_uploaded', 'onboarding_skipped',
                     'tailored_resume_generated', 'resume_saved', 'resume_downloaded', 'resume_print_closed',
                     'slow_load_finished', 'slow_load_abandoned')
     order by timestamp asc
     limit 3000`,
    { uid: userId }
  );

  const events = rows.map((r) => ({
    at: r[0], event: r[1], session: r[2], path: r[3], referrer: r[4], country: r[5], device: r[6], utm: r[7],
    method: r[8], seconds: r[9], likelySaved: r[10],
  }));

  if (!events.length) {
    const empty = { enabled: true, found: false };
    cache.set(userId, { at: Date.now(), data: empty });
    return empty;
  }

  // Where they came from: the first page view's referrer (or UTM source)
  const first = events.find((e) => e.event === "$pageview") || events[0];
  const referrer = first.utm || first.referrer;
  const cameFrom = !referrer || referrer === "$direct" ? "Direct (typed the address or a bookmark)"
    : /flower-resume\.com/.test(referrer) ? "Your website (flower-resume.com)"
    : /google\./.test(referrer) ? "Google"
    : /chatgpt|openai/.test(referrer) ? "ChatGPT"
    : /facebook|instagram/.test(referrer) ? "Facebook / Instagram"
    : referrer;

  // Group into visits (PostHog sessions)
  const sessions = [];
  const bySession = new Map();
  for (const e of events) {
    const id = e.session || `no-session-${e.at.slice(0, 10)}`;
    if (!bySession.has(id)) { bySession.set(id, { id, start: e.at, end: e.at, steps: [], pages: [], lastPath: null }); sessions.push(bySession.get(id)); }
    const s = bySession.get(id);
    s.end = e.at;
    if (e.event === "$pageview") {
      const name = pageName(e.path);
      if (name && !s.pages.includes(name)) { s.pages.push(name); s.steps.push(`Opened ${name}`); }
      if (name) s.lastPath = name;
      continue;
    }
    const text = describe(e);
    if (text && s.steps[s.steps.length - 1] !== text) s.steps.push(text);
  }

  const { host, project } = posthogConfig();
  const visits = sessions.reverse().map((s) => ({
    start: s.start,
    minutes: Math.max(1, Math.round((new Date(s.end) - new Date(s.start)) / 60000)),
    steps: s.steps.slice(0, 12),
    moreSteps: Math.max(0, s.steps.length - 12),
    leftFrom: s.lastPath,
    recordingUrl: s.id.startsWith("no-session") ? null : `${host}/project/${project}/replay/${s.id}`,
  }));

  const count = (name) => events.filter((e) => e.event === name).length;
  const longestWait = Math.max(0, ...events.filter((e) => e.event.startsWith("slow_load")).map((e) => e.seconds || 0));
  const warnings = [];
  if (count("slow_load_abandoned")) warnings.push(`Left during a slow load (${count("slow_load_abandoned")}×)`);
  if (longestWait > 30) warnings.push(`Waited ${Math.round(longestWait)}s for the app`);
  if (count("onboarding_skipped")) warnings.push("Skipped onboarding");
  const cancels = events.filter((e) => e.event === "resume_print_closed" && e.likelySaved === false).length;
  if (cancels) warnings.push(`Cancelled the PDF download (${cancels}×)`);

  const data = {
    enabled: true,
    found: true,
    firstSeen: events[0].at,
    lastSeen: events[events.length - 1].at,
    visitCount: sessions.length,
    cameFrom,
    country: first.country || null,
    device: first.device || null,
    visits: visits.slice(0, 15),
    olderVisits: Math.max(0, visits.length - 15),
    warnings,
  };
  cache.set(userId, { at: Date.now(), data });
  return data;
};

// ---------------------------- endpoint ------------------------------------

// GET /api/admin/users/:userId/journey
export const getUserJourney = async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findById(userId, "name email createdAt").lean();
    if (!user) return res.status(404).json({ message: "User not found" });

    const [profile, resumes, applications] = await Promise.all([
      DetailedResume.findOne({ userId }, "createdAt updatedAt").lean(),
      Resume.find({ userId }, "title createdAt updatedAt downloadCount lastDownloadedAt").sort({ createdAt: 1 }).lean(),
      Application.find({ userId }, "status createdAt sentAt").sort({ createdAt: 1 }).lean(),
    ]);

    const downloaded = resumes.filter((r) => r.downloadCount > 0);
    const totalDownloads = downloaded.reduce((sum, r) => sum + r.downloadCount, 0);
    const applied = applications.filter((a) => APPLIED_STATUSES.includes(a.status));
    const drafts = applications.filter((a) => a.status === "draft").length;
    const firstDownload = downloaded.map((r) => r.lastDownloadedAt).filter(Boolean).sort()[0] || null;
    const allBeforeTracking = resumes.length > 0 && resumes.every((r) => new Date(r.updatedAt) < DOWNLOAD_TRACKING_START);

    const steps = [
      { key: "signed_up", label: "Signed up", done: true, at: user.createdAt },
      { key: "profile", label: "Profile added", done: !!profile, at: profile?.createdAt || null },
      {
        key: "resume", label: "Resume created", done: resumes.length > 0, at: resumes[0]?.createdAt || null,
        detail: resumes.length ? `${resumes.length} resume${resumes.length === 1 ? "" : "s"} · first: "${resumes[0].title}"` : null,
      },
      {
        key: "downloaded", label: "Downloaded", done: totalDownloads > 0, at: firstDownload,
        detail: totalDownloads ? `${totalDownloads} download${totalDownloads === 1 ? "" : "s"} across ${downloaded.length} resume${downloaded.length === 1 ? "" : "s"}`
          : allBeforeTracking ? "Not tracked: their resumes are older than download tracking (28/11/2026)" : null,
        dateIsApprox: totalDownloads > 0, // we store the latest download per resume, not the first
      },
      {
        key: "applied", label: "Applied to a job", done: applied.length > 0, at: applied[0]?.sentAt || applied[0]?.createdAt || null,
        detail: applied.length || drafts ? `${applied.length} sent${drafts ? ` · ${drafts} draft${drafts === 1 ? "" : "s"} not sent` : ""}` : null,
      },
    ];

    // Warnings we can tell from the database alone
    const warnings = [];
    const dayMs = 24 * 60 * 60 * 1000;
    if (!profile && Date.now() - new Date(user.createdAt) > dayMs) warnings.push("No profile a day after signing up");
    if (profile && !resumes.length && Date.now() - new Date(profile.createdAt) > dayMs) warnings.push("Added a profile but never made a resume");
    if (resumes.length && !totalDownloads && !allBeforeTracking) warnings.push("Made resumes but never downloaded");

    let activity;
    if (!process.env.POSTHOG_PERSONAL_API_KEY) {
      activity = { enabled: false };
    } else {
      try {
        activity = await buildPosthogJourney(userId.toString());
      } catch (error) {
        activity = { enabled: true, error: "Couldn't reach PostHog right now" };
      }
    }

    res.json({
      user: { _id: user._id, name: user.name, email: user.email, createdAt: user.createdAt },
      isGuest: isGuest(user.email),
      joinedBeforeTracking: new Date(user.createdAt) < POSTHOG_START,
      steps,
      reached: steps.reduce((acc, s, i) => (s.done ? i : acc), 0),
      warnings: [...(activity?.warnings || []), ...warnings],
      activity,
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};
