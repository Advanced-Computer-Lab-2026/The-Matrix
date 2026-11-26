const test = require("node:test");
const assert = require("node:assert/strict");
const { advisingSummary, bachelorProjectEligibility } = require("../services/advisingSummary");
const { creditAllowance, academicPolicy, validateCreditHours } = require("../services/advisingDraft");
const { prepareExtraHours } = require("../services/extraHoursPolicy");
const { derive } = require("../services/studentWorkflow");

const term = { _id: "term", academicYear: "2026/2027", season: "Winter" };
function fixture() {
    const student = { major: "CSEN", currentSemester: 8, gpa: 2, academicStanding: "Good Academic Standing" };
    const catalogue = ["AS102", "SM101", "CPS402", "RPW401", "CSEN101", "CSEN201", "CSEN301"].map((code, i) => ({
        _id: code, code, name: code, majors: ["CSEN", "DMET"], recommendedSemester: Math.min(i + 1, 6), creditHours: 4
    }));
    const records = catalogue.map(course => ({ course: course._id, term, status: "completed", attemptNumber: 1, assessmentPeriod: "Regular" }));
    return { student, catalogue, records };
}
const eligibility = f => bachelorProjectEligibility(f.student, f.catalogue, f.records, term);

test("59: all standard bands and GPA 3.70 probation threshold use the shared allowance with ceiling rounding", () => {
    for (const [semester, standard, reduced] of [[3, 34, 26], [4, 34, 26], [5, 30, 23], [6, 30, 23], [7, 28, 21], [8, 24, 18], [10, 24, 18]]) {
        const f = fixture(); f.student.currentSemester = semester;
        for (const [gpa, allowed, probation] of [[3.69, standard, false], [3.70, reduced, true], [4.2, reduced, true]]) {
            f.student.gpa = gpa;
            const result = advisingSummary(f.student, f.catalogue, f.records, term);
            assert.deepEqual(result.allowance, { ...creditAllowance(f.student), increaseAllowed: !probation });
            assert.equal(result.allowance.allowed, allowed); assert.equal(result.allowance.probation, probation);
        }
    }
});

test("59: an approved paid request cannot increase a probation student's draft allowance", () => {
    const f = fixture(); f.student.gpa = 3.70;
    const approval = { requestStatus: "Approved", settlementStatus: "Paid", courses: [{ course: "extra", hours: 3 }],
        eligibilityChecks: { maximumAllowedHours: 34 } };
    const policy = academicPolicy(f.student, [], [], [approval]);
    assert.throws(() => validateCreditHours([{ course: { _id: "extra", creditHours: 19 } }], policy), /exceed/);
    assert.throws(() => prepareExtraHours({ student: f.student, graduatingWithinOneYear: true }), /Probation/);
});

test("59: a fully completed curriculum is eligible; one or two distinct failures receive the exception", () => {
    const f = fixture(); assert.equal(eligibility(f).eligible, true); assert.equal(eligibility(f).failedCourseException, false);
    for (const index of [4, 5]) {
        f.records[index].status = "failed";
        assert.equal(eligibility(f).eligible, true); assert.equal(eligibility(f).failedCourseException, true);
    }
    // Multiple failed attempts of a single course still count as one course.
    f.records.push({ ...f.records[4], assessmentPeriod: "First Makeup" });
    assert.equal(eligibility(f).eligible, true);
    f.records[6].status = "failed"; assert.equal(eligibility(f).eligible, false);
});

test("59: every workbook English course is mandatory even under the failed-course exception", () => {
    for (const index of [0, 1, 2, 3]) {
        const f = fixture(); f.records[index].status = "failed";
        const result = eligibility(f);
        assert.equal(result.eligible, false); assert.equal(result.incompleteEnglish[0].code, f.catalogue[index].code);
    }
    const f = fixture(); f.catalogue[3].recommendedSemester = 9; f.records[3].status = "unattended";
    f.catalogue.push({ _id: "CSEN401", code: "CSEN401", majors: ["CSEN"], recommendedSemester: 4 });
    f.records.push({ course: "CSEN401", term, status: "completed" });
    assert.equal(eligibility(f).eligible, false);
});

test("59: missing, unattended and current courses cannot use the failed-course exception", () => {
    for (const status of ["unattended", "current"]) {
        const f = fixture(); f.records[4].status = status;
        assert.equal(eligibility(f).eligible, false);
    }
    // A course with no result has not been completed: Not eligible (Req 59 has only Eligible / Not eligible).
    const f = fixture(); f.records.splice(4, 1); assert.equal(eligibility(f).eligible, false);
    assert.equal(eligibility(f).status, "Not eligible");
    assert.deepEqual(eligibility(f).remainingCourses.map(course => `${course.code}:${course.status}`), ["CSEN101:not taken"]);
    assert.deepEqual(eligibility(f).missingRecords, []);
});

