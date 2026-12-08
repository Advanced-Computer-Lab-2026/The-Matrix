// Back on Track: AI monitoring rules (UC-4), the path tracker (UC-14) and the email writer.
const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluateStudent, termGpas, gradeNeededToLeaveProbation, buildPath } = require("../services/backOnTrackRules");
const { writeWarningBody, buildPrompt } = require("../services/geminiEmailWriter");

const term = (academicYear, season) => ({ _id: `${academicYear}-${season}`, academicYear, season });
const W24 = term("2024/2025", "Winter"), S25 = term("2024/2025", "Spring"), W25 = term("2025/2026", "Winter"), CUR = term("2026/2027", "Winter");
let n = 0;
const course = (code, creditHours = 4) => ({ _id: `c-${code}`, code, creditHours });
const rec = (t, code, grade, extra = {}) => ({ _id: `r${n++}`, term: t, course: course(code, extra.hours), grade: grade == null ? null : String(grade), status: extra.status || (grade > 4 ? "failed" : "completed"), assessmentPeriod: extra.period || "Regular", attemptNumber: extra.attempt || 1 });

test("term GPA is credit-weighted and a makeup replaces the regular attempt", () => {
    const history = termGpas([
        rec(W24, "A", 2.0, { hours: 4 }),
        rec(W24, "B", 5.0, { hours: 2, status: "failed" }),
        rec(W24, "B", 2.0, { hours: 2, period: "First Makeup" }),
        rec(CUR, "C", null, { status: "current" })
    ]);
    assert.equal(history.length, 1);
    assert.equal(history[0].gpa, 2.0);
    assert.deepEqual(history[0].failedCourses, []);
});

test("slipping: 2.4 then 2.9 is flagged (21% and 0.5 points worse)", () => {
    const result = evaluateStudent({ student: { gpa: 2.6 }, records: [rec(W24, "A", 2.3), rec(S25, "B", 2.5), rec(W25, "C", 2.9), rec(W25, "D", 2.9)] });
    assert.deepEqual(result.signals.map(s => s.type), ["slipping"]);
    assert.equal(result.previousAverage, 2.4);
    assert.equal(result.latestGpa, 2.9);
    assert.equal(result.termKey, W25._id);
});

test("slipping needs both 15% and 0.3 points: 1.0 then 1.15 is not flagged", () => {
    const result = evaluateStudent({ student: { gpa: 1.05 }, records: [rec(W24, "A", 1.0), rec(W25, "B", 1.15)] });
    assert.deepEqual(result.signals, []);
});

test("a failed course is flagged even when the GPA barely moves", () => {
    const result = evaluateStudent({ student: { gpa: 2.0 }, records: [rec(W24, "A", 2.0), rec(W25, "B", 1.3), rec(W25, "C", 1.3), rec(W25, "D", 1.3), rec(W25, "E", 5.0)] });
    assert.ok(result.signals.some(s => s.type === "failed_course" && s.detail.includes("E")));
});

test("a failed course passed in a makeup of the same term is not flagged", () => {
    const result = evaluateStudent({ student: { gpa: 2.0 }, records: [rec(W24, "A", 2.0), rec(W25, "B", 5.0), rec(W25, "B", 2.0, { period: "First Makeup" })] });
    assert.ok(!result.signals.some(s => s.type === "failed_course"));
});

test("close to probation: cumulative 3.30 or worse is flagged with no drop", () => {
    assert.ok(evaluateStudent({ student: { gpa: 3.3 }, records: [rec(W24, "A", 3.3), rec(W25, "B", 3.3)] }).signals.some(s => s.type === "close_to_probation"));
    assert.ok(!evaluateStudent({ student: { gpa: 3.29 }, records: [rec(W24, "A", 3.3), rec(W25, "B", 3.3)] }).signals.some(s => s.type === "close_to_probation"));
});

test("first-term students skip the slipping check but keep the other two", () => {
    const result = evaluateStudent({ student: { gpa: 3.5 }, records: [rec(W25, "A", 5.0), rec(W25, "B", 2.0)] });
    assert.deepEqual(result.signals.map(s => s.type).sort(), ["close_to_probation", "failed_course"]);
});

