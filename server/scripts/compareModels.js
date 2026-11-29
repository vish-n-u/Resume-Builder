// Compare OpenAI models side by side on the same resume and job post.
//
//   cd server
//   node scripts/compareModels.js my-resume.txt job-post.txt
//   node scripts/compareModels.js my-resume.txt job-post.txt gpt-4.1,gpt-6.1-terra,gpt-6-luna
//
// my-resume.txt: your resume as plain text (copy it out of a PDF or Word file)
// job-post.txt:  a job description as plain text
// Uses OPENAI_API_KEY from server/.env. Nothing is saved to the database.
// Results: server/compare-output/comparison.html (open it in a browser) plus one JSON file per model.
// Cost: a few US cents per model.

import "dotenv/config";
import fs from "fs";
import path from "path";
import { MODELS } from "../configs/ai.js";
import Resume from "../models/Resume.js";
import { extractResumeData, tailorResumeCore } from "../controllers/aiController.js";

const [resumeFile, jobFile, modelList] = process.argv.slice(2);
if (!resumeFile || !jobFile) {
    console.log("Usage: node scripts/compareModels.js <resume.txt> <job-post.txt> [model1,model2,...]");
    process.exit(1);
}
if (!process.env.OPENAI_API_KEY) {
    console.log("OPENAI_API_KEY is missing. Add it to server/.env first.");
    process.exit(1);
}

const models = (modelList || "gpt-4.1,gpt-6.1-terra,gpt-6-luna").split(",").map((m) => m.trim()).filter(Boolean);
const resumeText = fs.readFileSync(resumeFile, "utf8");
const jobDescription = fs.readFileSync(jobFile, "utf8");
const title = jobDescription.split("\n").find((l) => l.trim())?.trim().slice(0, 80) || "Comparison";
const outDir = path.resolve("compare-output");
fs.mkdirSync(outDir, { recursive: true });

// Keep the tailored resume in memory instead of writing it to the database
Resume.create = async (data) => data;

const stripHtml = (s) => String(s || "").replace(/<li>/g, "\n• ").replace(/<[^>]+>/g, "").replace(/\n{2,}/g, "\n").trim();
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

console.log(`Reading your resume with ${MODELS.extract}…`);
const profile = await extractResumeData(resumeText);
console.log(`Found ${profile.experience.length} jobs, ${profile.skills.length} skills.\n`);

const results = [];
for (const model of models) {
    MODELS.writing = model;
    process.stdout.write(`Tailoring with ${model}… `);
    const started = Date.now();
    try {
        const resume = await tailorResumeCore({ userId: "compare", jobDescription, title, detailedResume: profile });
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        console.log(`done in ${seconds}s`);
        fs.writeFileSync(path.join(outDir, `${model}.json`), JSON.stringify(resume, null, 2));
        results.push({ model, seconds, resume });
    } catch (error) {
        console.log(`failed: ${error.message}`);
        results.push({ model, error: error.message });
    }
}

const column = (r) => {
    if (r.error) return `<section><h2>${esc(r.model)}</h2><p class="err">Failed: ${esc(r.error)}</p></section>`;
    const x = r.resume;
    const jobs = (x.experience || []).map((e) => `<h4>${esc(e.position)} · ${esc(e.company)}</h4><pre>${esc(stripHtml(e.description))}</pre>`).join("");
    const projects = (x.project || []).map((p) => `<h4>${esc(p.name)}</h4><pre>${esc(stripHtml(p.description))}</pre>`).join("");
    return `<section><h2>${esc(r.model)}</h2><p class="meta">${r.seconds}s</p>
      <h3>Summary</h3><p>${esc(stripHtml(x.professional_summary))}</p>
      <h3>Skills</h3><p>${esc((x.skills || []).join(", "))}</p>
      <h3>Experience</h3>${jobs}${projects ? `<h3>Projects</h3>${projects}` : ""}</section>`;
};

fs.writeFileSync(path.join(outDir, "comparison.html"), `<!DOCTYPE html><meta charset="utf-8"><title>Model comparison</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:24px;color:#1e293b}h1{font-size:22px}
.cols{display:grid;grid-template-columns:repeat(${results.length},minmax(280px,1fr));gap:16px;overflow-x:auto}
section{border:1px solid #e2e8f0;border-radius:12px;padding:16px}h2{margin:0;font-size:18px;color:#b45309}
h3{font-size:14px;margin:16px 0 4px;color:#475569}h4{font-size:14px;margin:10px 0 2px}pre{white-space:pre-wrap;font:inherit;margin:0}
.meta{color:#64748b;margin:2px 0 0}.err{color:#b91c1c}</style>
<h1>Same resume, same job: ${esc(title)}</h1><p>Look for: invented facts, use of the job's keywords, bullet quality, and anything missing from your real resume.</p>
<div class="cols">${results.map(column).join("")}</div>`);

console.log(`\nOpen ${path.join(outDir, "comparison.html")} to compare.`);
