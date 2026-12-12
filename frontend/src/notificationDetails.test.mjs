import test from "node:test";
import assert from "node:assert/strict";
import { loadNotificationDetails, notificationSummary } from "./notificationDetails.js";

test('appointment notification details show the saved meeting timezone and cancellation reason', async () => {
  const fields = new Map(await loadNotificationDetails({ relatedEntityType: 'AdvisingAppointment', relatedEntityId: 'meeting-1' }, {
    api: async path => {
      assert.equal(path, '/advising-appointments/meeting-1');
      return { appointment: { studentName: 'Student', studentId: '99-10001', advisorName: 'Advisor',
        startsAt: '2090-01-02T07:00Z', endsAt: '2090-01-02T07:20Z', timeZone: 'Africa/Cairo',
        reason: 'Course choices', status: 'Cancelled', cancellationReason: 'Department meeting' } };
    },
  }));
  assert.equal(fields.get('Timezone'), 'Africa/Cairo');
  assert.equal(fields.get('Current status'), 'Cancelled');
  assert.equal(fields.get('Cancellation reason'), 'Department meeting');
  assert.match(fields.get('Starts'), /09:00/);
});

test("the feed summarizes the message instead of repeating the full dialog", () => {
  const message = "The advising deadline is tomorrow. Five schedules are still open across four advisors.";
  assert.equal(notificationSummary(message), "The advising deadline is tomorrow.");
  assert.ok(notificationSummary("A very long message ".repeat(30)).length <= 150);
  assert.equal(notificationSummary("First line\nsecond line"), "First line second line");
});

test("deadline details load the actual term and distinguish current status from the old message", async () => {
  const fields = await loadNotificationDetails({ relatedEntityType: "AcademicTerm", relatedEntityId: "term-1" }, {
    role: "coordinator", api: async path => {
      assert.equal(path, "/terms/term-1");
      return { term: { season: "Winter", academicYear: "2026/2027", advisingDeadline: "2020-11-15T21:59:00Z", isActive: true } };
    },
  });
  assert.equal(new Map(fields).get("Academic term"), "Winter 2026/2027");
  assert.equal(new Map(fields).get("Deadline status now"), "Passed");
  assert.match(new Map(fields).get("Next step"), /assigned advisors/);
});

test("extra-hours details include the authorized request's itemized courses, cost and decision", async () => {
  const fields = await loadNotificationDetails({ relatedEntityType: "ExtraHoursRequest", relatedEntityId: "request-1" }, {
    role: "coordinator", api: async path => {
      assert.equal(path, "/workflow-requests/extra-hours/request/request-1");
      return { request: { student: { studentId: "64-10005", user: { fullName: "Test Student" } }, advisor: { fullName: "Test Advisor" },
        requestedHours: 2, totalCost: 1600, requestStatus: "Approved", responseNote: "Approved after review",
        courses: [{ course: { code: "CSEN401", name: "Computer Science" }, hours: 2 }] } };
    },
  });
  const values = new Map(fields);
  assert.equal(values.get("Total cost"), "EGP 1,600");
  assert.match(values.get("Requested courses"), /CSEN401.*2 hours/);
  assert.equal(values.get("Response note"), "Approved after review");
  assert.equal(values.get("Current status"), "Approved");
});

test("legacy and sample notifications do not request nonexistent related records", async () => {
  const ctx = { api: () => { throw Error("Unexpected request"); } };
  assert.deepEqual(await loadNotificationDetails({}, ctx), []);
  assert.deepEqual(await loadNotificationDetails({ relatedEntityId: "id" }, { ...ctx, demo: {} }), []);
  assert.deepEqual(await loadNotificationDetails({ relatedEntityType: "Unknown", relatedEntityId: "id" }, ctx), []);
  assert.deepEqual(await loadNotificationDetails({ relatedEntityType: "MandatoryRemovalRequest", relatedEntityId: "id" }, { ...ctx, role: "advisor" }), []);
});

test("related record failures are reported instead of inventing details", async () => {
  await assert.rejects(loadNotificationDetails({ relatedEntityType: "AcademicTerm", relatedEntityId: "missing" }, {
    api: async () => { throw Error("Term not found"); },
  }), /Term not found/);
});

test("a title like Mr. or Dr. does not end the summary sentence", () => {
  assert.equal(
    notificationSummary("Mr. Hany Fouad will support you. Book a meeting from Advising appointments."),
    "Mr. Hany Fouad will support you.",
  );
  assert.equal(notificationSummary("Dr. Sara offered you support. Open Back on Track."), "Dr. Sara offered you support.");
  assert.equal(notificationSummary("Plain first sentence. Second."), "Plain first sentence.");
});
