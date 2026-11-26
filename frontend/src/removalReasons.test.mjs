import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("removal form displays supported reasons and identifies the actual restricted partner", async () => {
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
  try {
    const { MandatoryRemovalForm } = await server.ssrLoadModule("/src/advising.jsx");
    const render = course => renderToStaticMarkup(React.createElement(MandatoryRemovalForm, { course, onSubmit() {}, onCancel() {} }));
    const course = { _id: "m", code: "ELCT301", name: "Electric Circuits I", removalCases: ["restricted_pair"],
      restrictedPairs: [{ _id: "n", code: "ELCT401", name: "Electric Circuits II" }] };
    const html = render(course);
    assert.match(html, /option value="restricted_pair"/);
    assert.match(html, /ELCT401 \(Electric Circuits II\)/);
    assert.doesNotMatch(html, /option value="deferral_hours"|option value="second_makeup"|option value="first_makeup"/);
    const empty = render({ ...course, removalCases: [], restrictedPairs: [] });
    assert.match(empty, /No removal reason currently applies/);
    assert.doesNotMatch(empty, /option value="restricted_pair"/);
    const missing = render({ _id: "m", code: "ELCT301", name: "Electric Circuits I" });
    assert.doesNotMatch(missing, /option value="restricted_pair"/);
    assert.match(missing, /Removal eligibility is unavailable/);
    const inconsistent = render({ ...course, restrictedPairs: [] });
    assert.doesNotMatch(inconsistent, /option value="restricted_pair"/);
    assert.match(inconsistent, /No removal reason currently applies/);
    const makeupCourse = { _id: "m", code: "CSEN601", name: "Course", removalCases: ["first_makeup", "second_makeup"] };
    for (const count of [0, 1, 2]) {
      const view = renderToStaticMarkup(React.createElement(MandatoryRemovalForm, {
        course: makeupCourse, secondMakeupCount: count, onSubmit() {}, onCancel() {}
      }));
      assert.match(view, /option value="first_makeup"/);
      if (count < 2) assert.match(view, /option value="second_makeup"/);
      else assert.doesNotMatch(view, /option value="second_makeup"/);
      assert.match(view, /Choose a reason for removal\. The Coordinator must approve the request/);
      assert.doesNotMatch(view, /First Makeup has no subject-count limit|subjects pending or approved|No restricted course pair applies/);
    }
    for (const course of [{ ...makeupCourse, removalCases: [] }, { ...makeupCourse, removalCases: ["first_makeup"] }]) {
      assert.doesNotMatch(render(course), /option value="second_makeup"/);
    }
    for (const message of [
      "You are not eligible for Second Makeup because you failed more than two courses in First Makeup.",
      "Second Makeup eligibility is unavailable until all First Makeup results are complete."
    ]) {
      const view = render({ ...makeupCourse, removalCases: [], secondMakeupEligibility: { eligible: false, message } });
      assert.ok(!view.includes(message));
      assert.doesNotMatch(view, /option value="second_makeup"/);
    }
  } finally { await server.close(); }
});