test("59: passed makeup resolves earlier failures; future completions cannot satisfy the current term", () => {
    const f = fixture(); f.records[3].status = "failed";
    f.records.push({ ...f.records[3], status: "completed", assessmentPeriod: "First Makeup" });
    assert.equal(eligibility(f).eligible, true);
    f.records.at(-1).term = { ...term, season: "Spring" };
    assert.equal(eligibility(f).eligible, false);
});

test("59: latest exam result distinguishes unattended courses from failed courses", () => {
    const f = fixture(); f.records[4].status = "failed";
    f.records.push({ ...f.records[4], status: "unattended", assessmentPeriod: "Second Makeup" });
    assert.equal(eligibility(f).eligible, false);
});

test("59: major-specific semester overrides and other majors are respected", () => {
    const f = fixture();
    f.catalogue.push({ _id: "other", code: "DMET201", majors: ["DMET"], recommendedSemester: 2 });
    f.catalogue.push({ _id: "override", code: "CSEN701", majors: ["CSEN", "DMET"], recommendedSemester: 7,
        recommendedSemestersByMajor: { CSEN: 6, DMET: 7 } });
    f.records.push({ course: "override", term, status: "unattended" });
    assert.equal(eligibility(f).eligible, false);
    f.student.major = "DMET"; assert.equal(eligibility(f).remainingCourses[0].code, "DMET201");
    f.catalogue.pop(); f.student.major = "CSEN"; assert.equal(eligibility(f).eligible, true);
});

test("59: incomplete catalogue and undeclared major are reported without claiming eligibility", () => {
    const f = fixture(); f.catalogue = f.catalogue.filter(course => course.code !== "RPW401");
    assert.equal(eligibility(f).eligible, null); assert.deepEqual(eligibility(f).missingEnglishCodes, ["RPW401"]);
    f.student.major = "undeclared"; assert.equal(eligibility(f).eligible, null);
    assert.equal(bachelorProjectEligibility(f.student, [], [], term).eligible, null);
});

test("59: semesters below 3 show unavailable allowance without hiding eligibility details", () => {
    const f = fixture(); f.student.currentSemester = 2;
    const result = advisingSummary(f.student, f.catalogue, f.records, term);
    assert.equal(result.allowance.allowed, null); assert.match(result.allowance.issue, /semester 3 onward/);
    assert.equal(typeof result.bachelorProjectEligibility.eligible, "boolean");
});

test("59: status follows workflow actions and settled history never hides processing", () => {
    const f = fixture(); f.student.studentType = "advising"; f.student.workflowStatus = "Processed";
    assert.equal(derive(f.student, term, null).workflowStatus, "Not Started");
    const schedule = { _id: "schedule", status: "Draft", version: 1 };
    assert.equal(derive(f.student, term, schedule).workflowStatus, "Draft");
    assert.equal(derive(f.student, term, schedule, [], [], { extraHours: [{ requestStatus: "Pending" }] }).workflowStatus, "Pending Approval");
    for (const settlementStatus of ["Awaiting Payment Choice", "Deferred to Next Installment"]) {
        const requests = { extraHours: [{ requestStatus: "Approved", settlementStatus }] };
        assert.equal(derive(f.student, term, schedule, [], [], requests).workflowStatus, settlementStatus);
        assert.equal(derive(f.student, term, { ...schedule, status: "Processed" }, [], [], requests).workflowStatus, "Processed");
    }
});

test("59: the reported semester 3 student at GPA 2.35 receives 34 hours", () => {
    const f = fixture(); Object.assign(f.student, { currentSemester: 3, gpa: 2.35 });
    assert.deepEqual(advisingSummary(f.student, f.catalogue, f.records, term).allowance,
        { standard: 34, allowed: 34, probation: false, increaseAllowed: true });
});

test("59: probation is determined by GPA rather than a stale standing label", () => {
    const f = fixture(); Object.assign(f.student, { currentSemester: 3, gpa: 3.69, academicStanding: "Probation" });
    assert.equal(creditAllowance(f.student).allowed, 34);
    assert.equal(creditAllowance(f.student).probation, false);
    f.student.gpa = 3.7; f.student.academicStanding = "Good Academic Standing";
    assert.equal(creditAllowance(f.student).allowed, 26);
    assert.equal(creditAllowance(f.student).probation, true);
});

test("59: no results means not eligible; deleted terms and missing curriculum stay undetermined", () => {
    const f = fixture(); f.records = [];
    let result = eligibility(f);
    assert.equal(result.status, "Not eligible"); assert.equal(result.eligible, false);
    assert.equal(result.determined, true); assert.equal(result.missingRecords.length, 0);
    assert.ok(result.remainingCourses.every(course => course.status === "not taken"));
    assert.ok(result.issues.some(message => message.includes("RPW401")));
    f.records = fixture().records; f.records[3].term = null;
    result = eligibility(f);
    assert.equal(result.eligible, null); assert.ok(result.missingInformation.some(message => message.includes("Academic-term")));
    f.records = fixture().records; f.catalogue = f.catalogue.filter(course => course.code !== "CSEN201" && course.code !== "CSEN301");
    assert.equal(eligibility(f).eligible, null); assert.deepEqual(eligibility(f).missingSemesters, [6]);
});
