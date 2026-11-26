const test = require("node:test");
const assert = require("node:assert/strict");
const { academicPolicy, calculateCreditHours, draftResponse } = require("../services/advisingDraft");
const student = { currentSemester: 5, gpa: 2.35 };
const item = (id, hours) => ({ course: { _id: id, creditHours: hours } });
const approval = (extra = {}) => ({ requestStatus: "Approved", settlementStatus: "Paid",
    eligibilityChecks: { maximumAllowedHours: 34 }, courses: [{ course: "o", hours: 4 }], ...extra });
const policy = (approvals = [], s = student) => academicPolicy(s, [], [], approvals);

test("saved reservations reduce displayed seats without reducing this student's eligibility capacity", () => {
    const course = { _id: "c", code: "C", creditHours: 4, prerequisites: [], majors: ["CSEN"] };
    const context = { student, term: { _id: "term", season: "Winter" }, policy: policy(), records: [],
        catalogue: [course], offerings: [{ _id: "o", course, slots: [{ _id: "s", maximumCapacity: 2 }] }],
        occupancy: new Map([["o:s", new Set(["other-student"])]]),
        schedule: { courses: [{ course: "c", offering: "o", selectedSlots: [] }] } };
    assert.equal(draftResponse(context).offerings[0].slots[0].remainingSeats, 1);
    context.schedule.courses[0].selectedSlots = ["s"];
    const slot = draftResponse(context).offerings[0].slots[0];
    assert.equal(slot.remainingSeats, 0);
    assert.equal(slot.remainingCapacity, 1);
    context.schedule.courses[0].selectedSlots = [];
    assert.equal(draftResponse(context).offerings[0].slots[0].remainingSeats, 1);
});

test("73: selected, allowed, extra and remaining hours follow additions and removals", () => {
    assert.deepEqual(calculateCreditHours([], policy()), { selectedCreditHours: 0, allowedCreditHours: 30, extraCreditHours: 0,
        approvedExtraCreditHours: 0, remainingCreditHours: 30, uncoveredCreditHours: 0 });
    const cases = [[[], 0, 30, 30], [[item("m", 26)], 26, 30, 4], [[item("m", 30)], 30, 30, 0],
        [[item("m", 30), item("o", 4)], 34, 34, 0], [[item("m", 30)], 30, 30, 0]];
    for (const [items, selected, allowed, remaining] of cases) {
        const result = calculateCreditHours(items, policy([approval()]));
        assert.equal(result.selectedCreditHours, selected); assert.equal(result.allowedCreditHours, allowed);
        assert.equal(result.extraCreditHours, Math.max(0, selected - 30)); assert.equal(result.remainingCreditHours, remaining);
    }
});
test("73: request existence, approval alone, bad settlements, unrelated courses and duplicate requests do not inflate totals", () => {
    const items = [item("m", 30), item("o", 4)];
    for (const change of [{ requestStatus: "Pending" }, { requestStatus: "Rejected" }, { requestStatus: "Withdrawn" },
        ...["Pending", "Awaiting Payment Choice", "Failed", "Refunded", "Cancelled"].map(settlementStatus => ({ settlementStatus })),
        { courses: [{ course: "foreign", hours: 4 }] }]) {
        const summary = calculateCreditHours(items, policy([approval(change)]));
        assert.equal(summary.allowedCreditHours, 30); assert.equal(summary.approvedExtraCreditHours, 0);
        assert.equal(summary.extraCreditHours, 4); assert.equal(summary.uncoveredCreditHours, 4);
    }
    for (const settlementStatus of ["Paid", "Deferred to Next Installment"]) {
        const summary = calculateCreditHours(items, policy([approval({ settlementStatus }), approval({ settlementStatus })]));
        assert.equal(summary.allowedCreditHours, 34); assert.equal(summary.approvedExtraCreditHours, 4); assert.equal(summary.uncoveredCreditHours, 0);
    }
});
test("73: probation rounding, course hour caps and maximum approved totals remain authoritative", () => {
    for (const [semester, allowed] of [[3,26],[4,26],[5,23],[6,23],[7,21],[8,18],[10,18]]) {
        const summary = calculateCreditHours([item("o", 4)], policy([approval()], { currentSemester: semester, gpa: 3.7 }));
        assert.equal(summary.allowedCreditHours, allowed); assert.equal(summary.approvedExtraCreditHours, 0); assert.equal(summary.remainingCreditHours, allowed - 4);
    }
    const limited = approval({ eligibilityChecks: { maximumAllowedHours: 33 }, courses: [{ course: "o", hours: 10 }] });
    const summary = calculateCreditHours([item("m",30), item("o",4)], policy([limited]));
    assert.equal(summary.allowedCreditHours, 33); assert.equal(summary.uncoveredCreditHours, 1);
});
test("73: bachelor-project companion hours are all extra and partial settlements do not activate them", () => {
    const items = [item("o",4)];
    for (const approvals of [[], [approval({ courses: [{ course: "o", hours: 2 }] })]]) {
        const summary = calculateCreditHours(items, policy(approvals), { bachelorProject: true });
        assert.equal(summary.extraCreditHours, 4); assert.equal(summary.allowedCreditHours, 0); assert.equal(summary.uncoveredCreditHours, 4);
    }
    const summary = calculateCreditHours(items, policy([approval()]), { bachelorProject: true });
    assert.equal(summary.allowedCreditHours, 4); assert.equal(summary.approvedExtraCreditHours, 4); assert.equal(summary.remainingCreditHours, 0);
});
test("73: read totals use current saved course data even without a published offering, never cached totals", () => {
    const context = { student, term: { _id: "term", season: "Winter" }, policy: policy(),
        catalogue: [{ _id: "m", code: "M", creditHours: 4 }], offerings: [], occupancy: new Map(),
        schedule: { courses: [{ course: "m", offering: "unpublished", selectedSlots: [] }], selectedCreditHours: 999, extraCreditHours: 999 } };
    let response = draftResponse(context);
    assert.equal(response.creditHours.selectedCreditHours, 4); assert.equal(response.creditHours.remainingCreditHours, 26);
    assert.equal(response.savedCourseDetails[0]._id, "unpublished"); assert.equal(context.schedule.selectedCreditHours, 999);
    response = draftResponse({ ...context, catalogue: [] });
    assert.equal(response.creditHours.selectedCreditHours, null); assert.match(response.creditHours.issue, /missing or invalid/);
});
