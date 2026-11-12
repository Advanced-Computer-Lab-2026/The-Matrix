const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { removalCases } = require("../services/mandatoryRemovalPolicy");
const { assertCanAdvise } = require("../services/advisingAccess");
const { academicPolicy, prepareDraft, courseIssues } = require("../services/advisingDraft");
const advisor = { _id: "advisor", role: "advisor", isInAdvisingSystem: true };
const student = { _id: "student", studentType: "advising", assignedAdvisor: "advisor", currentSemester: 3,
    major: "CSEN", gpa: 2, completedCreditHours: 157 };
const record = extra => ({ course: "m", term: "old-term", status: "failed", assessmentPeriod: "Regular", attemptNumber: 1, ...extra });
const course = (id, extra = {}) => ({ _id: id, code: id, majors: ["CSEN"], creditHours: 4, recommendedSemester: 3, offeringSeasons: ["Winter"], prerequisites: [], ...extra });
const offering = c => ({ _id: `o-${c._id}`, course: c, term: "term", isPublished: true, eligibleMajors: ["CSEN"], eligibleSemesters: [3], slots: [] });
function context() {
    const catalogue = [course("m"), course("n")];
    return { student, term: { _id: "term", season: "Winter" }, catalogue, offerings: catalogue.map(offering),
        policy: academicPolicy(student, [record()], [], []), occupancy: new Map(),
        schedule: { courses: [{ course: "m", offering: "o-m", selectedSlots: [] }] } };
}
const item = id => ({ offering: `o-${id}`, selectedSlots: [] });

test("only the assigned enrolled advisor or coordinator may manage an advising draft", () => {
    assert.doesNotThrow(() => assertCanAdvise(advisor, student));
    assert.doesNotThrow(() => assertCanAdvise({ role: "coordinator" }, student));
    for (const user of [{ ...advisor, _id: "foreign" }, { ...advisor, isInAdvisingSystem: false },
        { role: "administrator" }, { role: "advising_student" }, null]) {
        assert.throws(() => assertCanAdvise(user, student), e => e.status === 403);
    }
});
test("first makeup is available for failed or unattended courses; completed courses cannot be removed", () => {
    assert.deepEqual(removalCases(student, "m", [record()]), ["first_makeup"]);
    assert.deepEqual(removalCases(student, "m", [record({ status: "unattended" })]), ["first_makeup"]);
    assert.deepEqual(removalCases(student, "m", [record(), record({ status: "completed" })]), []);
});
test("second makeup counts First Makeup failures rather than unrelated regular failures", () => {
    const records = [record(), record({ assessmentPeriod: "First Makeup" })];
    assert.deepEqual(removalCases(student, "m", records), ["second_makeup"]);
    assert.deepEqual(removalCases(student, "m", [...records, record({ course: "other" })]), ["second_makeup"]);
    assert.deepEqual(removalCases(student, "m", [...records, record({ course: "other" }), record({ course: "third" })]), ["second_makeup"]);
    assert.deepEqual(removalCases(student, "m", [...records, ...["other", "third"].map(course => record({ course, assessmentPeriod: "First Makeup" }))]), []);
    assert.deepEqual(removalCases(student, "m", [...records, record({ assessmentPeriod: "Second Makeup" })]), []);
});
test("deferral requires strictly more than 157 completed hours; no pair-based case is invented", () => {
    const records = [record({ assessmentPeriod: "Second Makeup" })];
    assert.deepEqual(removalCases(student, "m", records), []);
    assert.deepEqual(removalCases({ ...student, completedCreditHours: 158 }, "m", records), ["deferral_hours"]);
});
test("an old makeup does not consume the makeup for a new retake attempt", () => {
    assert.deepEqual(removalCases(student, "m", [record({ assessmentPeriod: "Second Makeup" }), record({ attemptNumber: 2 })]), ["first_makeup"]);
});
test("academic term chronology takes precedence over imported timestamps and attempt numbering", () => {
    const old = { _id: "old", academicYear: "2024/2025", season: "Winter" };
    const recent = { _id: "recent", academicYear: "2025/2026", season: "Spring" };
    assert.deepEqual(removalCases(student, "m", [record({ term: old, attemptNumber: 3, assessmentPeriod: "Second Makeup", createdAt: "2027-01-01" }),
        record({ term: recent, attemptNumber: 1, createdAt: "2026-01-01" })]), ["first_makeup"]);
});
test("replacement and empty arrays cannot drop selected mandatory courses", () => {
    for (const courses of [[], [item("n")]]) assert.throws(() => prepareDraft(context(), courses), /mandatory course can only be removed/);
    assert.equal(prepareDraft(context(), [item("m"), item("n")]).selectedCreditHours, 8);
    assert.equal(prepareDraft(context(), [item("m")]).selectedCreditHours, 4);
});
test("non-mandatory removal permits an empty draft when no mandatory courses are selected", () => {
    const c = context(); c.policy.mandatory.clear(); c.schedule.courses = [{ course: "n" }];
    assert.equal(prepareDraft(c, []).selectedCreditHours, 0);
});
test("other courses cannot be added before all mandatory courses are selected", () => {
    const c = context(); c.schedule = null;
    assert.throws(() => prepareDraft(c, [item("n")]), /Select all mandatory/);
});
test("shared eligibility excludes completed, prerequisite, progression, season and unpublished offerings", () => {
    const c = context();
    for (const [change, pattern] of [[{ recommendedSemester: 5 }, /progression/], [{ prerequisites: ["unmet"] }, /prerequisites/],
        [{ offeringSeasons: ["Spring"] }, /season/], [{ majors: ["DMET"] }, /major/]]) {
        const selected = course("n", change); c.offerings[1] = offering(selected);
        assert.throws(() => prepareDraft(c, [item("m"), item("n")]), pattern);
    }
    const completed = context(); completed.policy.completed.add("n");
    assert.throws(() => prepareDraft(completed, [item("m"), item("n")]), /completed/);
    assert.ok(courseIssues(course("n"), { ...offering(course("n")), isPublished: false }, student, c.term, c.policy).some(i => i.includes("published")));
});

