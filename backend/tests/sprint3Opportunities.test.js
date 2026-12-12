const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeEligibility, evaluateEligibility } = require("../services/jobEligibility");
const { startOfToday, buildJobFields } = require("../controllers/jobController");
const { checkTimetable } = require("../services/jobSchedule");
const { calendarFile, appointmentEvent, applicationEvent, officeHourEvents } = require("../services/personalCalendar");
const { wallTime } = require("../services/appointmentTimes");

test("eligibility uses the best valid completed grade and exact GUC thresholds", () => {
    const criteria = normalizeEligibility({ maxCourseGrade: "1.7", maxGpa: "2.5", minSemester: "6" });
    const student = { gpa: 2.5, currentSemester: 6 };
    assert.equal(evaluateEligibility(criteria, student, [{ grade: "2.0" }, { grade: "1.7" }]).status, "eligible");
    assert.equal(evaluateEligibility(criteria, { ...student, gpa: 2.51 }, [{ grade: "1.7" }]).status, "ineligible");
    assert.equal(evaluateEligibility(criteria, student, [{ grade: "" }, { grade: null }, { grade: "letter" }]).status, "unknown");
    assert.equal(evaluateEligibility(criteria, { ...student, gpa: 0 }, [{ grade: "1.7" }]).status, "unknown");
    assert.equal(evaluateEligibility(criteria, student, []).status, "ineligible");
    assert.equal(evaluateEligibility({}, null).status, "eligible");
    assert.throws(() => normalizeEligibility({ minSemester: 5.5 }), { status: 400 });
    assert.throws(() => normalizeEligibility({ maxGpa: true }), { status: 400 });
    assert.throws(() => normalizeEligibility({ maxCourseGrade: 4.1 }), { status: 400 });
    assert.throws(() => normalizeEligibility({ completedCourse: "false" }), { status: 400 });
});

test("deadline days and session times use Cairo, including daylight saving", () => {
    assert.equal(startOfToday(new Date("2026-07-01T21:05:00Z")).toISOString(), "2026-07-02T00:00:00.000Z");
    const fields = buildJobFields({ type: "event_usher", eligibility: { maxGpa: 1 },
        session: { start: "2090-07-03T10:00", end: "2090-07-03T10:30", location: " Campus " } });
    assert.deepEqual(fields.eligibility, {});
    assert.equal(fields.session.startsAt.toISOString(), "2090-07-03T07:00:00.000Z");
    assert.equal(fields.session.location, "Campus");
    assert.throws(() => buildJobFields({ type: "junior_ta",
        session: { start: "2026-04-24T00:20", end: "2026-04-24T02:00" } }), { status: 400 });
    assert.throws(() => buildJobFields({ type: "junior_ta",
        session: { start: "2090-07-03T10:00", end: "2090-07-03T09:00" } }), { status: 400 });
    assert.throws(() => buildJobFields({ type: "junior_ta", deadline: "2090-02-30" }), { status: 400 });
});

test("timetable detects strict overlaps and distinguishes unknown from clear", () => {
    const zone = "Africa/Cairo";
    const timetable = { from: "2090-01-01", to: "2090-01-12", zone, courses: [{
        courseCode: "CS123", slots: [{ day: "Monday", startTime: "08:15", endTime: "09:45" }],
    }] };
    const interval = (start, end, day = "2090-01-02") => ({
        startsAt: wallTime(day, start, zone), endsAt: wallTime(day, end, zone),
    });
    assert.deepEqual(checkTimetable(timetable, interval("09:30", "10:00")), { status: "conflict", courses: ["CS123"] });
    assert.equal(checkTimetable(timetable, interval("09:45", "10:00")).status, "clear");
    assert.equal(checkTimetable(timetable, interval("09:30", "10:00", "2090-01-20")).status, "unknown");
    assert.equal(checkTimetable({ ...timetable, incomplete: true }, interval("09:45", "10:00")).status, "unknown");
    assert.equal(checkTimetable(null, interval("09:30", "10:00")).status, "unknown");
});

test("calendar exports UTC and folds UTF-8 without revealing private appointment fields", () => {
    const input = { _id: "meeting", startsAt: new Date("2030-07-01T07:00Z"), endsAt: new Date("2030-07-01T07:30Z"),
        updatedAt: new Date("2030-06-01T08:00Z"), location: "س".repeat(70) + ", C5;\r\nINJECTED:TRUE",
        reason: "private reason", cancellationReason: "private cancellation", studentId: "private id", studentName: "private name",
        status: "Confirmed" };
    const ics = calendarFile([appointmentEvent(input)]);
    const unfolded = ics.replace(/\r\n /g, "");
    assert.match(unfolded, /UID:appointment-meeting@linear/);
    assert.match(unfolded, /DTSTART:20300701T070000Z/);
    assert.ok(unfolded.includes("\\, C5\\;\\nINJECTED:TRUE"));
    assert.ok(!ics.includes("\r\nINJECTED"));
    assert.ok(!ics.includes("private"));
    assert.ok(ics.split("\r\n").every(line => Buffer.byteLength(line) <= 75));
    assert.equal(calendarFile([appointmentEvent({ ...input, status: "Cancelled" })]).includes("STATUS:CANCELLED"), true);
});

test("calendar keeps one interview UID on reschedule and honours office hour exceptions", () => {
    const application = { _id: "application", status: "Interview scheduled",
        job: { title: "Junior TA" }, interview: { at: new Date("2090-01-02T07:00Z"), location: "Campus" },
        decisionNote: "private note", interviewConflict: { courses: ["private course"] } };
    const event = applicationEvent(application, "interview");
    const revised = applicationEvent({ ...application, status: "Withdrawn", interview: { at: new Date("2090-01-04T07:00Z") } }, "interview");
    assert.equal(event.uid, revised.uid);
    assert.equal(revised.cancelled, true);
    assert.ok(!calendarFile([event]).includes("private"));
    assert.equal(applicationEvent(application, "session"), null);
    const calendar = { blockedDates: ["2090-01-02"], hours: [{
        _id: "hours", day: 1, startDate: "2090-01-02", endDate: "2090-01-09", startTime: "09:00", endTime: "10:00", timeZone: "Africa/Cairo",
    }] };
    assert.deepEqual(officeHourEvents(calendar, new Date("2089-12-30")).map(item => item.uid), ["office-hours-hours-2090-01-09@linear"]);
});
