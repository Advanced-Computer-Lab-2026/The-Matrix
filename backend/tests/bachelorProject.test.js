const test = require("node:test");
const assert = require("node:assert/strict");
const { companionCategory, companionIssues, companionSettlements, bachelorProjectIssues } = require("../services/bachelorProjectPolicy");
const { prepareExtraHours } = require("../services/extraHoursPolicy");
const { academicPolicy, validateCreditHours } = require("../services/advisingDraft");
const course = (id, change = {}) => ({ _id: id, code: id, name: id, creditHours: 4, courseType: "core", majors: ["CSEN"], ...change });
const student = { currentSemester: 8, gpa: 2.35, major: "CSEN" };
const project = { season: "Winter" };

test("60: workbook humanities override core catalogue types; unrelated huma and electives are excluded", () => {
    for (const c of [course("DE101"), course("X", { name: "German 4" }), course("X", { name: " Seminar " }),
        course("MNGT601", { name: "Introduction to Management" }), course("HUMA1001", { name: "Project Management" })]) {
        assert.equal(companionCategory(c), "humanities");
    }
    assert.equal(companionCategory(course("CSEN701")), "core");
    for (const courseType of ["huma", "elective"]) assert.equal(companionCategory(course("OTHER", { courseType })), null);
});

test("60: maximum two core and two humanities, including all four together", () => {
    const core = [course("A"), course("B"), course("C")];
    const humanities = [course("DE101"), course("DE202"), course("DE303")];
    assert.deepEqual(companionIssues([...core.slice(0, 2), ...humanities.slice(0, 2)]), []);
    for (const items of [core, humanities, [...core, ...humanities]]) assert.ok(companionIssues(items).length);
    assert.ok(companionIssues([course("X", { courseType: "elective" })]).length);
});

test("60: approval alone or partial paid hours never activate a companion", () => {
    const courses = [{ course: course("A") }];
    const approval = { requestStatus: "Approved", settlementStatus: "Paid", courses: [{ course: "A", hours: 4 }] };
    for (const settlementStatus of ["Pending", "Awaiting Payment Choice", "Failed", "Cancelled", "Refunded"]) {
        assert.equal(companionSettlements(courses, [{ ...approval, settlementStatus }])[0].activated, false);
    }
    for (const settlementStatus of ["Paid", "Deferred to Next Installment"]) {
        assert.equal(companionSettlements(courses, [{ ...approval, settlementStatus }])[0].activated, true);
    }
    assert.equal(companionSettlements(courses, [{ ...approval, courses: [{ course: "A", hours: 3 }] }])[0].activated, false);
    assert.equal(companionSettlements(courses, [{ ...approval, requestStatus: "Pending" }])[0].activated, false);
    assert.equal(companionSettlements(courses, [approval], true)[0].activated, false);
});

test("60: all companion hours use existing repeated/new prices even below the normal allowance", () => {
    const catalogue = [course("A"), course("DE101")];
    const f = { student, catalogue, records: [{ course: "A", status: "failed" }], schedule: { bachelorProject: project, courses: [] },
        inputCourses: catalogue.map(c => ({ course: c._id, hours: 4 })) };
    const prepared = prepareExtraHours(f);
    assert.equal(prepared.requestedHours, 8); assert.equal(prepared.totalCost, 7200);
    assert.equal(prepared.eligibilityChecks.bachelorProject, true);
    assert.equal(prepared.courses[0].pricePerHour, 1000); assert.equal(prepared.courses[1].pricePerHour, 800);
    assert.throws(() => prepareExtraHours({ ...f, inputCourses: [{ course: "A", hours: 3 }] }),
        { status: 400, message: 'Requested hours must equal the course credit hours' });
    assert.throws(() => prepareExtraHours({ ...f, student: { ...student, gpa: 3.7 } }), /Probation/);
});

test("60: pending requests and selected courses together enforce the companion count", () => {
    const catalogue = [course("A"), course("B"), course("C")];
    assert.throws(() => prepareExtraHours({ student, catalogue, records: [], schedule: { bachelorProject: project, courses: [{ course: "A" }] },
        reservations: [{ courses: [{ course: "B", hours: 4 }] }], inputCourses: [{ course: "C", hours: 4 }] }), /two core/);
});

test("60: probation project can stand alone and missing academic data blocks project eligibility", () => {
    const issues = bachelorProjectIssues({ schedule: { bachelorProject: project, courses: [] }, student: { ...student, gpa: 3.7 },
        term: { season: "Winter", academicYear: "2090/2091" }, catalogue: [], records: [] });
    assert.ok(issues.some(issue => issue.code === "BACHELOR_ELIGIBILITY" && /Cannot determine/.test(issue.message)));
    assert.ok(!issues.some(issue => issue.code === "BACHELOR_PROBATION"));
});

test("60: settled companion policy grants only paid course hours, never the free standard allowance", () => {
    const c = course("A");
    const approval = { requestStatus: "Approved", settlementStatus: "Paid", courses: [{ course: "A", hours: 4 }],
        eligibilityChecks: { maximumAllowedHours: 27, bachelorProject: true } };
    const policy = academicPolicy(student, [], [], [approval]);
    assert.deepEqual(validateCreditHours([{ course: c }], policy, { bachelorProject: true }), { selectedCreditHours: 4, allowedCreditHours: 4 });
    assert.throws(() => validateCreditHours([{ course: c }, { course: course("B") }], policy, { bachelorProject: true }), /exceed/);
    const earlyPolicy = academicPolicy({ ...student, currentSemester: 3 }, [], [], [{ ...approval, eligibilityChecks: { maximumAllowedHours: 34, bachelorProject: true } }]);
    assert.equal(validateCreditHours([{ course: c }], earlyPolicy, { bachelorProject: true }).allowedCreditHours, 4);
});