function controllerHarness() {
    const queries = {};
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../controllers/mandatoryRemovalController.js"), "utf8"), {
        module, exports: module.exports, Date, RegExp,
        require(name) {
            if (name === "mongoose") return { isValidObjectId: value => /^[a-f0-9]{24}$/.test(value) };
            for (const model of ["Student", "Course", "User"]) if (name.endsWith(`/models/${model}`)) return {
                find(query) { queries[model] = query; return { select: async () => [{ _id: model }] }; }
            };
            return {};
        }
    });
    return { controller: module.exports, queries };
}
function response() { return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } }; }
test("search covers student ID, course code, advisor name/email and composes all filters", async () => {
    const { controller, queries } = controllerHarness();
    const filter = await controller.requestFilter({ search: "a.*", advisor: "a".repeat(24), status: "Pending", from: "2026-01-01", to: "2026-01-02" });
    assert.equal(queries.Student.studentId.source, "a\\.\\*");
    assert.equal(queries.Course.code.source, "a\\.\\*");
    assert.equal(queries.User.role, "advisor"); assert.equal(queries.User.$or.length, 2);
    assert.equal(filter.$or.length, 3); assert.equal(filter.advisor, "a".repeat(24)); assert.equal(filter.status, "Pending");
    assert.equal(filter.submittedAt.$gte.toISOString(), "2026-01-01T00:00:00.000Z");
    assert.equal(filter.submittedAt.$lt.toISOString(), "2026-01-03T00:00:00.000Z");
});
test("invalid search/filter inputs fail rather than becoming database operators", async () => {
    const { controller } = controllerHarness();
    for (const query of [{ search: {} }, { advisor: "bad" }, { status: "bad" }, { from: "2026-02-30" }, { from: "2026-02-02", to: "2026-02-01" }]) {
        await assert.rejects(() => controller.requestFilter(query), e => e.status === 400);
    }
});
test("request reads and decisions are coordinator-only, submission is advisor-only", async () => {
    const { controller } = controllerHarness();
    for (const role of ["advisor", "administrator", "advising_student", "normal_student"]) {
        for (const method of ["listMandatoryRemovalRequests", "getMandatoryRemovalRequest", "decideMandatoryRemovalRequest"]) {
            const res = response(); await controller[method]({ user: { role } }, res); assert.equal(res.statusCode, 403);
        }
    }
    for (const role of ["coordinator", "administrator", "advising_student"]) {
        const res = response(); await controller.createMandatoryRemovalRequest({ user: { role } }, res); assert.equal(res.statusCode, 403);
    }
});
test("coordinator decision requires a nonblank response note before starting a transaction", async () => {
    const { controller } = controllerHarness();
    for (const responseNote of [undefined, "", "   "]) {
        const res = response();
        await controller.decideMandatoryRemovalRequest({ user: { role: "coordinator" }, params: { requestId: "a".repeat(24) }, body: { status: "Approved", responseNote } }, res);
        assert.equal(res.statusCode, 400); assert.match(res.body.message, /response note/);
    }
});
