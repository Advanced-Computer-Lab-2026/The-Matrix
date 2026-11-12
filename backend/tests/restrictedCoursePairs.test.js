const test = require("node:test");
const assert = require("node:assert/strict");
const { isRestrictedPair, restrictedPairCourses } = require("../services/restrictedCoursePairs");
const { removalCases } = require("../services/mandatoryRemovalPolicy");
const c = (code, name) => ({ _id: code, code, name });
const circuits = [c("ELCT301", "Electric Circuits I"), c("ELCT401", "Electric Circuits II")];

test("TA subject pairs and general course sequences match without conflating unrelated names", () => {
    for (const pair of [circuits, [c("MATH103", "Maths"), c("MATH401", "Mathematics IV Probability and Statistics")],
        [c("CSEN202", "Introduction to Computer Programming"), c("CSEN501", "Operating Systems")],
        [c("PHYS101", "Physics"), c("PHYS202", "Physics II")],
        [c("A101", "Circuits one"), c("A201", "Circuits two")],
        [c("DE101", "German 1"), c("DE201", "German 2")]]) {
        assert.equal(isRestrictedPair(...pair), true);
        assert.equal(isRestrictedPair(...pair.toReversed()), true);
    }
    assert.equal(isRestrictedPair(circuits[0], circuits[0]), false);
    assert.equal(isRestrictedPair(c("ELCT1", "Digital Logic Design"), circuits[0]), false);
    assert.equal(isRestrictedPair(c("A1", "Computer Programming"), c("B2", "Computer Architecture")), false);
});

test("Physics III theory/practical exception is specific; different theoretical levels remain restricted", () => {
    const p = c("PHYSP301", "Physics III (p)"), t = c("PHYST301", "Physics III (t)");
    assert.equal(isRestrictedPair(p, t), false);
    assert.equal(isRestrictedPair(t, c("PHYS101", "Physics")), true);
    assert.equal(isRestrictedPair(c("X301", "Physics 3 Practical"), c("Y301", "Physics 3 Theoretical")), false);
    assert.equal(isRestrictedPair(c("X101", "Physics I Practical"), c("Y201", "Physics II Theoretical")), true);
});

test("pair eligibility needs same-term mandatory/published or saved courses, not just catalogue membership", () => {
    const context = { catalogue: circuits, policy: { mandatory: new Set(circuits.map(c => c._id)), completed: new Set() },
        offerings: circuits.map(course => ({ course })), schedule: null };
    assert.equal(restrictedPairCourses(context, circuits[0]._id).length, 1);
    context.offerings.pop();
    assert.deepEqual(restrictedPairCourses(context, circuits[0]._id), []);
    context.schedule = { courses: [{ course: circuits[1]._id }] };
    assert.equal(restrictedPairCourses(context, circuits[0]._id).length, 1);
    context.policy.mandatory.delete(circuits[0]._id);
    assert.deepEqual(restrictedPairCourses(context, circuits[0]._id), []);
    context.policy.mandatory.add(circuits[0]._id);
    context.policy.completed.add(circuits[1]._id);
    assert.deepEqual(restrictedPairCourses(context, circuits[0]._id), []);
});

test("restricted-pair reason is independent of the 157-hour threshold but still requires an outstanding course", () => {
    const student = { completedCreditHours: 40 };
    const records = [{ course: "a", status: "failed", term: "old", assessmentPeriod: "Second Makeup" }];
    assert.deepEqual(removalCases(student, "a", records, [{ _id: "b" }]), ["restricted_pair"]);
    assert.deepEqual(removalCases(student, "a", records), []);
    assert.deepEqual(removalCases(student, "a", [...records, { course: "a", status: "completed" }], [{ _id: "b" }]), []);
});
