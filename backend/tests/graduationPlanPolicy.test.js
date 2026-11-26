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
const student = { _id: oid(500), studentId: "61-10001", major: "CSEN", currentSemester: 7, gpa: 2.5 };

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

test("a course covered by a linked exit-exam request cannot also be assigned to a planned term", () => {
    const a = course(1, "CSEN501"), failed = course(2, "CSEN601");
    const ctx = context({ courses: [a, failed], records: [done(failed, "failed")] });
    const exam = { status: "Approved", course: failed._id, student: student._id };
    const issues = validatePlan(ctx, plan([winter, 1], [spring, 2]), { requireComplete: true, exitExam: exam });
    assert.ok(codes(issues).includes("EXIT_EXAM_COURSE_PLANNED"));
});

test("Controllers End-to-End (Requirements 103–109 and 115): graduation plan lifecycle and exit-exam workflow", async () => {
    const { createFakeDb } = require("./helpers/fakeDb");
    const db = createFakeDb({
        course: "Course",
        advisor: "User",
        coordinator: "User",
        exitExamRequest: "ExitExamRequest"
    });
    const M = db.install();
    for (const mod of [
        "../services/graduationPlanPolicy",
        "../services/notify",
        "../controllers/graduationPlanController",
        "../controllers/graduationPlanReviewController",
        "../controllers/exitExamController"
    ]) {
        delete require.cache[require.resolve(mod)];
    }

    const planController = require("../controllers/graduationPlanController");
    const reviewController = require("../controllers/graduationPlanReviewController");
    const exitExamController = require("../controllers/exitExamController");

    function call(fn, { user, params = {}, query = {}, body = {}, student: reqStudent } = {}) {
        const res = {
            statusCode: 200,
            status(code) { this.statusCode = code; return this; },
            json(payload) { this.body = payload; return this; }
        };
        return fn({ user, params, query, body, student: reqStudent }, res).then(() => res);
    }

    // Seed users, terms, courses, offerings, student, and academic records
    const advisor1 = M.User.seed({ fullName: "Dr. Ahmed", email: "ahmed@guc.edu.eg", role: "advisor", isInAdvisingSystem: true, enrollmentStatus: "active" });
    const advisor2 = M.User.seed({ fullName: "Dr. Sara", email: "sara@guc.edu.eg", role: "advisor", isInAdvisingSystem: true, enrollmentStatus: "active" });
    const coord = M.User.seed({ fullName: "Prof. Mariam", email: "mariam@guc.edu.eg", role: "coordinator", enrollmentStatus: "active" });
    const studentUser = M.User.seed({ fullName: "Fares Student", email: "fares@student.guc.edu.eg", role: "advising_student", enrollmentStatus: "active" });
    const otherStudentUser = M.User.seed({ fullName: "Other Student", email: "other@student.guc.edu.eg", role: "advising_student", enrollmentStatus: "active" });
    const normalStudentUser = M.User.seed({ fullName: "Normal Student", email: "normal@student.guc.edu.eg", role: "normal_student", enrollmentStatus: "active" });

    const advisingStudent = M.Student.seed({
        user: studentUser._id,
        studentId: "61-10001",
        studentType: "advising",
        major: "CSEN",
        currentSemester: 7,
        gpa: 2.4,
        academicStanding: "Good Academic Standing",
        assignedAdvisor: advisor1._id
    });
    M.Student.seed({
        user: otherStudentUser._id,
        studentId: "61-10002",
        studentType: "advising",
        major: "CSEN",
        currentSemester: 7,
        gpa: 2.4,
        academicStanding: "Good Academic Standing",
        assignedAdvisor: advisor2._id
    });
    M.Student.seed({
        user: normalStudentUser._id,
        studentId: "61-99999",
        studentType: "normal",
        major: "CSEN",
        currentSemester: 7
    });

    const tPast = M.AcademicTerm.seed({ academicYear: "2025/2026", season: "Winter", isActive: false });
    const tWinter = M.AcademicTerm.seed({ academicYear: "2026/2027", season: "Winter", isActive: true });
    const tSpring = M.AcademicTerm.seed({ academicYear: "2026/2027", season: "Spring", isActive: false });
    const tSummer = M.AcademicTerm.seed({ academicYear: "2026/2027", season: "Summer", isActive: false });

    // Seed 4 completed electives so 0 elective slots remain
    for (let i = 1; i <= 4; i++) {
        const el = M.Course.seed({
            code: `ELEC50${i}`,
            name: `Elective ${i}`,
            creditHours: 4,
            courseType: "elective",
            majors: ["CSEN"],
            recommendedSemester: 6,
            offeringSeasons: ["Winter", "Spring", "Summer"],
            prerequisites: []
        });
        M.AcademicRecord.seed({
            student: advisingStudent._id,
            course: el._id,
            term: tPast._id,
            status: "completed",
            grade: "B",
            attemptNumber: 1,
            assessmentPeriod: "Regular"
        });
    }

    // Two remaining core courses + one failed core course that is NOT offered in upcoming terms
    const c1 = M.Course.seed({
        code: "CSEN701",
        name: "Embedded Systems",
        creditHours: 4,
        courseType: "core",
        majors: ["CSEN"],
        recommendedSemester: 7,
        offeringSeasons: ["Winter", "Spring"],
        prerequisites: []
    });
    const c2 = M.Course.seed({
        code: "CSEN702",
        name: "Microprocessors",
        creditHours: 4,
        courseType: "core",
        majors: ["CSEN"],
        recommendedSemester: 7,
        offeringSeasons: ["Spring", "Summer"],
        prerequisites: [c1._id]
    });
    const cFailed = M.Course.seed({
        code: "CSEN403",
        name: "Concepts of Programming Languages",
        creditHours: 4,
        courseType: "core",
        majors: ["CSEN"],
        recommendedSemester: 4,
        offeringSeasons: ["Winter"],
        prerequisites: []
    });
    M.AcademicRecord.seed({
        student: advisingStudent._id,
        course: cFailed._id,
        term: tPast._id,
        status: "failed",
        grade: "F",
        attemptNumber: 1,
        assessmentPeriod: "Regular"
    });

    // Publish c1 in Winter & Spring, c2 in Spring & Summer (cFailed has NO published offering -> eligible for exit exam)
    M.CourseOffering.seed({ term: tWinter._id, course: c1._id, isPublished: true });
    M.CourseOffering.seed({ term: tSpring._id, course: c1._id, isPublished: true });
    M.CourseOffering.seed({ term: tSpring._id, course: c2._id, isPublished: true });
    M.CourseOffering.seed({ term: tSummer._id, course: c2._id, isPublished: true });

    // --- Req 103 & 106: Create an unfinished graduation plan as a private draft ---
    // Unassigned advisor (advisor2) cannot create a plan for advisor1's student
    const forbiddenCreate = await call(planController.createGraduationPlan, {
        user: advisor2,
        body: {
            student: advisingStudent.studentId,
            plannedTerms: [{ season: "Winter", academicYear: "2026/2027", courses: [c1._id] }]
        }
    });
    assert.equal(forbiddenCreate.statusCode, 403);

    // Assigned advisor creates an unfinished private draft (only c1 assigned so far)
    const createRes = await call(planController.createGraduationPlan, {
        user: advisor1,
        body: {
            student: advisingStudent.studentId,
            plannedTerms: [{ season: "Winter", academicYear: "2026/2027", courses: [c1._id] }]
        }
    });
    assert.equal(createRes.statusCode, 201);
    const draftId = createRes.body.graduationPlan._id;
    assert.equal(createRes.body.graduationPlan.status, "Draft");

    // Req 106: Private draft is visible ONLY to advisor1, never to Coordinator, student, or advisor2
    const myDrafts1 = await call(planController.listMyDrafts, { user: advisor1 });
    assert.equal(myDrafts1.statusCode, 200);
    assert.equal(myDrafts1.body.drafts.length, 1);

    const myDrafts2 = await call(planController.listMyDrafts, { user: advisor2 });
    assert.equal(myDrafts2.body.drafts.length, 0);

    for (const viewer of [coord, advisor2, studentUser]) {
        const viewRes = await call(reviewController.getGraduationPlan, {
            user: viewer,
            params: { id: draftId }
        });
        assert.equal(viewRes.statusCode, 404, `Draft must remain hidden from ${viewer.role}`);
    }
    const coordList = await call(reviewController.listGraduationPlans, { user: coord });
    assert.equal(coordList.body.plans.length, 0);

    // --- Req 104: Update a graduation plan while it is still a draft ---
    // Prerequisite violation on update is caught (c2 in Winter together with c1)
    const badUpdate = await call(planController.updateGraduationPlan, {
        user: advisor1,
        params: { id: draftId },
        body: {
            plannedTerms: [{ season: "Winter", academicYear: "2026/2027", courses: [c1._id, c2._id] }]
        }
    });
    assert.equal(badUpdate.statusCode, 409);

    // Valid update placing c1 in Winter and c2 in Spring
    const goodUpdate = await call(planController.updateGraduationPlan, {
        user: advisor1,
        params: { id: draftId },
        body: {
            plannedTerms: [
                { season: "Winter", academicYear: "2026/2027", courses: [c1._id] },
                { season: "Spring", academicYear: "2026/2027", courses: [c2._id] }
            ]
        }
    });
    assert.equal(goodUpdate.statusCode, 200);
    assert.equal(goodUpdate.body.graduationPlan.plannedTerms.length, 2);

    // --- Req 107: Cannot submit while cFailed is still unassigned and has no approved exit exam ---
    const prematureSubmit = await call(planController.submitGraduationPlan, {
        user: advisor1,
        params: { id: draftId }
    });
    assert.equal(prematureSubmit.statusCode, 409);
    assert.match(prematureSubmit.body.errors[0], /CSEN403/);

    // --- Req 108: Advisor requests an exit exam for the student's single remaining unplaceable failed course ---
    // Unassigned advisor cannot request
    assert.equal(
        (await call(exitExamController.createExitExamRequest, {
            user: advisor2,
            student: advisingStudent,
            body: { course: cFailed._id, reason: "CSEN403 has no published offering in the upcoming terms" }
        })).statusCode,
        403
    );
    // Wrong course rejected
    assert.equal(
        (await call(exitExamController.createExitExamRequest, {
            user: advisor1,
            student: advisingStudent,
            body: { course: c1._id, reason: "Wrong course" }
        })).statusCode,
        409
    );
    // Valid exit-exam request for cFailed
    const examRes = await call(exitExamController.createExitExamRequest, {
        user: advisor1,
        student: advisingStudent,
        body: { course: cFailed._id, reason: "CSEN403 is not offered in Winter, Spring, or Summer 2026/2027" }
    });
    assert.equal(examRes.statusCode, 201);
    const examId = examRes.body.exitExamRequest._id;
    assert.equal(examRes.body.exitExamRequest.status, "Pending");

    // Link pending exit exam to the draft plan; submission must still be blocked while Pending
    await call(planController.updateGraduationPlan, {
        user: advisor1,
        params: { id: draftId },
        body: { exitExamRequest: examId }
    });
    const pendingSubmit = await call(planController.submitGraduationPlan, {
        user: advisor1,
        params: { id: draftId }
    });
    assert.equal(pendingSubmit.statusCode, 409);
    assert.match(pendingSubmit.body.errors[0], /pending/i);

    // --- Req 109: Coordinator approves or rejects an exit-exam request with a response note ---
    // Blank response note rejected with 400
    assert.equal(
        (await call(exitExamController.decideExitExamRequest, {
            user: coord,
            params: { id: examId },
            body: { decision: "Approved", responseNote: "   " }
        })).statusCode,
        400
    );

    // First test Coordinator REJECTION: requires Advisor to place the course in a valid term before submitting
    const rejectExamRes = await call(exitExamController.decideExitExamRequest, {
        user: coord,
        params: { id: examId },
        body: { decision: "Rejected", responseNote: "A Winter section will be opened; place CSEN403 in Winter." }
    });
    assert.equal(rejectExamRes.statusCode, 200);
    assert.equal(rejectExamRes.body.exitExamRequest.status, "Rejected");

    // Submission with rejected exit exam is blocked
    const rejectedSubmit = await call(planController.submitGraduationPlan, {
        user: advisor1,
        params: { id: draftId }
    });
    assert.equal(rejectedSubmit.statusCode, 409);
    assert.match(rejectedSubmit.body.errors[0], /rejected/i);

    // --- Req 115: Advising student views status and Coordinator response for their exit-exam request ---
    assert.equal(
        (await call(exitExamController.getMyExitExamRequests, { user: normalStudentUser })).statusCode,
        403
    );
    const studentExamsAfterReject = await call(exitExamController.getMyExitExamRequests, { user: studentUser });
    assert.equal(studentExamsAfterReject.statusCode, 200);
    assert.equal(studentExamsAfterReject.body.requests.length, 1);
    assert.equal(studentExamsAfterReject.body.requests[0].status, "Rejected");
    assert.equal(
        studentExamsAfterReject.body.requests[0].responseNote,
        "A Winter section will be opened; place CSEN403 in Winter."
    );
    // Another advising student does not see advisingStudent's exit-exam request
    const otherStudentExams = await call(exitExamController.getMyExitExamRequests, { user: otherStudentUser });
    assert.equal(otherStudentExams.body.requests.length, 0);

    // Now test the Approved exit-exam path (resetting the exit-exam request to Pending and approving it)
    M.ExitExamRequest.rows[0].status = "Pending";
    const approveExamRes = await call(exitExamController.decideExitExamRequest, {
        user: coord,
        params: { id: examId },
        body: { decision: "Approved", responseNote: "Confirmed CSEN403 cannot be repeated before graduation." }
    });
    assert.equal(approveExamRes.statusCode, 200);
    assert.equal(approveExamRes.body.exitExamRequest.status, "Approved");

    // Req 115: Advising student sees the Approved status and Coordinator response note
    const studentExamsAfterApprove = await call(exitExamController.getMyExitExamRequests, { user: studentUser });
    assert.equal(studentExamsAfterApprove.body.requests[0].status, "Approved");
    assert.equal(
        studentExamsAfterApprove.body.requests[0].responseNote,
        "Confirmed CSEN403 cannot be repeated before graduation."
    );

    // --- Req 105: Advisor can delete a draft graduation plan, then recreate it ---
    const deleteDraftRes = await call(planController.deleteGraduationPlan, {
        user: advisor1,
        params: { id: draftId }
    });
    assert.equal(deleteDraftRes.statusCode, 200);
    assert.equal(M.GraduationPlan.rows.length, 0);

    // Recreate the draft with c1 in Winter, c2 in Spring, and the approved exit exam replacing cFailed
    const recreated = await call(planController.createGraduationPlan, {
        user: advisor1,
        body: {
            student: advisingStudent.studentId,
            exitExamRequest: examId,
            plannedTerms: [
                { season: "Winter", academicYear: "2026/2027", courses: [c1._id] },
                { season: "Spring", academicYear: "2026/2027", courses: [c2._id] }
            ]
        }
    });
    assert.equal(recreated.statusCode, 201);
    const finalPlanId = recreated.body.graduationPlan._id;

    // --- Req 107: Advisor submits the finalized graduation plan; it becomes read-only ---
    const submitRes = await call(planController.submitGraduationPlan, {
        user: advisor1,
        params: { id: finalPlanId }
    });
    assert.equal(submitRes.statusCode, 200);
    assert.equal(submitRes.body.graduationPlan.status, "Submitted");
    assert.ok(submitRes.body.graduationPlan.submittedAt);

    // Req 104, 105, 107: Submitted plan cannot be updated, deleted, or submitted again
    assert.equal(
        (await call(planController.updateGraduationPlan, {
            user: advisor1,
            params: { id: finalPlanId },
            body: { plannedTerms: [{ season: "Winter", academicYear: "2026/2027", courses: [c1._id] }] }
        })).statusCode,
        409
    );
    assert.equal(
        (await call(planController.deleteGraduationPlan, {
            user: advisor1,
            params: { id: finalPlanId }
        })).statusCode,
        409
    );
    assert.equal(
        (await call(planController.submitGraduationPlan, {
            user: advisor1,
            params: { id: finalPlanId }
        })).statusCode,
        409
    );
});
