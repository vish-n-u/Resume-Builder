import OpenAI from "openai";

const ai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY
});

// Which OpenAI model each kind of job uses. Change on Render without touching code.
// GPT-4.1 / GPT-4o mini are removed from OpenAI's API on 14 Jan 2027.
//   writing: text the user reads (tailored resumes, summaries, bullet points, emails)
//   extract: reading data out of text (resume parsing, job-post analysis, classification)
export const MODELS = {
    writing: process.env.OPENAI_MODEL_WRITING || "gpt-6.1-terra",
    extract: process.env.OPENAI_MODEL_EXTRACT || "gpt-6-luna",
};

// "none" keeps answers fast and lets us keep each feature's temperature setting.
// Set OPENAI_REASONING_EFFORT=low (or medium) on Render to trade speed for more careful output.
const REASONING_EFFORT = process.env.OPENAI_REASONING_EFFORT || "none";

// GPT-5/GPT-6 and o-series models are reasoning models: they take a reasoning effort, and
// reject temperature / top_p unless the effort is "none" (which only some of them accept).
const isReasoningModel = (model) => /^(gpt-5|gpt-6|o\d)/.test(model || "");
const acceptsNoneEffort = (model) => /^(gpt-6-sol|gpt-6-luna|gpt-6\.1-terra|gpt-5\.[1-9])/.test(model || "");

// Adjusts a Chat Completions request so the same code works on old and new models
export const prepareRequest = (request) => {
    const prepared = { ...request };
    if (!isReasoningModel(prepared.model)) return prepared;

    let effort = REASONING_EFFORT;
    if (effort === "none" && !acceptsNoneEffort(prepared.model)) effort = "low";
    prepared.reasoning_effort = effort;

    if (effort !== "none") {
        delete prepared.temperature;
        delete prepared.top_p;
        delete prepared.logprobs;
        delete prepared.top_logprobs;
    }
    if (prepared.max_tokens) {
        prepared.max_completion_tokens = prepared.max_tokens;
        delete prepared.max_tokens;
    }
    return prepared;
};

// Use this instead of ai.chat.completions.create
export const createChatCompletion = (request) => ai.chat.completions.create(prepareRequest(request));

export default ai
