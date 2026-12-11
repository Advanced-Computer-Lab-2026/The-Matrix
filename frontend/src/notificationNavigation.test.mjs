import test from "node:test";
import assert from "node:assert/strict";
import { notificationDestination } from "./notificationNavigation.js";

test('appointment notifications open the meeting workspace only for students and advisors', () => {
  for (const role of ['normal_student', 'advising_student', 'advisor']) {
    assert.equal(notificationDestination({ type: 'advising_appointment_cancelled' }, role), 'appointments');
    assert.equal(notificationDestination({ relatedEntityType: 'AdvisingAppointment' }, role), 'appointments');
  }
  assert.equal(notificationDestination({ type: 'advising_appointment_confirmed' }, 'coordinator'), null);
});

test("schedule review takes Hana to her schedule, while slot decisions go to requests", () => {
  assert.equal(notificationDestination({ type: "schedule_ready_for_review", relatedEntityType: "Schedule" }, "advising_student"), "schedule");
  assert.equal(notificationDestination({ type: "slot_change_decided", relatedEntityType: "SlotChangeRequest" }, "advising_student"), "slot-changes");
});

test("destinations follow the recipient role for plans, payments and assignments", () => {
  for (const role of ["advisor", "coordinator"]) {
    assert.equal(notificationDestination({ type: "graduation_plan_submitted" }, role), "graduation-plans");
    assert.equal(notificationDestination({ type: "advisor_assigned" }, role), "students");
  }
  assert.equal(notificationDestination({ type: "graduation_plan_decided" }, "advising_student"), "graduation-plan");
  assert.equal(notificationDestination({ type: "payment_failed" }, "advising_student"), "payments");
  assert.equal(notificationDestination({ type: "swap_available" }, "normal_student"), "swaps");
});

test("older related records route without trusting arbitrary notification URLs", () => {
  assert.equal(notificationDestination({ relatedEntityType: "ExtraHoursRequest" }, "coordinator"), "extra-hours");
  assert.equal(notificationDestination({ relatedEntityType: "ExitExamRequest" }, "advisor"), "exit-exams");
  assert.equal(notificationDestination({ type: "unknown", url: "https://untrusted.example" }, "advisor"), null);
  assert.equal(notificationDestination(null, "advisor"), null);
});

test("Back on Track notifications open the right page for each role", () => {
  const offer = { type: "support_offered", relatedEntityType: "SupportOffer" };
  const assigned = { type: "support_advisor_assigned", relatedEntityType: "SupportCase" };
  assert.equal(notificationDestination(offer, "normal_student"), "back-on-track");
  assert.equal(notificationDestination(assigned, "advising_student"), "back-on-track");
  assert.equal(notificationDestination(assigned, "advisor"), "back-on-track-cases");
  assert.equal(notificationDestination({ type: "student_grades_dropped", relatedEntityType: "SupportCase" }, "advisor"), "back-on-track-cases");
  assert.equal(notificationDestination({ type: "support_response", relatedEntityType: "SupportOffer" }, "advisor"), "students");
  assert.equal(notificationDestination(assigned, "administrator"), "back-on-track-admin");
});
