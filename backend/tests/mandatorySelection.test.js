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
