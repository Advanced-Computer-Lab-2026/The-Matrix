// Unit tests for Requirements 103-109: the graduation-plan rules.
// No database is needed: the policy works on plain data.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const policy = require("../services/graduationPlanPolicy");

const { buildPlanningContext, validatePlan, parsePlannedTerms, exitExamEligibility, earliestPlacement } = policy;

const oid = n => String(n).padStart(24, "0");
const course = (n, code, extra = {}) => ({
    _id: oid(n), code, name: code, creditHours: 4, courseType: "core", majors: ["CSEN"],
    recommendedSemester: 5, offeringSeasons: ["Winter", "Spring", "Summer"], prerequisites: [], ...extra
});

const terms = [
    { _id: oid(901), academicYear: "2025/2026", season: "Winter", isActive: false },
    { _id: oid(902), academicYear: "2026/2027", season: "Winter", isActive: true },
    { _id: oid(903), academicYear: "2026/2027", season: "Spring", isActive: false },
    { _id: oid(904), academicYear: "2026/2027", season: "Summer", isActive: false },
    { _id: oid(905), academicYear: "2027/2028", season: "Winter", isActive: false }
];
const [pastWinter, winter, spring, summer, nextWinter] = terms;
const student = { _id: oid(500), studentId: "64-10001", major: "CSEN", currentSemester: 7, gpa: 2.5 };

// Four electives are completed so no elective slot is left unless a test wants one.
const electives = [1, 2, 3, 4].map(n => course(50 + n, `ELEC${n}`, { courseType: "elective" }));
const done = (c, status = "completed") => ({
    course: c, term: pastWinter, status, grade: status === "completed" ? "B" : null,
    attemptNumber: 1, assessmentPeriod: "Regular"
});
const electiveRecords = electives.map(c => done(c));

// Publishes every course in every upcoming term unless told otherwise.
function context({ courses, records = [], offerings, approvals = [], studentOverride = {} }) {
    const all = [...courses, ...electives];
    const published = offerings || [winter, spring, summer].flatMap(t => courses.map(c => ({ term: t._id, course: c._id })));
    return buildPlanningContext({
        student: { ...student, ...studentOverride },
        records: [...electiveRecords, ...records], courses: all, terms, offerings: published, approvals
    });
}
const plan = (...entries) => entries.map(([term, ...ids]) => ({ season: term.season, academicYear: term.academicYear, courses: ids.map(oid) }));
const codes = issues => issues.map(issue => issue.code);

test("the plan window is the active term and the two terms after it", () => {
    const { upcoming } = policy.upcomingTerms(terms);
    assert.deepEqual(upcoming.map(t => `${t.season} ${t.academicYear}`),
        ["Winter 2026/2027", "Spring 2026/2027", "Summer 2026/2027"]);
});

test("a correct plan has no issues", () => {
    const a = course(1, "CSEN501"), b = course(2, "CSEN601", { prerequisites: [a._id] });
    const ctx = context({ courses: [a, b] });
    assert.deepEqual(validatePlan(ctx, plan([winter, 1], [spring, 2]), { requireComplete: true }), []);
});

test("a course must be one of the student's remaining courses", () => {
    const a = course(1, "CSEN501"), other = course(9, "CSEN999");
    const ctx = context({ courses: [a, other], records: [done(other)] }); // CSEN999 is already passed
    assert.ok(codes(validatePlan(ctx, plan([winter, 9]))).includes("COURSE_NOT_REMAINING"));
});

test("season, published offering and duplicate course are checked", () => {
    const a = course(1, "CSEN501", { offeringSeasons: ["Winter"] });
    const ctx = context({ courses: [a], offerings: [] });
    assert.ok(codes(validatePlan(ctx, plan([spring, 1]))).includes("NOT_OFFERED_IN_SEASON"));
    assert.ok(codes(validatePlan(ctx, plan([winter, 1]))).includes("UNPUBLISHED_OFFERING"));
    const published = context({ courses: [a] });
    assert.ok(codes(validatePlan(published, plan([winter, 1], [spring, 1]))).includes("DUPLICATE_COURSE"));
});

