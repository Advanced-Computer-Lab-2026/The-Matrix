import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("Draft timetable group selection and safeguards", async t => {
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
  try {
    const { DraftTimetable, changeDraftTeachingGroup, draftSessionConflicts } = await server.ssrLoadModule("/src/DraftTimetable.jsx");
    const { DraftCourseList, draftCourseAdditionIssue } = await server.ssrLoadModule("/src/advising.jsx");
    const { Calendar } = await server.ssrLoadModule("/src/students.jsx");
    const slot = (id, extra = {}) => ({ _id: id, type: "lecture", groupNumber: "1", day: "Saturday", startTime: "08:00", endTime: "08:45", room: "C1", remainingCapacity: 4, ...extra });
    const slots = [slot("l1"), slot("l2", { day: "Monday" }), slot("l3", { groupNumber: "2" }), slot("t1", { type: "tutorial" })];
    const item = { offering: "o1", selectedSlots: ["l3", "t1", "legacy"] };
    await t.test("selects a whole group, replaces only its component, and allows clearing it", () => {
      const changed = changeDraftTeachingGroup(item, slots, slots[0]);
      assert.deepEqual(changed.selectedSlots, ["t1", "legacy", "l1", "l2"]);
      assert.deepEqual(changeDraftTeachingGroup(changed, slots, slots[1]).selectedSlots, ["t1", "legacy"]);
      assert.deepEqual(item.selectedSlots, ["l3", "t1", "legacy"]);
      assert.deepEqual(changeDraftTeachingGroup({ ...item, selectedSlots: ["l1"] }, slots, slots[0]).selectedSlots, ["l1", "l2"]);
      assert.deepEqual(changeDraftTeachingGroup({ ...item, selectedSlots: ["l1", "t1"] }, slots, slots[0], true).selectedSlots, ["t1"]);
    });
    await t.test("finds partial overlaps, while adjacent sessions and different days do not clash", () => {
      const a = { slot: slot("a") };
      assert.equal(draftSessionConflicts([a, { slot: slot("b", { startTime: "08:30", endTime: "09:00" }) }]).length, 1);
      assert.equal(draftSessionConflicts([a, { slot: slot("b", { startTime: "08:45", endTime: "09:30" }) }]).length, 0);
      assert.equal(draftSessionConflicts([a, { slot: slot("b", { day: "Sunday" }) }]).length, 0);
    });
    const offering = { _id: "o1", course: { _id: "c1", code: "CHEMP102", name: "Chemistry", creditHours: 2 }, slots: [slot("full", { remainingCapacity: 0 }), slot("open", { groupNumber: "2" })] };
    const props = { courses: [{ offering: "o1", selectedSlots: [] }], offerings: [offering], selected: [offering], mandatoryIds: new Set(["c1"]), editable: true, onChange() {}, renderAction: () => "Removal action" };
    const render = extra => renderToStaticMarkup(React.createElement(DraftTimetable, { ...props, ...extra }));
    await t.test("renders accessible weekly choices and blocks full or unsettled groups", () => {
      const html = render();
      assert.match(html, /Teaching group weekly timetable/);
      assert.match(html, /scope="row">Saturday/);
      assert.match(html, /scope="col"><strong>Slot 1<\/strong>/);
      assert.match(html, /disabled=""[^>]*aria-label="CHEMP102, Lecture, Group 1/);
      assert.match(html, /Group full/);
      assert.match(html, /Mandatory/);
      assert.match(render({ project: true }), /Settlement required/);
      assert.match(render({ project: true }), /aria-pressed="false" aria-disabled="true"/);
      assert.doesNotMatch(render({ project: true }), /aria-pressed="false" disabled/);
      assert.match(render({ courses: [{ offering: "o1", selectedSlots: ["full"] }] }), /aria-pressed="true"[^>]*aria-label="CHEMP102, Lecture, Group 1/);
      assert.doesNotMatch(render({ courses: [{ offering: "o1", selectedSlots: ["full"] }] }), /aria-pressed="true" disabled/);
      assert.match(render({ busy: true }), /aria-pressed="false" disabled/);
      assert.match(render({ editable: false }), /aria-pressed="false" disabled/);
    });
    await t.test("preserves unavailable offerings and shows courses awaiting groups", () => {
      assert.match(render({ offerings: [] }), /Saved selections are preserved/);
      assert.match(render({ offerings: [{ ...offering, slots: [] }] }), /Teaching groups are not available yet/);
      assert.match(render({ offerings: [{ ...offering, slots: [slot("bad", { day: "TBC" })] }] }), /Sessions awaiting a confirmed day or time/);
      assert.match(render({ courses: [] }), /No courses selected yet/);
    });
    await t.test("course list disables additions above the allowance and re-enables them after removing hours", () => {
      const make = (id, hours) => ({ _id: id, course: { _id: "c-" + id, code: id, name: "Course " + id, creditHours: hours }, eligibilityIssues: [], slots: [] });
      const chosen = make("CHOSEN", 8), fits = make("FITS", 2), exceeds = make("EXCEEDS", 3);
      const data = { offerings: [chosen, fits, exceeds], allowance: { allowed: 10, maximumApprovedTotal: 10 }, mandatoryCourses: [] };
      const courses = [{ offering: "CHOSEN", selectedSlots: [] }];
      assert.equal(draftCourseAdditionIssue(fits, courses, data, false), "");
      assert.match(draftCourseAdditionIssue(exceeds, courses, data, false), /Not enough available credit hours/);
      assert.equal(draftCourseAdditionIssue(exceeds, [], data, false), "");
      // Requirement 63: an unselected mandatory course blocks other courses only when it can be taken this term.
      const withMandatory = available => ({ ...data, mandatoryCourses: [{ _id: "c-MISSING", code: "MISSING", availableThisTerm: available }] });
      assert.match(draftCourseAdditionIssue(fits, courses, withMandatory(true), false), /mandatory courses offered this term/);
      assert.equal(draftCourseAdditionIssue(fits, courses, withMandatory(false), false), "");
      const renderList = items => renderToStaticMarkup(React.createElement(DraftCourseList, { offerings: data.offerings, courses: items,
        selected: items.map(item => data.offerings.find(o => o._id === item.offering)), data, editable: true, onAdd() {}, onRemove() {} }));
      let html = renderList(courses);
      assert.match(html, /<input(?=[^>]*disabled)(?=[^>]*aria-label="Add EXCEEDS)[^>]*>/);
      assert.doesNotMatch(html, /<input(?=[^>]*disabled)(?=[^>]*aria-label="Add FITS)[^>]*>/);
      assert.match(html, /draft-course-option[^\"]*is-disabled/);
      html = renderList([...courses, { offering: "FITS", selectedSlots: [] }]);
      assert.doesNotMatch(html, /<input(?=[^>]*disabled)(?=[^>]*aria-label="Remove CHOSEN)[^>]*>/);
      assert.doesNotMatch(renderList([]), /<input(?=[^>]*disabled)(?=[^>]*aria-label="Add EXCEEDS)[^>]*>/);
    });
    await t.test("puts days on the left and slots across the top in draft and calendar", () => {
      const saturday = slot("s", { endTime: "09:30" });
      const thursday = slot("th", { day: "Thursday", startTime: "15:45", endTime: "17:15", room: "H5" });
      const timetable = render({ offerings: [{ ...offering, slots: [saturday, thursday] }] });
      const calendar = renderToStaticMarkup(React.createElement(Calendar, {
        courses: [{ courseCode: "CHEMP102", slots: [saturday, thursday] }],
      }));
      for (const html of [timetable, calendar]) {
        assert.match(html, /class="schedule-grid"/);
        assert.deepEqual([...html.matchAll(/scope="row">([A-Za-z]+)/g)].map(match => match[1]),
          ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"]);
        const columnHeaders = [...html.matchAll(/<th scope="col">(.+?)<\/th>/g)].map(match => match[1]);
        assert.deepEqual(columnHeaders, [
          "Day",
          "<strong>Slot 1</strong><span>08:15–09:45</span>",
          "<strong>Slot 2</strong><span>10:00–11:30</span>",
          "<strong>Slot 3</strong><span>11:45–13:15</span>",
          "<strong>Slot 4</strong><span>13:45–15:15</span>",
          "<strong>Slot 5</strong><span>15:45–17:15</span>",
        ]);
        const rows = [...html.matchAll(/<tr>(<th scope="row">.+?)<\/tr>/gs)];
        const slotsIn = row => [...row[1].matchAll(/<td>(.+?)<\/td>/gs)].map(match => match[1]);
        assert.match(slotsIn(rows[0])[0], /CHEMP102/);
        assert.match(slotsIn(rows[5])[4], /H5/);
        assert.doesNotMatch(html, /Friday|draft-week-break|calendar-break/);
      }
      assert.match(calendar, /scope="row">Sunday<small>Day off<\/small>/);
    });
    await t.test("mandatory course checkboxes support deselecting and reselecting while removal approval remains accessible", () => {
      const mandatory = { ...offering, eligibilityIssues: [], mandatory: true };
      const data = { offerings: [mandatory], allowance: { allowed: 26, maximumApprovedTotal: 26 }, mandatoryCourses: [mandatory.course] };
      const renderList = checked => renderToStaticMarkup(React.createElement(DraftCourseList, {
        offerings: data.offerings, courses: checked ? [{ offering: mandatory._id, selectedSlots: ["full"] }] : [], selected: checked ? [mandatory] : [],
        data, editable: true, onAdd() {}, onRemove() {}, renderAction: () => "Request removal",
      }));
      for (const checked of [true, false, true]) {
        const html = renderList(checked);
        assert.doesNotMatch(html, /<input(?=[^>]*disabled)(?=[^>]*aria-label="(?:Add|Remove) CHEMP102)[^>]*>/);
        assert.match(html, /Request removal/);
      }
      assert.match(renderList(false), /Mandatory · select before saving/);
    });
  } finally { await server.close(); }
});
