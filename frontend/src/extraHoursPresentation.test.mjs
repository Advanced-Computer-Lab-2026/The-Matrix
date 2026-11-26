import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { extraHoursPaymentState, paymentPlanLabel } from "./extraHoursPresentation.js";

const approved = { requestStatus: "Approved", settlementOption: "Pay Now", settlementStatus: "Awaiting Payment Choice" };

test("extra hours opens the list with a create button only for the assigned advisor", async () => {
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
  try {
    const { ExtraHoursRequests } = await server.ssrLoadModule("/src/extraHours.jsx");
    const student = { _id: "student", studentId: "64-12345", assignedAdvisor: { _id: "advisor" } };
    const render = (role, userId) => renderToStaticMarkup(React.createElement(ExtraHoursRequests, {
      student, initialTerm: "winter", ctx: { role, user: { _id: userId }, api() {} },
    }));
    const own = render("advisor", "advisor");
    assert.match(own, /Request extra credit hours/);
    assert.doesNotMatch(own, /Request cost summary|Submit for approval|extra-hours-compose-grid/);
    assert.match(own, /Extra-hours requests/);
    const other = render("advisor", "other");
    assert.doesNotMatch(other, /Request extra credit hours|Request cost summary|Submit for approval/);
    for (const role of ["coordinator", "advising_student"]) {
      assert.doesNotMatch(render(role, role), /Request cost summary|Submit for approval/);
    }
  } finally { await server.close(); }
});

test("paid requests describe a completed payment without suggesting another payment", () => {
  const request = { ...approved, settlementStatus: "Paid" };
  const before = JSON.stringify(request);
  for (const role of ["advisor", "coordinator", "advising_student"]) {
    const view = extraHoursPaymentState(request, role);
    assert.equal(view.label, "Paid");
    assert.equal(view.caption, "No payment due");
    assert.equal(view.needsAction, false);
    assert.doesNotMatch(JSON.stringify(view), /pay now|choose a payment/i);
  }
  assert.equal(paymentPlanLabel(request.settlementOption), "Immediate payment");
  assert.equal(JSON.stringify(request), before);
});

test("deferred charges are distinguished from paid charges and cancelled deferrals", () => {
  const request = { ...approved, settlementOption: "Next Installment", settlementStatus: "Deferred to Next Installment" };
  const view = extraHoursPaymentState(request);
  assert.equal(view.label, "Deferred");
  assert.match(view.message, /remains due with that installment/);
  assert.equal(view.needsAction, false);
  assert.equal(extraHoursPaymentState({ ...request, settlementStatus: "Cancelled" }).needsAction, false);
  assert.equal(extraHoursPaymentState({ ...request, settlementStatus: "Cancelled" }).label, "Deferred charge cancelled");
});

test("approval, choice, confirmation and incomplete payments each show the actual next step", () => {
  for (const requestStatus of ["Pending", "Rejected", "Withdrawn"]) {
    assert.equal(extraHoursPaymentState({ ...approved, requestStatus }).needsAction, false);
  }
  assert.equal(extraHoursPaymentState({ ...approved, settlementOption: "None" }).label, "Awaiting payment choice");
  assert.equal(extraHoursPaymentState(approved).label, "Awaiting payment");
  assert.match(extraHoursPaymentState(approved, "advising_student").message, /wallet or the payment gateway/);
  assert.equal(extraHoursPaymentState({ ...approved, settlementOption: "Next Installment" }).label, "Awaiting confirmation");
  assert.equal(extraHoursPaymentState({ ...approved, settlementStatus: "Failed" }).label, "Payment failed");
  assert.equal(extraHoursPaymentState({ ...approved, settlementStatus: "Refunded" }).needsAction, false);
});

test("settled states agree with the server's protection against duplicate charging", () => {
  const { settlementActions } = createRequire(import.meta.url)("../../backend/services/settlementPolicy.js");
  for (const settlementStatus of ["Paid", "Deferred to Next Installment", "Refunded"]) {
    const request = { ...approved, settlementStatus };
    assert.equal(extraHoursPaymentState(request).needsAction, false);
    assert.equal(settlementActions(request).canPayNow, false);
    assert.equal(settlementActions(request).canChoose, false);
  }
});

test("request views render clear payment labels, costs and eligibility without action wording on paid records", async () => {
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
  try {
    const { ExtraHoursPaymentStatus, ExtraHoursRequestOverview } = await server.ssrLoadModule("/src/extraHours.jsx");
    const request = { ...approved, settlementStatus: "Paid", requestedHours: 3, totalCost: 2400,
      student: { studentId: "64-10004", user: { fullName: "Test Student" } },
      advisor: { fullName: "Test Advisor" }, term: { season: "Winter", academicYear: "2026/2027" },
      responseNote: "Approved for graduation", eligibilityChecks: { isOnProbation: false, standardAllowance: 30, eligible: true },
      courses: [{ course: { code: "CSEN101", name: "Test Course" }, courseCategory: "new", hours: 3, pricePerHour: 800, subtotal: 2400 }] };
    const cell = renderToStaticMarkup(React.createElement(ExtraHoursPaymentStatus, { request, role: "advisor" }));
    assert.match(cell, /Paid/);
    assert.match(cell, /No payment due/);
    assert.doesNotMatch(cell, /Pay Now/);
    const html = renderToStaticMarkup(React.createElement(ExtraHoursRequestOverview, { request, role: "advisor" }));
    for (const content of ["Coordinator decision", "Payment status", "Immediate payment", "No further payment", "CSEN101", "2,400.00", "Eligibility at submission", "Approved for graduation"]) assert.ok(html.includes(content), content);
    assert.doesNotMatch(html, /Pay Now|<details[^>]*open/);
    const pending = renderToStaticMarkup(React.createElement(ExtraHoursRequestOverview, { request: { ...request, requestStatus: "Pending", settlementStatus: "Pending", settlementOption: "None" }, role: "coordinator" }));
    assert.match(pending, /<details[^>]*open/);
    assert.match(pending, /Not due yet/);
  } finally { await server.close(); }
});
