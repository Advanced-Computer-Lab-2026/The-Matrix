import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("Member 3 staff views render with existing shared components", async t => {
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
  try {
    const { Offerings } = await server.ssrLoadModule("/src/management.jsx");
    const { OfferingTable } = await server.ssrLoadModule("/src/offeringUi.jsx");
    const { AdvisingSummary } = await server.ssrLoadModule("/src/AdvisingSummary.jsx");
    await t.test("Student details distinguishes eligibility from missing academic information", () => {
      for (const eligible of [true, false, null]) {
        const html = renderToStaticMarkup(React.createElement(AdvisingSummary, { student: {
          allowance: { standard: 34, allowed: 26, probation: true }, bachelorProjectEligibility: {
            eligible, status: eligible == null ? "Cannot determine eligibility" : undefined,
            remainingCourses: [{ code: "CHEMP102", status: "failed" }], missingInformation: ["Academic results are missing."]
          }
        } }));
        assert.match(html, eligible === true ? />Eligible</ : eligible === false ? />Not eligible</ : />Cannot determine eligibility</);
        if (eligible == null) assert.match(html, /Academic results are missing/);
        else assert.doesNotMatch(html, /Academic results are missing/);
        assert.doesNotMatch(html, /View eligibility details|CHEMP102|course results to review/);
      }
    });
    const { StudentDetail } = await server.ssrLoadModule("/src/students.jsx");
    await t.test("Advisor student details keeps identity and academic information read-only", () => {
      const html = renderToStaticMarkup(React.createElement(StudentDetail, {
        student: { _id: "student", studentId: "64-12345", studentType: "advising", faculty: "MET", major: "CSEN", currentSemester: 5,
          gpa: 2.35, completedCreditHours: 80, academicStanding: "Good Academic Standing",
          user: { fullName: "Test Student", email: "test@student.guc.edu.eg", enrollmentStatus: "active" },
          assignedAdvisor: { _id: "other", fullName: "Other Advisor", email: "other@guc.edu.eg" } },
        ctx: { role: "advisor", user: { _id: "advisor" }, api() {} }, onBack() {},
      }));
      for (const label of ["Full name", "Student ID", "Faculty", "Major", "Current semester", "GPA", "Completed credit hours", "Assigned advisor", "Advisor email", "Advising academic term"])
        assert.ok(html.includes(label), label);
      for (const value of ["64-12345", "test@student.guc.edu.eg", "Other Advisor", "other@guc.edu.eg", "2.35", "80"])
        assert.ok(html.includes(value), value);
      assert.doesNotMatch(html, /Assign an advisor|Deactivate account|Activate account/);
    });
    const { BachelorProject } = await server.ssrLoadModule("/src/BachelorProject.jsx");
    const { DraftPreferences, MandatoryDraftCourses, draftCreditBudget, eligibleDraftOfferings, draftAdditionIssue, EligibleCoursesInfo, DraftCreditHours, selectedDraftOfferings, restoredDraftSelections, DraftSaveHelp, MandatoryRemovalForm } = await server.ssrLoadModule("/src/advising.jsx");
    await t.test("Draft UI: removal is attached to each mandatory row and remains Advisor-only", () => {
      const courses = [
        { _id: "m", code: "MAND101", name: "Mandatory one", creditHours: 4, academicStatuses: ["failed"], eligibilityIssues: [] },
        { _id: "n", code: "MAND102", name: "Mandatory two", creditHours: 4, academicStatuses: ["unattended"], eligibilityIssues: [] }
      ];
      let html = renderToStaticMarkup(React.createElement(MandatoryDraftCourses, { courses, selected: [], onRequestRemoval() {} }));
      assert.match(html, /Request removal of MAND101/); assert.match(html, /Request removal of MAND102/);
      html = renderToStaticMarkup(React.createElement(MandatoryDraftCourses, { courses, selected: [], onRequestRemoval() {}, pendingRemovals: new Set(["m"]) }));
      assert.match(html, /Removal requested for MAND101/); assert.match(html, /Request removal of MAND102/);
      assert.match(html, /disabled=""[^>]*aria-label="Removal requested for MAND101"/);
      html = renderToStaticMarkup(React.createElement(MandatoryDraftCourses, { courses, selected: [] }));
      assert.doesNotMatch(html, /Request removal/);
    });
    await t.test("Draft UI: removal form fixes the selected course, requires a reason and displays submission errors", () => {
      const html = renderToStaticMarkup(React.createElement(MandatoryRemovalForm, {
        course: { _id: "m", code: "MAND101", name: "Mandatory one" }, onSubmit() {}, onCancel() {},
        error: new Error("A pending request already exists for this course")
      }));
      for (const text of ["MAND101", "Mandatory one", "Coordinator must approve", "Reason category", "Explain the request", "pending request already exists", "Submit removal request"]) assert.ok(html.includes(text), text);
      assert.doesNotMatch(html, /Mandatory course<|<option value="m"/);
      assert.match(html, /maxLength="5000"/);
      assert.match(html, /<button\b(?=[^>]*type="submit")(?=[^>]*disabled="")[^>]*>/);
    });
    await t.test("74: reopening restores partial selections exactly without confusing loading or another draft with empty work", () => {
      const data = { studentId: "99-00001", term: { _id: "winter" }, schedule: { courses: [
        { offering: { _id: "o1" }, selectedSlots: [{ _id: "lecture1" }] }, { offering: "o2", selectedSlots: [] }
      ] } };
      const before = JSON.stringify(data);
      assert.deepEqual(restoredDraftSelections(data, "99-00001", "winter"), [
        { offering: "o1", selectedSlots: ["lecture1"] }, { offering: "o2", selectedSlots: [] }
      ]);
      assert.equal(JSON.stringify(data), before);
      for (const response of [null, undefined, { ...data, studentId: "99-00002" }, { ...data, term: { _id: "spring" } }]) {
        assert.equal(restoredDraftSelections(response, "99-00001", "winter"), null);
      }
      assert.deepEqual(restoredDraftSelections({ ...data, schedule: null }, "99-00001", "winter"), []);
      const html = renderToStaticMarkup(React.createElement(DraftSaveHelp));
      assert.match(html, /Save your draft to continue later/);
      assert.match(html, /Resolve outstanding items before sending it for student review/);
    });
    await t.test("73: frontend live arithmetic agrees with the shared backend summary", () => {
      const { calculateCreditHours } = createRequire(import.meta.url)("../../backend/services/advisingDraft.js");
      for (const allowed of [18, 23, 26, 30, 34]) for (const project of [false, true]) for (const paid of [0, 2, 4]) {
        const selected = [{ course: { _id: "o", creditHours: 4 }, approvedExtraHours: paid }];
        const allowance = { allowed, maximumApprovedTotal: 34 };
        const actual = draftCreditBudget(selected, allowance, project);
        const expected = calculateCreditHours(selected, { ...allowance, extraByCourse: new Map([["o", paid]]) }, { bachelorProject: project });
        for (const [ui, api] of [["selectedHours","selectedCreditHours"], ["allowedHours","allowedCreditHours"],
          ["extraHours","extraCreditHours"], ["approvedExtraHours","approvedExtraCreditHours"],
          ["remainingHours","remainingCreditHours"], ["uncoveredHours","uncoveredCreditHours"]]) assert.equal(actual[ui], expected[api]);
      }
    });
    await t.test("73: four labelled totals update on selection changes without inventing approval", () => {
      const allowance = { allowed: 30, maximumApprovedTotal: 34, probation: false };
      const base = { _id: "m", course: { _id: "m", creditHours: 30 }, approvedExtraHours: 0 };
      const extra = { _id: "o", course: { _id: "o", creditHours: 4 }, approvedExtraHours: 0 };
      const states = [
        { selected: [], values: [0,30,0,30], activated: 0 },
        { selected: [base], values: [30,30,0,0], activated: 0 },
        { selected: [base, extra], values: [34,30,4,0], activated: 0, uncovered: 4 },
        { selected: [base, { ...extra, approvedExtraHours: 4 }], values: [34,34,4,0], activated: 4 },
        { selected: [base], values: [30,30,0,0], activated: 0 },
      ];
      for (const state of states) {
        const budget = draftCreditBudget(state.selected, allowance);
        const html = renderToStaticMarkup(React.createElement(DraftCreditHours, { budget, allowance }));
        for (const [index, label] of ["Selected", "Allowed", "Extra", "Remaining"].entries()) {
          assert.ok(html.includes(`<dt>${label} credit hours</dt><dd>${state.values[index]} hours</dd>`), html);
        }
        assert.ok(html.includes(`Approved and settled extra hours applied: ${state.activated} hours`));
        assert.match(html, /Pending requests and approval alone do not increase/); assert.match(html, /aria-live="polite"/);
        if (state.uncovered) assert.match(html, /4 selected hours are not covered/);
      }
    });
    await t.test("73: unavailable saved offerings remain counted and missing course data is explicit", () => {
      const saved = { _id: "saved", course: { _id: "c", creditHours: 4 }, approvedExtraHours: 0 };
      const data = { offerings: [], savedCourseDetails: [saved] };
      const allowance = { allowed: 34, maximumApprovedTotal: 34 };
      assert.equal(draftCreditBudget(selectedDraftOfferings([{ offering: "saved" }], data), allowance).selectedHours, 4);
      const missing = draftCreditBudget(selectedDraftOfferings([{ offering: "deleted" }], data), allowance);
      assert.equal(missing.selectedHours, null); assert.equal(missing.canSave, false);
      const html = renderToStaticMarkup(React.createElement(DraftCreditHours, { budget: missing, allowance }));
      assert.match(html, /Unavailable/); assert.match(html, /missing or invalid catalogue information/);
    });
    await t.test("73: project fees and partial settlements are distinguished from approved companion hours", () => {
      const allowance = { allowed: 24, maximumApprovedTotal: 34 };
      const course = { course: { _id: "o", creditHours: 4 } };
      for (const paid of [0, 2, 4]) {
        const budget = draftCreditBudget([{ ...course, approvedExtraHours: paid }], allowance, true);
        assert.equal(budget.extraHours, 4); assert.equal(budget.allowedHours, paid === 4 ? 4 : 0);
        const html = renderToStaticMarkup(React.createElement(DraftCreditHours, { budget, allowance, project: true }));
        assert.match(html, /All bachelor-project companion hours count as extra/);
      }
    });
    await t.test("70: the existing selector exposes all other eligible courses while enforcing mandatory-first addition", () => {
      const optional = { _id: "o", course: { _id: "optional", code: "OPT101" }, mandatory: false, eligibilityIssues: [] };
      const mandatory = { _id: "m", course: { _id: "mandatory", code: "MAND101" }, mandatory: true, eligibilityIssues: [] };
      const invalid = { _id: "bad", course: { code: "BAD101" }, eligibilityIssues: ["Course prerequisites have not been completed"] };
      assert.deepEqual(eligibleDraftOfferings([optional, invalid, mandatory], []).map(o => o._id), ["m", "o"]);
      assert.match(draftAdditionIssue(optional, [], true, null), /mandatory/);
      assert.equal(draftAdditionIssue(mandatory, [], true, null), "");
      assert.equal(draftAdditionIssue(optional, [mandatory], false, null), "");
      assert.deepEqual(eligibleDraftOfferings([optional, mandatory], [{ offering: "m" }]).map(o => o._id), ["o"]);
      assert.deepEqual(eligibleDraftOfferings([optional, mandatory], [{ offering: "m" }, { offering: "o" }]), []);
      const companions = [{ companionCategory: "core" }, { companionCategory: "core" }];
      assert.match(draftAdditionIssue({ ...optional, companionCategory: "core" }, companions, false, {}), /limit/);
    });
    await t.test("70: empty lists distinguish missing publications, academic exclusions and selected offerings", () => {
      const summary = { catalogueCourses: 40, publishedOfferings: 22, eligibleOfferings: 0,
        exclusionReasons: [{ reason: "Course is already completed", count: 5 }, { reason: "Course prerequisites have not been completed", count: 4 }] };
      let html = renderToStaticMarkup(React.createElement(EligibleCoursesInfo, { offerings: [], summary, missingMandatory: false }));
      for (const text of ["No eligible offerings were found", "40 courses", "22 published", "already completed: 5", "prerequisites have not been completed: 4"]) assert.ok(html.includes(text), text);
      html = renderToStaticMarkup(React.createElement(EligibleCoursesInfo, { offerings: [], summary: { ...summary, publishedOfferings: 0 }, missingMandatory: true }));
      assert.match(html, /No published course offerings/);
      html = renderToStaticMarkup(React.createElement(EligibleCoursesInfo, { offerings: [], summary: { ...summary, eligibleOfferings: 3 }, missingMandatory: false }));
      assert.match(html, /All eligible offerings are already selected/);
      html = renderToStaticMarkup(React.createElement(EligibleCoursesInfo, { offerings: [{ mandatory: false }, { mandatory: true }], summary, missingMandatory: true }));
      assert.match(html, /Other eligible courses available to select: 1/); assert.match(html, /view other eligible courses in the selector/);
    });
    await t.test("63: mandatory summary shows selection, hours and actual offering blockers", () => {
      const html = renderToStaticMarkup(React.createElement(MandatoryDraftCourses, { courses: [
        { _id: "m", code: "MAND101", name: "Failed course", creditHours: 30, academicStatuses: ["failed"], eligibilityIssues: [] },
        { _id: "u", code: "MAND102", name: "Unattended course", creditHours: 4, academicStatuses: ["unattended"], eligibilityIssues: ["No published offering in the selected term"] },
      ], selected: [{ course: { _id: "m" } }] }));
      for (const text of ["MAND101", "MAND102", "Selected", "Not selected", "30", "4", "Failed", "Unattended", "No published offering"]) assert.ok(html.includes(text), text);
    });
    await t.test("63: adding optional hours requires the API's matching settled approval", () => {
      const mandatory = { course: { _id: "m", creditHours: 30 }, approvedExtraHours: 0 };
      const optional = { course: { _id: "o", creditHours: 4 }, approvedExtraHours: 0 };
      const allowance = { allowed: 30, maximumApprovedTotal: 34, probation: false };
      assert.equal(draftCreditBudget([mandatory], allowance).remainingHours, 0);
      assert.equal(draftCreditBudget([mandatory, optional], allowance).canSave, false);
      assert.equal(draftCreditBudget([mandatory, { ...optional, approvedExtraHours: 4 }], allowance).canSave, true);
      assert.equal(draftCreditBudget([mandatory, { ...optional, approvedExtraHours: 4 }], { ...allowance, maximumApprovedTotal: 30 }).canSave, false);
      assert.equal(draftCreditBudget([optional], allowance, true).canSave, true);
      assert.equal(draftCreditBudget([optional], { ...allowance, probation: true }, true).canSave, false);
    });
    await t.test("24: administrator offerings page renders the duplication action", () => {
      const html = renderToStaticMarkup(React.createElement(Offerings, { ctx: { role: "administrator", api() {} } }));
      assert.match(html, /Duplicate offerings from previous term/);
    });
    await t.test("24: non-administrator offerings page hides the duplication action", () => {
      const html = renderToStaticMarkup(React.createElement(Offerings, { ctx: { role: "coordinator", api() {} } }));
      assert.doesNotMatch(html, /Duplicate offerings from previous term/);
    });
    await t.test("24: the existing offerings table renders all 22 rows, including offerings with no groups", () => {
      const rows = Array.from({ length: 22 }, (_, i) => ({ _id: `offering-${i}`, code: `COURSE${100 + i}`, slots: [] }));
      const html = renderToStaticMarkup(React.createElement(OfferingTable, { rows, label: "Course offerings", columns: [{ label: "Course", key: "code" }] }));
      for (const row of rows) assert.ok(html.includes(row.code), row.code);
    });
    await t.test("59: server-calculated allowance, reasons, automatic status and eligibility are shown", () => {
      const html = renderToStaticMarkup(React.createElement(AdvisingSummary, { student: {
        advisingReasons: ["probation", "transfer"], workflowStatus: "Pending Approval",
        allowance: { standard: 30, allowed: 23, probation: true, increaseAllowed: false },
        bachelorProjectEligibility: { eligible: true, failedCourseException: true, issues: [], remainingCourses: [{ code: "CSEN301", status: "failed" }] }
      } }));
      for (const text of ["Probation, Transfer", "Schedule status (automatic)", "Pending Approval", "30 hours", "23 hours",
        "Not permitted", "Eligible"]) assert.ok(html.includes(text), text);
      assert.match(html, /Eligible under the one-or-two-failed-course exception/);
      assert.match(html, /75% of standard allowance, rounded up/);
      assert.doesNotMatch(html, /CSEN301|View eligibility details/);
    });
    await t.test("59: missing curriculum data does not mark the student eligible or show detailed results", () => {
      const html = renderToStaticMarkup(React.createElement(AdvisingSummary, { student: {
        workflowStatus: "Draft", allowance: { standard: 34, allowed: 34, probation: false, increaseAllowed: true },
        bachelorProjectEligibility: { eligible: null, status: "Cannot determine eligibility", missingInformation: ["English curriculum data is missing: RPW401."], issues: [], remainingCourses: [] }
      } }));
      assert.match(html, /Cannot determine eligibility/); assert.match(html, /34 hours/);
      assert.match(html, /English curriculum data is missing: RPW401/);
      assert.doesNotMatch(html, /Not eligible|View eligibility details/);
    });
    await t.test("59: old API payloads show a concrete missing-field error without inventing calculations", () => {
      const html = renderToStaticMarkup(React.createElement(AdvisingSummary, { student: { workflowStatus: "Draft", gpa: 2.35, currentSemester: 3 } }));
      assert.match(html, /Advising information is unavailable/); assert.match(html, /Cannot determine eligibility/);
      assert.match(html, /Reload the student&#x27;s profile or contact an administrator/);
      assert.doesNotMatch(html, /34 hours|available when student details are loaded/);
    });
    await t.test("60: project tab is available to the assigned advisor and coordinator, with draft and approval navigation", () => {
      const student = { _id: "student", studentId: "99-00001", studentType: "advising", major: "CSEN", currentSemester: 8, assignedAdvisor: "advisor" };
      for (const role of ["advisor", "coordinator", "administrator"]) {
        const html = renderToStaticMarkup(React.createElement(StudentDetail, { student, onBack() {},
          ctx: { role, user: { _id: "advisor" }, api() {} } }));
        if (role === "administrator") assert.doesNotMatch(html, />Bachelor project<|>Draft<|>Extra hours</);
        else { assert.match(html, />Bachelor project</); assert.match(html, />Draft</); assert.match(html, />Extra hours</); }
      }
      const html = renderToStaticMarkup(React.createElement(StudentDetail, { student, onBack() {}, ctx: { role: "advisor", user: { _id: "other" }, api() {} } }));
      assert.doesNotMatch(html, />Bachelor project</);
    });
    await t.test("60: project season selector offers Winter/Spring and existing matching terms", () => {
      const html = renderToStaticMarkup(React.createElement(BachelorProject, { student: { studentId: "99-00001" }, ctx: { api() {} },
        terms: { terms: [{ _id: "winter", season: "Winter", academicYear: "2090/2091", isActive: true },
          { _id: "summer", season: "Summer", academicYear: "2090/2091" }], loading: false } }));
      assert.match(html, /value="Winter"/); assert.match(html, /value="Spring"/); assert.match(html, /Winter 2090\/2091/);
      assert.doesNotMatch(html, /value="Summer"/);
    });
    await t.test("62: no-preference state displays an informational notice", () => {
      const html = renderToStaticMarkup(React.createElement(DraftPreferences, { preferences: { preferences: [], note: "", lastUpdatedAt: null } }));
      assert.match(html, /No scheduling preferences submitted/);
      assert.match(html, /role="status"/); assert.doesNotMatch(html, /role="alert"/);
    });
    await t.test("62: submitted preferences display priorities, course context, note and update time", () => {
      const html = renderToStaticMarkup(React.createElement(DraftPreferences, { preferences: { note: "Prefer early groups", lastUpdatedAt: "2026-11-09T10:30:00Z",
        preferences: [{ type: "desired_day_off", day: "Friday", priority: 1 },
          { type: "preferred_group", groupNumber: "2", priority: 2, course: { code: "CSEN301", name: "Algorithms" } }] } }));
      for (const value of ["Priority 1", "Friday", "Priority 2", "CSEN301", "Algorithms", "Group 2", "Prefer early groups", "Last updated", "2026"]) assert.ok(html.includes(value), value);
      assert.ok(html.indexOf("Priority 1") < html.indexOf("Priority 2"));
      assert.doesNotMatch(html, /No scheduling preferences submitted/);
    });
  } finally { await server.close(); }
});
