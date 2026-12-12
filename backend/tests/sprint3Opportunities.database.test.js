const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

test("Campus Opportunities and personal calendar over HTTP and MongoDB", {
    skip: process.env.MATRIX_OPPORTUNITIES_DB_TEST !== "1", timeout: 180_000,
}, async t => {
    const { MongoMemoryReplSet } = require("mongodb-memory-server");
    const mongoose = require("mongoose");
    const express = require("express");
    const jwt = require("jsonwebtoken");
    const User = require("../models/User");
    const Student = require("../models/Student");
    const Course = require("../models/Course");
    const CourseOffering = require("../models/CourseOffering");
    const AcademicTerm = require("../models/AcademicTerm");
    const AcademicRecord = require("../models/AcademicRecord");
    const Schedule = require("../models/Schedule");
    const SavedJob = require("../models/SavedJob");
    const JobApplication = require("../models/JobApplication");
    const JobPosting = require("../models/JobPosting");
    const CampusEvent = require("../models/CampusEvent");
    const Notification = require("../models/Notification");
    const Subscription = require("../models/PersonalCalendarSubscription");
    const { runSavedJobReminders } = require("../services/jobReminders");
    const app = express();
    app.use(express.json());
    app.use("/api/jobs", require("../routes/jobRoutes"));
    app.use("/api/personal-calendar", require("../routes/personalCalendarRoutes"));
    app.use("/api/advising-appointments", require("../routes/appointmentRoutes"));
    app.use("/api/events", require("../routes/eventRoutes"));
    process.env.JWT_SECRET = randomUUID();
    process.env.UNIVERSITY_TIMEZONE = "Africa/Cairo";
    process.env.FRONTEND_URL = "https://portal.example.invalid";

    const database = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    t.after(async () => { await mongoose.disconnect(); await database.stop(); });
    await mongoose.connect(database.getUri(), { dbName: "sprint3" });
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    const server = await new Promise(resolve => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}`;
    const users = {};
    for (const [name, role] of Object.entries({ staff: "administrator", coordinator: "coordinator", advisor: "advisor",
        otherAdvisor: "advisor", student: "normal_student", other: "advising_student" })) {
        users[name] = await User.create({ fullName: `Test ${name}`, email: `${name}@example.invalid`, password: randomUUID(), role,
            isInAdvisingSystem: role === "advisor" });
    }
    const tokens = Object.fromEntries(Object.entries(users).map(([name, user]) => [
        name, jwt.sign({ id: user._id, jti: randomUUID() }, process.env.JWT_SECRET),
    ]));
    async function call(who, method, path, body) {
        const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json",
            ...(who ? { Authorization: `Bearer ${tokens[who]}` } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}) });
        const content = response.headers.get("content-type") || "";
        return { status: response.status, headers: response.headers, body: content.includes("json") ? await response.json() : await response.text() };
    }
    const jobs = (who, method = "GET", path = "", body) => call(who, method, "/api/jobs" + path, body);
    const calendar = (who, method, path, body) => call(who, method, "/api/personal-calendar" + path, body);
    const appointments = (who, method, path, body) => call(who, method, "/api/advising-appointments" + path, body);

    const [student, other] = await Student.create(["student", "other"].map((name, index) => ({
        user: users[name]._id, studentId: `99-9990${index}`, studentType: index ? "advising" : "normal",
        major: "CSEN", currentSemester: 6, studyGroup: 1, gpa: index ? 2.8 : 2.2,
        academicStanding: "Good Academic Standing", assignedAdvisor: users.advisor._id,
        workflowStatus: index ? "Not Started" : "Schedule Assigned",
    })));
    const course = await Course.create({ code: "CS910", name: "Software Engineering", creditHours: 3,
        courseType: "core", majors: ["CSEN"], offeringSeasons: ["Winter"] });
    const term = await AcademicTerm.create({ academicYear: "2089/2090", season: "Winter", isActive: true,
        termStart: "2090-01-01", termEnd: "2090-02-28", teachingStart: "2090-01-01", teachingEnd: "2090-02-26",
        advisingDeadline: "2090-01-02", swapDeadline: "2090-01-03" });
    const offering = await CourseOffering.create({ course: course._id, term: term._id, slots: [
        { type: "tutorial", groupNumber: "1", day: "Monday", startTime: "08:15", endTime: "09:45", room: "C3.201", maximumCapacity: 25 },
    ] });
    await Schedule.create({ student: student._id, term: term._id, scheduleType: "standard", status: "Processed", createdBy: users.staff._id,
        courses: [{ course: course._id, offering: offering._id, selectedSlots: [offering.slots[0]._id] }] });
    await AcademicRecord.create({ student: student._id, course: course._id, term: term._id, status: "completed", grade: "1.7" });
    await AcademicRecord.create({ student: other._id, course: course._id, term: term._id, status: "failed", grade: "1.0" });
    const ta = { type: "junior_ta", title: "Junior TA", description: "Support tutorials.", course: String(course._id),
        deadline: "2090-01-02", eligibility: { maxCourseGrade: 2, maxGpa: 2.5, minSemester: 6 },
        session: { start: "2090-01-02T09:30", end: "2090-01-02T10:15", location: "C5.102" } };
    const answers = { answers: { motivation: "I enjoy helping students." } };
    const questions = { questions: [{ id: "motivation", label: "Why are you applying?", type: "text", required: true }] };
    assert.equal((await jobs("staff", "PUT", "/questions/junior_ta", questions)).status, 200);
    const posted = await jobs("staff", "POST", "", ta);
    assert.equal(posted.status, 201, JSON.stringify(posted.body));
    const job = posted.body.job._id;
    let application, studentFeed;

    await t.test("role permissions, academic eligibility, academic privacy and authoritative denial", async () => {
        assert.equal((await jobs(null)).status, 401);
        assert.equal((await jobs("student", "POST", "", ta)).status, 403);
        assert.equal((await jobs("staff", "POST", "", { ...ta, eligibility: { maxGpa: -1 } })).status, 400);
        const own = (await jobs("student")).body.jobs[0];
        assert.equal(own.eligibilityResult.status, "eligible");
        assert.deepEqual(own.scheduleCheck, { status: "conflict", courses: ["CS910"] });
        const denied = (await jobs("other")).body.jobs[0];
        assert.equal(denied.eligibilityResult.status, "ineligible");
        assert.equal(denied.scheduleCheck.status, "unknown");
        assert.equal(denied.createdBy, undefined);
        assert.equal((await jobs("other", "POST", `/${job}/apply`, answers)).status, 422);
        await AcademicRecord.create({ student: other._id, course: course._id, term: term._id, status: "completed",
            grade: null, attemptNumber: 2 });
        assert.equal((await jobs("other")).body.jobs[0].eligibilityResult.checks.find(item => item.key === "grade").status, "unknown");
    });

    await t.test("saved jobs persist, are idempotent and isolated, and deadline alerts deduplicate", async () => {
        const suffix = `/${job}/saved`;
        assert.equal((await jobs("advisor", "PUT", suffix)).status, 403);
        assert.equal((await jobs("student", "PUT", "/invalid/saved")).status, 400);
        const attempts = await Promise.all(Array.from({ length: 5 }, () => jobs("student", "PUT", suffix)));
        assert.ok(attempts.every(response => response.status === 200));
        assert.equal(await SavedJob.countDocuments({ job }), 1);
        assert.equal((await jobs("student", "GET", "/saved")).body.jobs[0]._id, job);
        assert.deepEqual((await jobs("other", "GET", "/saved")).body.jobs, []);
        assert.equal(await runSavedJobReminders(new Date("2090-01-01T08:00Z")), 1);
        assert.equal(await runSavedJobReminders(new Date("2090-01-02T08:00Z")), 0);
        assert.equal(await Notification.countDocuments({ recipient: users.student._id, type: "job_deadline_reminder" }), 1);
        assert.equal((await jobs("coordinator", "PATCH", `/${job}/status`, { status: "Closed" })).status, 200);
        assert.deepEqual((await jobs("student")).body.jobs, []);
        assert.equal((await jobs("student", "GET", "/saved")).body.jobs[0].openForApplications, false);
        assert.equal((await jobs("other", "PUT", suffix)).status, 404);
        assert.equal((await jobs("student", "DELETE", suffix)).status, 200);
        assert.equal((await jobs("student", "DELETE", suffix)).status, 200);
        assert.deepEqual((await jobs("student", "GET", "/saved")).body.jobs, []);
        assert.equal((await jobs("staff", "PATCH", `/${job}/status`, { status: "Open" })).status, 200);
    });

    await t.test("applications prevent duplicate saves and protect data across roles and accounts", async () => {
        const results = await Promise.all([jobs("student", "POST", `/${job}/apply`, answers),
            jobs("student", "POST", `/${job}/apply`, answers)]);
        assert.deepEqual(results.map(row => row.status).sort(), [201, 409]);
        application = results.find(row => row.status === 201).body.application._id;
        assert.equal(await JobApplication.countDocuments({ job }), 1);
        assert.equal((await jobs("other", "PATCH", `/applications/${application}/withdraw`)).status, 404);
        assert.equal((await jobs("student", "GET", `/${job}/applications`)).status, 403);
        assert.deepEqual((await jobs("other", "GET", "/my-applications")).body.applications, []);
        const checked = (await jobs("coordinator", "GET", `/${job}/applications`)).body.applications[0];
        assert.equal(checked.record.courseGrade, 1.7);
        assert.equal(checked.history[0].label, "Application submitted");
    });

    await t.test("application timeline, conflicting interviews, responses, rescheduling and export", async () => {
        const decision = `/applications/${application}/decision`;
        const response = `/applications/${application}/interview-response`;
        const target = `/interview/${application}`;
        assert.equal((await jobs("student", "PATCH", decision, { decision: "accept" })).status, 403);
        assert.equal((await jobs("coordinator", "PATCH", decision, { decision: "review" })).body.application.status, "Under review");
        const invitation = await jobs("coordinator", "PATCH", decision, {
            decision: "interview", interviewLocal: "2090-01-02T09:15", location: "C3.204", note: "Private staff note", duration: 35,
        });
        assert.equal(invitation.status, 200, JSON.stringify(invitation.body));
        const first = invitation.body.application.interview.at;
        assert.equal(first, "2090-01-02T07:15:00.000Z");
        const list = (await jobs("student", "GET", "/my-applications")).body.applications[0];
        assert.equal(list.interviewConflict.status, "conflict");
        assert.equal((await calendar("other", "GET", target)).status, 404);
        const event = (await calendar("student", "GET", target)).body.event;
        assert.equal(event.endsAt, "2090-01-02T07:50:00.000Z");
        const privateExport = await calendar("student", "GET", target + "?format=ics");
        assert.match(privateExport.headers.get("content-type"), /^text\/calendar/);
        assert.doesNotMatch(privateExport.body, /Private staff note|CS910/);
        const sub = await calendar("student", "POST", "/subscription", { officeHours: true });
        studentFeed = sub.body.path;
        assert.equal(sub.body.officeHours, false);
        assert.match((await call(null, "GET", studentFeed)).body, new RegExp(event.uid));
        assert.equal((await jobs("other", "PATCH", response, { response: "confirmed", interviewAt: first })).status, 404);
        assert.equal((await jobs("student", "PATCH", response, { response: "reschedule_requested", interviewAt: first })).status, 400);
        assert.equal((await jobs("student", "PATCH", response, { response: "reschedule_requested", interviewAt: first, note: "After class" })).status, 200);
        assert.equal(await Notification.countDocuments({ recipient: users.coordinator._id, relatedEntityId: job }), 1);
        const revised = await jobs("coordinator", "PATCH", decision, {
            decision: "interview", interviewLocal: "2090-01-02T10:00", location: "C3.205",
        });
        assert.equal(revised.body.application.interview.response, "pending");
        assert.equal((await jobs("student", "PATCH", response, { response: "confirmed", interviewAt: first })).status, 409);
        const latest = revised.body.application.interview.at;
        const updated = (await calendar("student", "GET", target)).body.event;
        assert.equal(updated.uid, event.uid);
        assert.ok(updated.sequence > event.sequence);
        assert.equal((await jobs("student", "PATCH", response, { response: "confirmed", interviewAt: latest })).status, 200);
        assert.equal((await jobs("student", "PATCH", response, { response: "confirmed", interviewAt: latest })).status, 409);
        const feed = (await call(null, "GET", studentFeed)).body;
        assert.equal(feed.split(event.uid).length, 2);
        assert.match(feed, /DTSTART:20900102T080000Z/);
        assert.doesNotMatch(feed, /DTSTART:20900102T071500Z/);
        assert.equal((await jobs("coordinator", "PATCH", decision, { decision: "accept", note: "See you at work" })).status, 200);
        assert.equal((await jobs("student", "PATCH", `/applications/${application}/withdraw`)).status, 409);
        assert.equal((await calendar("student", "GET", target)).status, 404);
        assert.equal((await calendar("student", "GET", `/session/${application}`)).body.event.title, "Work session: Junior TA");
        assert.equal((await call(null, "GET", studentFeed)).body.includes("STATUS:CANCELLED"), true);
        const history = (await jobs("student", "GET", "/my-applications")).body.applications[0].history.map(item => item.label);
        assert.deepEqual(history, ["Application submitted", "Application under review", "Interview scheduled",
            "Interview reschedule requested", "Interview rescheduled", "Interview confirmed", "Application accepted"]);
    });

    await t.test("event interoperability, archived opportunities, expiry and reapplication history", async () => {
        const usher = await JobPosting.create({ title: "Event team", type: "event_usher", description: "Welcome visitors.",
            eventName: "Campus fair", eventDate: "2090-01-09", eventLocation: "Main campus", deadline: "2090-01-07",
            createdBy: users.staff._id });
        const event = await CampusEvent.create({ title: "Campus fair", description: "Campus fair", location: "Main campus",
            organizer: "Campus life", startsAt: "2090-01-09T10:00Z", endsAt: "2090-01-09T11:00Z", createdBy: users.staff._id,
            status: "Draft", audience: "students", usherJob: usher._id });
        assert.equal((await jobs("student", "GET", `/${usher._id}/event`)).body.event, null);
        await CampusEvent.updateOne({ _id: event._id }, { $set: { status: "Published" } });
        assert.equal((await jobs("student", "GET", `/${usher._id}/event`)).body.event._id, String(event._id));
        const eventDetails = await call("student", "GET", `/api/events/${event._id}`);
        assert.equal(eventDetails.body.event.usherHiring.jobId, String(usher._id));
        const newer = await jobs("staff", "POST", "", { ...ta, title: "Second TA opening", eligibility: null, session: null });
        const path = `/${newer.body.job._id}/apply`;
        const applied = await jobs("other", "POST", path, answers);
        assert.equal(applied.status, 201);
        const id = applied.body.application._id;
        assert.equal((await jobs("other", "PATCH", `/applications/${id}/withdraw`)).status, 200);
        assert.equal((await jobs("other", "POST", path, answers)).body.application.history.length, 3);
        await JobPosting.updateOne({ _id: newer.body.job._id }, { $set: { deadline: "2000-01-01" } });
        assert.equal((await jobs("student", "POST", path, answers)).status, 409);
    });

    await t.test("appointment subscriptions isolate accounts, hide sensitive fields, handle cancellations and revoke links", async () => {
        const office = { day: 1, startDate: "2090-01-02", endDate: "2090-01-09",
            startTime: "10:00", endTime: "11:00", duration: 30, location: "C2.202" };
        assert.equal((await appointments("advisor", "POST", "/office-hours", office)).status, 201);
        const rows = await appointments("student", "GET", "/availability?from=2090-01-02&to=2090-01-02");
        const meeting = await appointments("student", "POST", "", { slotId: rows.body.slots[0]._id, reason: "Private academic notes" });
        assert.equal(meeting.status, 201, JSON.stringify(meeting.body));
        const id = meeting.body.appointment._id, path = `/appointment/${id}`;
        assert.equal((await calendar(null, "GET", path)).status, 401);
        assert.equal((await calendar("coordinator", "GET", path)).status, 403);
        assert.equal((await calendar("other", "GET", path)).status, 404);
        assert.equal((await calendar("otherAdvisor", "GET", path)).status, 404);
        const ownerEvent = (await calendar("advisor", "GET", path)).body.event;
        assert.equal(ownerEvent.uid, (await calendar("student", "GET", path)).body.event.uid);
        const exportResult = await calendar("student", "GET", path + "?format=ics");
        assert.match(exportResult.body, /DTSTART:20900102T080000Z/);
        assert.doesNotMatch(exportResult.body, /Private academic notes|Test student/);
        const advisor = await calendar("advisor", "POST", "/subscription", { officeHours: true });
        assert.equal(advisor.status, 201);
        const advisorPath = advisor.body.path;
        const advisorFeed = await call(null, "GET", advisorPath);
        assert.match(advisorFeed.body, /Advising office hours/);
        assert.match(advisorFeed.body, new RegExp(ownerEvent.uid));
        assert.doesNotMatch(advisorFeed.body, /Junior TA/);
        assert.match(advisorFeed.headers.get("cache-control"), /no-store/);
        assert.equal((await appointments("advisor", "PUT", "/exceptions/2090-01-09")).status, 200);
        assert.equal((await call(null, "GET", advisorPath)).body.includes("-2090-01-09@linear"), false);
        assert.equal((await appointments("advisor", "POST", `/${id}/cancel`, { reason: "Private cancellation reason" })).status, 200);
        const studentCalendar = await call(null, "GET", studentFeed);
        assert.match(studentCalendar.body, new RegExp(`${ownerEvent.uid}[\\s\\S]*?STATUS:CANCELLED`));
        assert.doesNotMatch(studentCalendar.body, /Private cancellation reason|Advising office hours/);
        const raw = await Subscription.findOne({ user: users.student._id }).select("+digest").lean();
        assert.match(raw.digest, /^[a-f0-9]{64}$/);
        assert.ok(!studentFeed.includes(raw.digest));
        const replacement = await calendar("student", "POST", "/subscription");
        assert.equal((await call(null, "GET", studentFeed)).status, 404);
        assert.equal((await call(null, "GET", replacement.body.path)).status, 200);
        assert.equal((await calendar("student", "DELETE", "/subscription")).status, 204);
        assert.equal((await call(null, "GET", replacement.body.path)).status, 404);
        await User.updateOne({ _id: users.advisor._id }, { $set: { enrollmentStatus: "inactive" } });
        assert.equal((await call(null, "GET", advisorPath)).status, 404);
    });
});
