const test = require("node:test");
const assert = require("node:assert/strict");
const { removalCases, secondMakeupSelection } = require("../services/mandatoryRemovalPolicy");
const student = { _id: "student", completedCreditHours: 40 };
const term = { _id: "exam", academicYear: "2025/2026", season: "Winter" };
const result = (course, status = "failed", extra = {}) => ({ student: "student", course, term,
    assessmentPeriod: "First Makeup", attemptNumber: 1, status, ...extra });
const eligible = records => [...new Set(records.map(r => r.course))].filter(course => removalCases(student, course, records).includes("second_makeup"));

for (const [taken, failed] of [[3, 0], [3, 1], [3, 2], [3, 3], [5, 2], [5, 3], [5, 5], [6, 4], [8, 1], [8, 4], [10, 2], [10, 7]]) {
    test(`${taken} First Makeup courses with ${failed} failures`, () => {
        const rows = Array.from({ length: taken }, (_, i) => result(`C${i}`, i < failed ? "failed" : "completed"));
        assert.deepEqual(eligible(rows), failed <= 2 ? rows.slice(0, failed).map(r => r.course) : []);
    });
}

test("incomplete results anywhere in the First Makeup group block eligibility", () => {
    for (const status of ["current", "unattended", undefined, null, ""]) {
        assert.deepEqual(eligible([result("a"), result("b", status, { status })]), []);
    }
});

test("other students, terms and superseded course attempts do not contribute failures or pending results", () => {
    const rows = [result("a"), result("b"),
        result("c", "failed", { student: "another" }),
        result("d", "current", { term: { ...term, _id: "other" } }),
        result("e", "failed"), result("e", "current", { assessmentPeriod: "Regular", attemptNumber: 2 })];
    assert.ok(removalCases(student, "a", rows).includes("second_makeup"));
    assert.ok(removalCases(student, "b", rows).includes("second_makeup"));
});

test("course attempt numbers do not split the same term's First Makeup failure pool", () => {
    const rows = [result("a"), result("b", "failed", { attemptNumber: 2 }), result("c", "failed", { attemptNumber: 3 })];
    assert.deepEqual(eligible(rows), []);
});

test("example 6: regular failures, missing results, attendance alone, other students and old attempts do not qualify", () => {
    for (const rows of [
        [result("CSEN700", "failed", { assessmentPeriod: "Regular" })],
        [result("CSEN700", "current")], [result("CSEN700", "unattended")],
        [result("CSEN700", "failed", { student: "someone-else" })],
        [result("CSEN700", "failed", { term: null })],
        [result("CSEN700"), result("CSEN700", "failed", { assessmentPeriod: "Regular", attemptNumber: 2 })],
        [result("CSEN700"), result("CSEN700", "current", { assessmentPeriod: "Regular", attemptNumber: 2 })],
        [result("CSEN700"), result("CSEN700", "failed", { assessmentPeriod: "Second Makeup" })]
    ]) assert.deepEqual(eligible(rows), []);
});

test("First Makeup remains eligible for any number of outstanding regular subjects", () => {
    const rows = Array.from({ length: 12 }, (_, i) => result(`C${i}`, "failed", { assessmentPeriod: "Regular" }));
    for (const row of rows) assert.ok(removalCases(student, row.course, rows).includes("first_makeup"));
});

test("only distinct pending/approved Second Makeup selections reserve slots; zero and one are valid", () => {
    const request = (course, status = "Pending", removalCase = "second_makeup") => ({ course, status, removalCase });
    assert.equal(secondMakeupSelection().remaining, 2);
    assert.equal(secondMakeupSelection([request("a")]).remaining, 1);
    assert.equal(secondMakeupSelection([request("a"), request("b", "Approved")]).remaining, 0);
    assert.equal(secondMakeupSelection([request("a"), request("a"), request("b", "Rejected"), request("c", "Pending", "first_makeup")]).count, 1);
});
