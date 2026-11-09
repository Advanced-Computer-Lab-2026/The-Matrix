const test = require("node:test");
const assert = require("node:assert/strict");
const { academicPolicy, courseIssues, draftResponse, prepareDraft } = require("../services/advisingDraft");
const student = { studentId: "test", major: "CSEN", currentSemester: 3, gpa: 2.35 };
const term = { _id: "term", academicYear: "2090/2091", season: "Winter" };
const past = { _id: "past", academicYear: "2089/2090", season: "Spring" };
const future = { _id: "future", academicYear: "2091/2092", season: "Winter" };
const course = extra => ({ _id: "c", code: "TEST101", name: "Test course", creditHours: 4, majors: ["CSEN"],
    recommendedSemester: 3, offeringSeasons: ["Winter"], prerequisites: [], ...extra });
const offering = c => ({ _id: "o", course: c, term: "term", isPublished: true, eligibleMajors: ["CSEN"], eligibleSemesters: [3], slots: [] });
const policy = records => academicPolicy(student, records || [], [], [], term);

test("70: published eligible offerings use the same rules in the response and draft save", () => {
    const c = course(); const o = offering(c);
    const context = { student, term, policy: policy(), catalogue: [c], offerings: [o], occupancy: new Map(), schedule: null };
    assert.deepEqual(courseIssues(c, o, student, term, context.policy), []);
    assert.equal(draftResponse(context).eligibilitySummary.eligibleOfferings, 1);
    assert.equal(prepareDraft(context, [{ offering: "o", selectedSlots: [] }]).selectedCreditHours, 4);
    for (const change of [{ recommendedSemester: 5 }, { offeringSeasons: ["Spring"] }, { prerequisites: ["unmet"] }, { majors: ["DMET"] }]) {
        const changed = course(change); const updated = { ...context, catalogue: [changed], offerings: [offering(changed)] };
        assert.ok(draftResponse(updated).offerings[0].eligibilityIssues.length);
        assert.throws(() => prepareDraft(updated, [{ offering: "o", selectedSlots: [] }]), e => e.status === 409);
    }
});
test("70: curriculum overrides take precedence and absent progression data never grants eligibility", () => {
    for (const [fields, pattern] of [
        [{ recommendedSemestersByMajor: { CSEN: 5 }, recommendedSemester: 1 }, /progression/],
        [{ recommendedSemester: undefined }, /Curriculum semester/],
        [{ recommendedSemester: null }, /Curriculum semester/],
        [{ recommendedSemester: 0 }, /Curriculum semester/]
    ]) {
        const c = course(fields); assert.match(courseIssues(c, offering(c), student, term, policy()).join(), pattern);
    }
    const c = course({ recommendedSemester: 7, recommendedSemestersByMajor: { CSEN: 3, DMET: 5 } });
    assert.deepEqual(courseIssues(c, offering(c), student, term, policy()), []);
});
test("70: only recorded completions through the selected term satisfy prerequisites or exclude completed courses", () => {
    const c = course({ prerequisites: ["p"] });
    for (const record of [{ course: "p", term: future, status: "completed" }, { course: "p", term: past, status: "current" },
        { course: "p", term: past, status: "failed" }, { course: "p", term: null, status: "completed" }]) {
        assert.match(courseIssues(c, offering(c), student, term, policy([record])).join(), /prerequisites/);
    }
    const completed = policy([{ course: "p", term: past, status: "failed" },
        { course: "p", term: past, status: "completed", assessmentPeriod: "First Makeup" }]);
    assert.deepEqual(courseIssues(c, offering(c), student, term, completed), []);
    assert.match(courseIssues(course(), offering(course()), student, term, policy([{ course: "c", term: past, status: "completed" }])).join(), /already completed/);
    assert.deepEqual(courseIssues(course(), offering(course()), student, term, policy([{ course: "c", term: future, status: "completed" }])), []);
    assert.match(courseIssues(course(), offering(course()), student, term, policy([{ course: "c", term: null, status: "completed" }])).join(), /missing academic-term/);
});
test("70: only published matching-term offerings with correct major/semester qualify", () => {
    const c = course();
    for (const change of [{ isPublished: false }, { term: "other" }, { eligibleMajors: ["DMET"] }, { eligibleSemesters: [5] }]) {
        assert.ok(courseIssues(c, { ...offering(c), ...change }, student, term, policy()).length);
    }
    assert.match(courseIssues(c, null, student, term, policy()).join(), /published offering/);
    assert.match(courseIssues(null, offering(null), student, term, policy()).join(), /catalogue/);
});
test("70: empty results explain missing publications, curriculum and academic exclusions; orphan offerings do not crash", () => {
    const c = course({ prerequisites: ["unmet"] });
    const context = { student, term, policy: policy(), catalogue: [c], offerings: [], occupancy: new Map(), schedule: null };
    let response = draftResponse(context);
    assert.equal(response.eligibilitySummary.publishedOfferings, 0); assert.equal(response.eligibilitySummary.eligibleOfferings, 0);
    assert.ok(response.eligibilitySummary.exclusionReasons.some(e => /published/.test(e.reason)));
    assert.ok(response.eligibilitySummary.exclusionReasons.some(e => /prerequisites/.test(e.reason)));
    response = draftResponse({ ...context, offerings: [offering(null)] });
    assert.equal(response.eligibilitySummary.eligibleOfferings, 0);
    assert.match(response.offerings[0].eligibilityIssues.join(), /catalogue/);
});
