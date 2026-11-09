import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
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
    await t.test("59: server-calculated allowance, reasons, automatic status and failed-course exception are shown", () => {
      const html = renderToStaticMarkup(React.createElement(AdvisingSummary, { student: {
        advisingReasons: ["probation", "transfer"], workflowStatus: "Pending Approval",
        allowance: { standard: 30, allowed: 23, probation: true, increaseAllowed: false },
        bachelorProjectEligibility: { eligible: true, failedCourseException: true, issues: [], remainingCourses: [{ code: "CSEN301", status: "failed" }] }
      } }));
      for (const text of ["Probation, Transfer", "Schedule status (automatic)", "Pending Approval", "30 hours", "23 hours",
        "Not permitted", "Eligible", "one or two failed", "CSEN301 (failed)"]) assert.ok(html.includes(text), text);
    });
    await t.test("59: missing curriculum data is shown as cannot determine eligibility", () => {
      const html = renderToStaticMarkup(React.createElement(AdvisingSummary, { student: {
        workflowStatus: "Draft", allowance: { standard: 34, allowed: 34, probation: false, increaseAllowed: true },
        bachelorProjectEligibility: { eligible: null, status: "Cannot determine eligibility", missingInformation: ["English curriculum data is missing: RPW401."], issues: [], remainingCourses: [] }
      } }));
      assert.match(html, /Cannot determine eligibility/); assert.match(html, /RPW401/); assert.match(html, /34 hours/);
      assert.doesNotMatch(html, /Not eligible|available when student details are loaded/);
    });
    await t.test("59: old API payloads show a concrete missing-field error without inventing calculations", () => {
      const html = renderToStaticMarkup(React.createElement(AdvisingSummary, { student: { workflowStatus: "Draft", gpa: 2.35, currentSemester: 3 } }));
      assert.match(html, /API response is missing advising calculations/); assert.match(html, /Cannot determine eligibility/);
      assert.doesNotMatch(html, /34 hours|available when student details are loaded/);
    });
  } finally { await server.close(); }
});
