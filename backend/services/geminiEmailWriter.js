// Back on Track (UC-4): writes the personal warning email with Google Gemini.
//
// Privacy: Gemini only ever receives grades, course codes and the reasons the
// student was flagged — never a name, ID or email address. The backend adds the
// greeting afterwards. If Gemini is not configured or the call fails, a fixed
// template is used, so a warning is never lost because the AI is unavailable.
//
// Configuration (backend/.env):
//   GEMINI_API_KEY   key from Google AI Studio (leave empty to always use the template)
//   GEMINI_MODEL     optional, defaults to gemini-3.5-flash
//   GEMINI_FALLBACK_MODEL  optional second model tried when the first stays busy (503)

const DEFAULT_MODEL = "gemini-3.5-flash";
const TIMEOUT_MS = 15000;

const SIGNAL_TEXT = {
    slipping: "their latest term GPA is noticeably worse than their own usual level",
    failed_course: "they failed a course last term",
    close_to_probation: "their cumulative GPA is close to the probation line"
};

function buildPrompt({ signals, termLabel, latestGpa, previousAverage, droppedCourses }) {
    const facts = [
        `GUC grading scale: 0.7 is the best grade, 4.0 is the lowest pass, a higher number is worse. Probation starts at a cumulative GPA of 3.70.`,
        termLabel ? `Most recent finished term: ${termLabel}.` : null,
        latestGpa != null ? `Term GPA in that term: ${latestGpa.toFixed(2)}.` : null,
        previousAverage != null ? `Average of the student's earlier terms: ${previousAverage.toFixed(2)}.` : null,
        droppedCourses?.length ? `Courses where the grade fell: ${droppedCourses.join(", ")}.` : null,
        `Why the student was flagged: ${signals.map(signal => `${SIGNAL_TEXT[signal.type] || signal.type} (${signal.detail})`).join("; ")}.`
    ].filter(Boolean);

    return [
        "You write short, warm emails for a university's student-success service.",
        "Write the body of an email to a student whose grades suggest they may be struggling.",
        "Rules:",
        "- 90 to 150 words, plain text, no subject line, no greeting line and no sign-off (they are added separately).",
        "- Supportive and respectful, never alarming or judgmental. A low grade does not mean a weak student.",
        "- Mention specifically what changed, using only the facts below. Do not invent numbers or courses.",
        "- Offer free, one-to-one support from an academic advisor (meetings and a personal study plan) and say they can accept it on the Back on Track page of the scheduling system.",
        "- Do not give medical, psychological or legal advice.",
        "",
        "Facts:",
        ...facts.map(fact => `- ${fact}`)
    ].join("\n");
}

function templateBody({ signals, termLabel, droppedCourses }) {
    const reasons = signals.map(signal => `- ${signal.detail}`).join("\n");
    const courses = droppedCourses?.length ? `\nCourses to look at together: ${droppedCourses.join(", ")}.\n` : "";
    return `We noticed some changes in your results${termLabel ? ` for ${termLabel}` : ""}:\n${reasons}\n${courses}\n`
        + "A lower grade does not mean you are not capable. Often something else is getting in the way, and it can be fixed. "
        + "Back on Track gives you free, one-to-one support from an academic advisor, who will help you find out what is "
        + "getting in the way and build a study plan with you.\n\n"
        + "To accept, open the Back on Track page in the scheduling system. If you prefer not to, you can dismiss the offer there.";
}

// Google answers 429/500/503 when it is busy; those are worth trying again.
const RETRYABLE = new Set([429, 500, 503]);
const RETRY_DELAYS_MS = [2000, 6000];

async function callGemini({ fetchImpl, key, model, prompt }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetchImpl(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json", "x-goog-api-key": key },
                body: JSON.stringify({
                    contents: [{ role: "user", parts: [{ text: prompt }] }],
                    generationConfig: { temperature: 0.6, maxOutputTokens: 2048 }
                }),
                signal: controller.signal
            }
        );
        if (!response.ok) {
            const error = new Error(`Gemini responded ${response.status}`);
            error.status = response.status;
            throw error;
        }
        const data = await response.json();
        const text = data?.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("").trim();
        if (!text || text.length < 40) throw new Error("Gemini returned an empty email");
        return text;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Returns { body, writtenBy: "gemini" | "template" }. Never throws.
 * Busy answers (429/500/503) and timeouts are retried twice; GEMINI_FALLBACK_MODEL,
 * if set, gets one last try. `fetchImpl` and `sleep` are injectable for tests.
 */
async function writeWarningBody(facts, { fetchImpl = globalThis.fetch, env = process.env, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
    const key = env.GEMINI_API_KEY?.trim();
    if (!key || typeof fetchImpl !== "function") return { body: templateBody(facts), writtenBy: "template" };

    const prompt = buildPrompt(facts);
    const model = env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
    const fallback = env.GEMINI_FALLBACK_MODEL?.trim();
    const attempts = [model, ...RETRY_DELAYS_MS.map(() => model), ...(fallback && fallback !== model ? [fallback] : [])];

    let lastError = null;
    for (let i = 0; i < attempts.length; i += 1) {
        if (i > 0) await sleep(RETRY_DELAYS_MS[i - 1] ?? 2000);
        try {
            return { body: await callGemini({ fetchImpl, key, model: attempts[i], prompt }), writtenBy: "gemini" };
        } catch (error) {
            lastError = error;
            const retryable = RETRYABLE.has(error.status) || error.name === "AbortError";
            if (!retryable) break; // a wrong key or model will not fix itself
            console.warn(`[back-on-track] Gemini busy (${error.message}), trying again (${i + 1}/${attempts.length})`);
        }
    }
    console.error("[back-on-track] Gemini email failed, using the template:", lastError?.message);
    return { body: templateBody(facts), writtenBy: "template" };
}

module.exports = { writeWarningBody, buildPrompt, templateBody };
