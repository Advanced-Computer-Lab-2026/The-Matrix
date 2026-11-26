import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("staff financial actions distinguish cancelling a request from reversing its charge", async t => {
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
  try {
    const { FinancialRecordActions } = await server.ssrLoadModule("/src/FinancialRecordActions.jsx");
    const render = record => renderToStaticMarkup(React.createElement(FinancialRecordActions, { record, onAction() {} }));
    const record = { status: "Paid", amount: 2400, canCancelRequest: true, canReverse: false,
      extraHoursRequest: { requestStatus: "Approved" } };
    const button = (html, label) => {
      const result = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].find(match => match[2].includes(label));
      assert.ok(result, `${label} is discoverable as its own button`);
      return result[1];
    };

    await t.test("an approved paid request starts with cancellation and lists refund as the next step", () => {
      const html = render(record);
      assert.doesNotMatch(button(html, "Cancel request"), /disabled/);
      assert.match(html, /Refund to wallet/);
      assert.match(html, /After step 1/);
      assert.ok(html.indexOf("Cancel extra-hours request") < html.indexOf("Refund to wallet"));
      assert.equal((html.match(/<button\b/g) || []).length, 1);
      assert.doesNotMatch(html, /Manage this record|financial-action-card|<input|<textarea/);
    });
    await t.test("after request cancellation the refund is enabled and cannot cancel the request again", () => {
      const html = render({ ...record, canCancelRequest: false, canReverse: true,
        extraHoursRequest: { requestStatus: "Cancelled" } });
      assert.doesNotMatch(button(html, "Refund payment"), /disabled/);
      assert.match(html, /Request cancelled/);
      assert.match(html, /is-complete/);
      assert.doesNotMatch(html, /Cancel request<\/button>/);
      assert.equal((html.match(/<button\b/g) || []).length, 1);
    });
    await t.test("deferred charges use charge cancellation language throughout", () => {
      const html = render({ ...record, status: "Deferred" });
      assert.doesNotMatch(button(html, "Cancel request"), /disabled/);
      assert.match(html, /Remove installment charge/);
      assert.match(html, /After step 1/);
      assert.doesNotMatch(html, /Refund to wallet|Refund the payment/);
      assert.equal((html.match(/<button\b/g) || []).length, 1);
      const ready = render({ ...record, status: "Deferred", canCancelRequest: false, canReverse: true,
        extraHoursRequest: { requestStatus: "Cancelled" } });
      assert.doesNotMatch(button(ready, "Remove charge"), /disabled/);
      assert.doesNotMatch(ready, /Cancel request<\/button>/);
    });
    await t.test("a duplicate charge can be refunded without offering cancellation of its valid request", () => {
      const html = render({ ...record, reversalRequired: true, canReverse: true, canCancelRequest: false });
      assert.doesNotMatch(button(html, "Refund to wallet"), /disabled/);
      assert.doesNotMatch(html, /Cancel request<\/button>|Cancellation steps/);
      assert.equal((html.match(/<button\b/g) || []).length, 1);
    });
    await t.test("processed schedules show a single explanation without unusable actions", () => {
      const html = render({ ...record, canCancelRequest: false,
        reversalBlockedReason: "The requested courses have been applied to a processed schedule." });
      assert.doesNotMatch(html, /<button|financial-action-steps|financial-action-card/);
      assert.match(html, /applied to a processed schedule/);
    });
    await t.test("completed refunds and charge cancellations show the outcome with no repeat action", () => {
      for (const status of ["Refunded", "Cancelled"]) {
        const html = render({ ...record, status, canCancelRequest: false });
        assert.equal(html, "");
      }
    });
    await t.test("unavailable records do not show a misleading cancellation flow", () => {
      const html = render({ ...record, canCancelRequest: false });
      assert.match(html, /No actions available for this record/);
      assert.doesNotMatch(html, /<button|<ol|financial-action-card/);
    });
  } finally {
    await server.close();
  }
});
