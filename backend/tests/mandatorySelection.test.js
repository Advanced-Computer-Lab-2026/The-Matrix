const test = require("node:test");
const assert = require("node:assert/strict");
const { mandatoryCourseState } = require("../services/mandatoryCourseCandidates");
const { academicPolicy, validateCreditHours } = require("../services/advisingDraft");

test("63: failed/unattended candidates deduplicate and completed courses override failed attempts", () => {
    const course = { _id: "m", code: "MAND101", name: "Mandatory", creditHours: 4 };
    const records = ["failed", "failed", "unattended"].map(status => ({ course, status }));
    const state = mandatoryCourseState(records, []);
    assert.deepEqual([...state.mandatory], ["m"]);
    assert.deepEqual(state.candidates.get("m").academicStatuses, ["failed", "unattended"]);
    assert.equal(mandatoryCourseState([...records, { course, status: "completed" }], []).mandatory.size, 0);
});
test("63: only approved removals in the selected term or legacy scope waive mandatory courses", () => {
    const records = [{ course: "m", status: "unattended" }];
    for (const request of [{ status: "Pending", term: "term" }, { status: "Rejected", term: "term" }, { status: "Approved", term: "other" }]) {
        assert.ok(mandatoryCourseState(records, [{ course: "m", ...request }], "term").mandatory.has("m"));
    }
    for (const term of [null, "term"]) {
        assert.equal(mandatoryCourseState(records, [{ course: "m", status: "Approved", term }], "term").mandatory.size, 0);
    }
});
test("63: mandatory credit hours consume every semester band, including rounded probation allowance", () => {
    for (const [currentSemester, normal, probation] of [[3,34,26],[4,34,26],[5,30,23],[6,30,23],[7,28,21],[8,24,18],[10,24,18]]) {
        for (const gpa of [2.35, 3.7]) {
            const expected = gpa >= 3.7 ? probation : normal;
            const policy = academicPolicy({ currentSemester, gpa }, [{ course: "m", status: "failed" }], [], []);
            const mandatory = { course: { _id: "m", creditHours: expected } };
            assert.equal(validateCreditHours([mandatory], policy).selectedCreditHours, expected);
            assert.throws(() => validateCreditHours([mandatory, { course: { _id: "optional", creditHours: 1 } }], policy), /exceed/);
        }
    }
});
test("63: wrong-course, unsettled, rejected and probation approvals do not supply optional hours", () => {
    const student = { currentSemester: 5, gpa: 2.35 };
    const items = [{ course: { _id: "m", creditHours: 30 } }, { course: { _id: "o", creditHours: 4 } }];
    const approval = { requestStatus: "Approved", settlementStatus: "Paid", courses: [{ course: "o", hours: 4 }], eligibilityChecks: { maximumAllowedHours: 34 } };
    assert.equal(validateCreditHours(items, academicPolicy(student, [], [], [approval])).allowedCreditHours, 34);
    for (const change of [{ courses: [{ course: "other", hours: 4 }] }, { requestStatus: "Rejected" },
        ...["Pending", "Awaiting Payment Choice", "Cancelled", "Failed", "Refunded"].map(settlementStatus => ({ settlementStatus }))]) {
        assert.throws(() => validateCreditHours(items, academicPolicy(student, [], [], [{ ...approval, ...change }])), /exceed/);
    }
    assert.throws(() => validateCreditHours(items, academicPolicy({ ...student, gpa: 3.7 }, [], [], [approval])), /exceed/);
});
test("63: a mandatory course the student cannot take this term warns instead of blocking other courses", () => {
    const { prepareDraft, draftResponse } = require("../services/advisingDraft");
    const term = { _id: "term", academicYear: "2026/2027", season: "Winter" };
    const student = { _id: "s", studentId: "61-1", major: "CSEN", currentSemester: 5, gpa: 2.35 };
    const course = (id, code) => ({ _id: id, code, name: code, creditHours: 4, prerequisites: [], recommendedSemester: 5, majors: ["CSEN"], offeringSeasons: ["Winter"] });
    const available = course("ma", "MAND501"), missing = course("mu", "MAND502"), closed = course("mc", "MAND503"), optional = course("o", "OPT501");
    const offering = (id, c, extra = {}) => ({ _id: id, course: c, term: "term", isPublished: true, eligibleMajors: ["CSEN"], eligibleSemesters: [5], slots: [], ...extra });
    const offerings = [offering("oa", available), offering("oc", closed, { eligibleMajors: ["DMET"] }), offering("oo", optional)];
    const records = [available, missing, closed].map(c => ({ course: c._id, status: "failed", term }));
    const context = { student, term, policy: academicPolicy(student, records, [], [], term), catalogue: [available, missing, closed, optional],
        records, approvals: [], offerings, schedule: null, occupancy: new Map(), preferences: { preferences: [] } };
    // The offered mandatory course must still come first.
    assert.throws(() => prepareDraft(context, [{ offering: "oo", selectedSlots: [] }]), /mandatory courses offered this term/);
    // Once it is selected, the two courses that cannot be taken no longer block optional courses.
    const prepared = prepareDraft(context, [{ offering: "oa", selectedSlots: [] }, { offering: "oo", selectedSlots: [] }]);
    assert.ok(!prepared.validationIssues.some(issue => /Missing mandatory/.test(issue)));
    assert.equal(prepared.warnings.length, 2);
    assert.match(prepared.warnings.join("\n"), /MAND502 cannot be taken this term \(No published offering/);
    assert.match(prepared.warnings.join("\n"), /MAND503 cannot be taken this term \(Offering is unavailable for this major/);
    const response = draftResponse(context);
    assert.deepEqual(response.mandatoryCourses.map(c => [c.code, c.availableThisTerm]), [["MAND501", true], ["MAND502", false], ["MAND503", false]]);
});