test("a term outside the next Winter, Spring and Summer is rejected", () => {
    const a = course(1, "CSEN501");
    const ctx = context({ courses: [a] });
    assert.ok(codes(validatePlan(ctx, plan([nextWinter, 1]))).includes("TERM_NOT_UPCOMING"));
    assert.ok(codes(validatePlan(ctx, plan([pastWinter, 1]))).includes("TERM_NOT_UPCOMING"));
});

test("prerequisites must come in an earlier term, never the same term or later", () => {
    const a = course(1, "CSEN501"), b = course(2, "CSEN601", { prerequisites: [a._id] });
    const ctx = context({ courses: [a, b] });
    assert.ok(codes(validatePlan(ctx, plan([winter, 1, 2]))).includes("UNMET_PREREQUISITE"));
    assert.ok(codes(validatePlan(ctx, plan([spring, 1], [winter, 2]))).includes("UNMET_PREREQUISITE"));
    assert.deepEqual(validatePlan(ctx, plan([winter, 1], [spring, 2])), []);
});

test("a completed prerequisite is enough, and so is one being taken now for a later term", () => {
    const a = course(1, "CSEN501"), b = course(2, "CSEN601", { prerequisites: [a._id] });
    const completed = context({ courses: [a, b], records: [done(a)] });
    assert.deepEqual(validatePlan(completed, plan([winter, 2])), []);
    const taking = context({ courses: [a, b], records: [{ ...done(a, "current"), term: winter }] });
    assert.ok(codes(validatePlan(taking, plan([winter, 2]))).includes("UNMET_PREREQUISITE"));
    assert.deepEqual(validatePlan(taking, plan([spring, 2])), []);
});

test("each term stays within the credit-hour limit; approved extra hours raise it", () => {
    const many = [1, 2, 3, 4, 5, 6, 7].map(n => course(n, `CSEN50${n}`)); // 28 hours
    const ctx = context({ courses: many, studentOverride: { currentSemester: 8 } }); // limit 24
    assert.ok(codes(validatePlan(ctx, plan([winter, 1, 2, 3, 4, 5, 6, 7]))).includes("CREDIT_LIMIT"));

    const approval = { term: winter._id, requestStatus: "Approved", settlementStatus: "Paid", eligibilityChecks: { maximumAllowedHours: 28 } };
    const raised = context({ courses: many, studentOverride: { currentSemester: 8 }, approvals: [approval] });
    assert.ok(!codes(validatePlan(raised, plan([winter, 1, 2, 3, 4, 5, 6, 7]))).includes("CREDIT_LIMIT"));
    // An approval that was never settled does not raise the limit.
    const unsettled = context({ courses: many, studentOverride: { currentSemester: 8 }, approvals: [{ ...approval, settlementStatus: "Awaiting Payment Choice" }] });
    assert.ok(codes(validatePlan(unsettled, plan([winter, 1, 2, 3, 4, 5, 6, 7]))).includes("CREDIT_LIMIT"));
});

test("submitting requires every remaining course to be assigned", () => {
    const a = course(1, "CSEN501"), b = course(2, "CSEN601");
    const ctx = context({ courses: [a, b] });
    const issues = validatePlan(ctx, plan([winter, 1]), { requireComplete: true });
    assert.deepEqual(codes(issues), ["MISSING_COURSES"]);
    assert.match(issues[0].message, /CSEN601/);
    // A draft may be unfinished.
    assert.deepEqual(validatePlan(ctx, plan([winter, 1])), []);
});

test("remaining elective slots must be filled with elective courses", () => {
    const a = course(1, "CSEN501");
    const ctx = buildPlanningContext({
        student, records: [], courses: [a, ...electives], terms,
        offerings: [winter, spring, summer].flatMap(t => [a, ...electives].map(c => ({ term: t._id, course: c._id })))
    });
    assert.equal(ctx.electiveSlots, 4);
    assert.ok(codes(validatePlan(ctx, plan([winter, 1]), { requireComplete: true })).includes("MISSING_ELECTIVES"));
    const full = validatePlan(ctx, plan([winter, 1, 51], [spring, 52, 53], [summer, 54]), { requireComplete: true });
    assert.deepEqual(full, []);
});