test("grade needed to leave probation matches the doc example (2.98)", () => {
    assert.deepEqual(gradeNeededToLeaveProbation({ gpa: 3.85, completedHours: 120, registeredHours: 25 }), { status: "possible", neededGpa: 2.98 });
    assert.equal(gradeNeededToLeaveProbation({ gpa: 4.6, completedHours: 120, registeredHours: 10 }).status, "not_this_term");
    assert.equal(gradeNeededToLeaveProbation({ gpa: 3.8, completedHours: 60, registeredHours: 0 }).status, "unknown");
    // Exactly 0.70 needed means strictly better than the best grade: not possible.
    assert.equal(gradeNeededToLeaveProbation({ gpa: 3.85, completedHours: 120, registeredHours: 6 }).status, "not_this_term");
});

test("path tracker: probation, failed courses, undeclared and transfer", () => {
    const path = buildPath({
        student: { gpa: 3.85, completedCreditHours: 120, major: "undeclared", advisingReasons: ["probation", "more_than_two_failed_courses_in_a_season", "undeclared_major", "transfer"] },
        records: [
            rec(W24, "X", 5.0), rec(W25, "X", 2.0, { attempt: 2 }),
            rec(W24, "Y", 5.0),
            rec(CUR, "Y", null, { status: "current", attempt: 2, hours: 25 })
        ],
        clearances: [{ reason: "transfer" }]
    });
    const byReason = Object.fromEntries(path.items.map(item => [item.reason, item]));
    assert.equal(byReason.probation.target.neededGpa, 2.98);
    assert.equal(byReason.more_than_two_failed_courses_in_a_season.cleared, false);
    assert.deepEqual(byReason.more_than_two_failed_courses_in_a_season.courses.map(c => [c.code, c.passed, c.retaking]).sort(), [["X", true, false], ["Y", false, true]]);
    assert.equal(byReason.undeclared_major.cleared, false);
    assert.equal(byReason.transfer.cleared, true);
    assert.equal(path.clearedCount, 1);
    assert.equal(path.allCleared, false);
});

test("Gemini gets no personal data, and the template is used without a key or on failure", async () => {
    const facts = { signals: [{ type: "failed_course", detail: "Failed in Winter 2025/2026: CSEN401." }], termLabel: "Winter 2025/2026", latestGpa: 2.9, previousAverage: 2.4, droppedCourses: ["CSEN401"] };
    const prompt = buildPrompt(facts);
    assert.ok(prompt.includes("CSEN401"));
    assert.ok(!/@|\d{2}-\d{5}/.test(prompt));

    assert.equal((await writeWarningBody(facts, { env: {} })).writtenBy, "template");

    const originalError = console.error; console.error = () => {};
    try {
        let calls = 0;
        const failing = await writeWarningBody(facts, { env: { GEMINI_API_KEY: "k" }, sleep: async () => {}, fetchImpl: async () => { calls += 1; return { ok: false, status: 403 }; } });
        assert.equal(failing.writtenBy, "template");
        assert.equal(calls, 1, "a wrong key is not retried");

        // Busy twice, then the fallback model answers.
        const models = [];
        const busy = await writeWarningBody(facts, {
            env: { GEMINI_API_KEY: "k", GEMINI_MODEL: "main", GEMINI_FALLBACK_MODEL: "spare" }, sleep: async () => {},
            fetchImpl: async url => {
                models.push(url.includes("spare") ? "spare" : "main");
                return models.at(-1) === "spare"
                    ? { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "We noticed a change in your results and would like to help you." }] } }] }) }
                    : { ok: false, status: 503 };
            }
        });
        assert.equal(busy.writtenBy, "gemini");
        assert.deepEqual(models, ["main", "main", "main", "spare"]);
    } finally { console.error = originalError; }

    let sent;
    const ok = await writeWarningBody(facts, {
        env: { GEMINI_API_KEY: "k", GEMINI_MODEL: "gemini-test" },
        fetchImpl: async (url, init) => { sent = { url, init }; return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "We noticed your CSEN401 grade fell this term, and we would like to help you get back on track." }] } }] }) }; }
    });
    assert.equal(ok.writtenBy, "gemini");
    assert.ok(sent.url.includes("gemini-test:generateContent"));
    assert.equal(sent.init.headers["x-goog-api-key"], "k");
});