test("an approved exit exam replaces the single failed course; pending or rejected does not", () => {
    const a = course(1, "CSEN501"), failed = course(2, "CSEN601");
    const ctx = context({ courses: [a, failed], records: [done(failed, "failed")] });
    const exam = status => ({ status, course: failed._id, student: student._id });

    assert.deepEqual(validatePlan(ctx, plan([winter, 1]), { requireComplete: true, exitExam: exam("Approved") }), []);
    for (const status of ["Pending", "Rejected"]) {
        const issues = validatePlan(ctx, plan([winter, 1]), { requireComplete: true, exitExam: exam(status) });
        assert.deepEqual(codes(issues), ["MISSING_COURSES"]);
    }
    // Without any exit exam the failed course must be placed.
    assert.deepEqual(codes(validatePlan(ctx, plan([winter, 1]), { requireComplete: true })), ["MISSING_COURSES"]);
});

test("an exit exam cannot replace a course when two courses are failed", () => {
    const a = course(1, "CSEN501"), b = course(2, "CSEN601");
    const ctx = context({ courses: [a, b], records: [done(a, "failed"), done(b, "failed")] });
    const issues = validatePlan(ctx, plan([winter, 1]), { requireComplete: true, exitExam: { status: "Approved", course: b._id } });
    assert.ok(codes(issues).includes("EXIT_EXAM_MISMATCH"));
});

test("exit-exam eligibility: exactly one failed course that cannot be repeated", () => {
    const failed = course(2, "CSEN601", { offeringSeasons: ["Winter"] });
    // Not published in any upcoming term -> cannot be repeated -> eligible.
    const stuck = context({ courses: [failed], records: [done(failed, "failed")], offerings: [] });
    const result = exitExamEligibility(stuck);
    assert.equal(result.eligible, true);
    assert.equal(result.course.code, "CSEN601");

    // Offered and published in Winter -> can still be placed -> not eligible.
    const placeable = context({ courses: [failed], records: [done(failed, "failed")] });
    const blocked = exitExamEligibility(placeable);
    assert.equal(blocked.eligible, false);
    assert.match(blocked.reason, /can still be taken in Winter 2026\/2027/);

    // No failed course, or two of them -> not eligible.
    assert.equal(exitExamEligibility(context({ courses: [failed] })).eligible, false);
    const second = course(3, "CSEN602");
    const two = context({ courses: [failed, second], records: [done(failed, "failed"), done(second, "failed")], offerings: [] });
    assert.equal(exitExamEligibility(two).eligible, false);
});

test("placement follows prerequisite order across upcoming terms", () => {
    const prerequisite = course(1, "CSEN501", { offeringSeasons: ["Summer"] });
    const failed = course(2, "CSEN601", { offeringSeasons: ["Winter"], prerequisites: [prerequisite._id] });
    // The prerequisite is only offered in Summer, the failed course only in Winter: never placeable.
    const ctx = context({ courses: [prerequisite, failed], records: [done(failed, "failed")] });
    assert.equal(earliestPlacement(ctx, failed), null);
});

test("request bodies are checked and empty terms are dropped", () => {
    assert.throws(() => parsePlannedTerms("nope"), { status: 400 });
    assert.throws(() => parsePlannedTerms([{ season: "Autumn", academicYear: "2026/2027", courses: [] }]), { status: 400 });
    assert.throws(() => parsePlannedTerms([{ season: "Winter", academicYear: "2026/2027", courses: ["not-an-id"] }]), { status: 400 });
    const parsed = parsePlannedTerms([
        { season: "Winter", academicYear: "2026/2027", courses: [oid(1)] },
        { season: "Spring", academicYear: "2026/2027", courses: [] }
    ]);
    assert.equal(parsed.length, 1);
});
