// Opt-in only (npm run test:backontrack:db). Starts its OWN temporary MongoDB;
// it never reads .env or MONGO_URI and never touches the real database.
// Covers the Back on Track use cases end to end through the real routes.
const test = require("node:test");
const assert = require("node:assert/strict");

test("Back on Track end to end on an isolated MongoDB", { skip: process.env.MATRIX_BOT_DB_TEST !== "1", timeout: 900000 }, async t => {
    const { MongoMemoryReplSet } = require("mongodb-memory-server");
    const mongoose = require("mongoose");
    const express = require("express");
    const jwt = require("jsonwebtoken");
    const { randomUUID } = require("node:crypto");
    const User = require("../models/User");
    const Student = require("../models/Student");
    const Term = require("../models/AcademicTerm");
    const Course = require("../models/Course");
    const AcademicRecord = require("../models/AcademicRecord");
    const Notification = require("../models/Notification");
    const SupportOffer = require("../models/SupportOffer");
    const SupportCase = require("../models/SupportCase");
    const Appointment = require("../models/AdvisingAppointment");
    const { runMonitoring, sendOfferReminders } = require("../services/backOnTrack");

    const mongo = await MongoMemoryReplSet.create({
        replSet: { count: 1, args: ["--setParameter", "indexBuildMinAvailableDiskSpaceMB=64"] },
        binary: { downloadDir: require("node:path").resolve(__dirname, "../../.cache/mongodb") }
    });
    let server;
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = randomUUID();
    const DAY = 24 * 60 * 60 * 1000;
    try {
        await mongoose.connect(mongo.getUri(), { dbName: `bot_test_${randomUUID().replaceAll("-", "")}` });
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
        const app = express(); app.use(express.json());
        app.use("/api/back-on-track", require("../routes/backOnTrackRoutes"));
        app.use("/api/advising-appointments", require("../routes/appointmentRoutes"));
        server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
        const root = `http://127.0.0.1:${server.address().port}/api`;
        const base = `${root}/back-on-track`;

        const users = {};
        async function api(userKey, method, path, body) {
            const headers = { "Content-Type": "application/json", Authorization: `Bearer ${jwt.sign({ id: users[userKey]._id, jti: randomUUID() }, process.env.JWT_SECRET)}` };
            const url = path.startsWith("/advising-appointments") ? root + path : base + path;
            const response = await fetch(url, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
            const text = await response.text();
            let parsed = null; try { parsed = JSON.parse(text); } catch { parsed = text; }
            return { status: response.status, body: parsed };
        }
        const notes = (key, type) => Notification.find({ recipient: users[key]._id, ...(type ? { type } : {}) }).lean();

        // ---- fixture: Omar (advising, slipping + probation), Mona (normal, failed a course), Karim (normal, fine)
        // advisor: Omar's assigned advisor; advisor2: another advising advisor; outsider: an advisor not in the advising system.
        const roles = { admin: "administrator", coordinator: "coordinator", advisor: "advisor", advisor2: "advisor", outsider: "advisor", omar: "advising_student", mona: "normal_student", karim: "normal_student" };
        for (const [key, role] of Object.entries(roles)) {
            users[key] = await User.create({ fullName: key, email: `${key}@${role.includes("student") ? "student." : ""}guc.edu.eg`, password: "unused", role,
                isInAdvisingSystem: role === "advisor" && key !== "outsider" });
        }
        const now = Date.now();
        const mkTerm = (academicYear, season, isActive = false) => Term.create({ academicYear, season, isActive,
            termStart: new Date(now - 400 * DAY), termEnd: new Date(now - 300 * DAY), teachingStart: new Date(now - 390 * DAY), teachingEnd: new Date(now - 310 * DAY),
            advisingDeadline: new Date(now - 395 * DAY), swapDeadline: new Date(now - 380 * DAY) });
        const W24 = await mkTerm("2024/2025", "Winter"), S25 = await mkTerm("2024/2025", "Spring"), W25 = await mkTerm("2025/2026", "Winter"), CUR = await mkTerm("2026/2027", "Winter", true);
        const courses = {};
        for (const code of ["CSEN401", "MATH203", "PHYS101", "CSEN102", "ENG101"]) {
            courses[code] = await Course.create({ code, name: code, creditHours: 5, courseType: "core", majors: ["CSEN"], recommendedSemester: 3, offeringSeasons: ["Winter", "Spring"] });
        }
        const students = {
            omar: await Student.create({ user: users.omar._id, studentId: "91-00001", studentType: "advising", major: "CSEN", currentSemester: 5, studyGroup: 1, gpa: 3.85, academicStanding: "Probation",
                advisingReasons: ["probation", "transfer"], completedCreditHours: 120, assignedAdvisor: users.advisor._id, workflowStatus: "Draft" }),
            mona: await Student.create({ user: users.mona._id, studentId: "91-00002", studentType: "normal", major: "CSEN", currentSemester: 3, studyGroup: 1, gpa: 1.8, academicStanding: "Good Academic Standing", workflowStatus: "Schedule Assigned" }),
            karim: await Student.create({ user: users.karim._id, studentId: "91-00003", studentType: "normal", major: "CSEN", currentSemester: 3, studyGroup: 1, gpa: 1.5, academicStanding: "Good Academic Standing", workflowStatus: "Schedule Assigned" })
        };
        const rec = (student, term, code, grade, status) => AcademicRecord.create({ student: students[student]._id, course: courses[code]._id, term: term._id, status: status || (grade > 4 ? "failed" : "completed"), grade: grade == null ? null : String(grade) });
        await rec("omar", W24, "CSEN102", 2.3); await rec("omar", S25, "PHYS101", 2.5); await rec("omar", W25, "CSEN401", 2.9); await rec("omar", W25, "MATH203", 2.9);
        await rec("omar", CUR, "ENG101", null, "current");
        await rec("mona", W24, "CSEN102", 1.7); await rec("mona", W25, "CSEN401", 1.3); await rec("mona", W25, "MATH203", 5.0);
        await rec("karim", W24, "CSEN102", 1.5); await rec("karim", W25, "CSEN401", 1.5);

        await t.test("UC-4: the AI monitor flags Omar and Mona, not Karim, once per term", async () => {
            const preview = await api("coordinator", "POST", "/monitoring/preview");
            assert.equal(preview.status, 200);
            assert.equal(preview.body.preview.emails, 2);
            assert.equal(preview.body.preview.offers, 2);
            assert.equal(await SupportOffer.countDocuments(), 0, "preview creates no offers");
            const sent = [];
            const summary = await runMonitoring({ mailer: async mail => { sent.push(mail); }, writer: async () => ({ body: "We noticed a change.", writtenBy: "template" }), delayMs: 0 });
            assert.equal(summary.offersCreated, 2);
            assert.equal(summary.emailsSent, 2);
            assert.deepEqual(sent.map(mail => mail.to).sort(), ["mona@student.guc.edu.eg", "omar@student.guc.edu.eg"]);
            const omarOffer = await SupportOffer.findOne({ student: students.omar._id }).lean();
            assert.deepEqual(omarOffer.signals.map(s => s.type).sort(), ["close_to_probation", "slipping"]);
            const monaOffer = await SupportOffer.findOne({ student: students.mona._id }).lean();
            assert.deepEqual(monaOffer.signals.map(s => s.type).sort(), ["failed_course", "slipping"]);
            assert.equal((await notes("omar", "support_offered")).length, 1);

            const again = await runMonitoring({ mailer: async () => { throw new Error("should not send"); }, writer: async () => ({ body: "x", writtenBy: "template" }), delayMs: 0 });
            assert.equal(again.offersCreated, 0);
        });

        await t.test("UC-4: staff start the monitor in the background and poll its progress", async () => {
            assert.equal((await api("advisor", "POST", "/monitoring/run")).status, 403);
            assert.equal((await api("coordinator", "POST", "/monitoring/run")).status, 400);
            const { preview } = (await api("coordinator", "POST", "/monitoring/preview")).body;
            assert.equal(preview.emails, 0, "already warned this term");
            const confirmation = { previewId: preview.id, confirmed: true };
            assert.equal((await api("admin", "POST", "/monitoring/run", confirmation)).status, 409, "a preview belongs to its creator");
            const started = await api("coordinator", "POST", "/monitoring/run", confirmation);
            assert.equal(started.status, 202);
            assert.equal(started.body.status.running, true);
            let status;
            for (let i = 0; i < 50; i += 1) {
                status = (await api("coordinator", "GET", "/monitoring/status")).body.status;
                if (!status.running) break;
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            assert.equal(status.running, false);
            assert.equal(status.summary.offersCreated, 0, "already warned this term");
            assert.equal(status.progress.step, "done");
            const { history } = (await api("admin", "GET", "/monitoring/status")).body;
            assert.equal(history[0].id, preview.id);
            assert.equal(history[0].status, "completed");
            assert.equal((await api("coordinator", "POST", "/monitoring/run", confirmation)).status, 409);
        });

        await t.test("UC-5, UC-6: the advisor offers support to their own student; Omar's case goes to his own advisor", async () => {
            const aiOffer = await SupportOffer.findOne({ student: students.omar._id, status: "pending" });
            assert.equal((await api("advisor", "GET", `/students/${students.omar._id}/status`)).body.pendingAiOffer, true);
            const deferred = await api("omar", "POST", `/offers/${aiOffer._id}/respond`, { decision: "remind" });
            assert.equal(deferred.body.status, "pending");
            assert.equal((await api("omar", "GET", "/me")).body.offer, null);
            const reminderTime = new Date(Date.now() - 1000);
            await SupportOffer.updateOne({ _id: aiOffer._id }, { $set: { remindAt: reminderTime } });
            assert.equal((await sendOfferReminders()).sent, 1);
            assert.equal((await sendOfferReminders()).sent, 0);
            assert.equal((await api("omar", "GET", "/me")).body.offer.id, String(aiOffer._id));
            assert.equal((await api("omar", "POST", `/offers/${aiOffer._id}/respond`, { decision: "decline" })).body.status, "declined");
            const after = await runMonitoring({ mailer: async () => { throw new Error("no"); }, writer: async () => ({ body: "x", writtenBy: "template" }), delayMs: 0 });
            assert.equal(after.offersCreated, 0, "a dismissed offer blocks a new AI email this term");

            assert.equal((await api("advisor2", "POST", "/referrals", { studentId: students.omar._id, reason: "x" })).status, 403);
            assert.equal((await api("advisor", "POST", "/referrals", { studentId: students.omar._id, reason: "two weak terms" })).status, 201);
            assert.equal((await api("advisor", "POST", "/referrals", { studentId: students.omar._id })).status, 409, "only one open offer");
            const overview = await api("omar", "GET", "/me");
            assert.equal(overview.body.offer.source, "advisor_referral");
            const accepted = await api("omar", "POST", `/offers/${overview.body.offer.id}/respond`, { decision: "accept" });
            assert.equal(accepted.status, 200);
            const omarCase = await SupportCase.findById(accepted.body.caseId).lean();
            assert.equal(String(omarCase.advisor), String(users.advisor._id), "an advising student's case goes to their own advisor");
            const status = await api("advisor", "GET", `/students/${students.omar._id}/status`);
            assert.equal(status.body.referral.status, "Accepted");
            assert.equal(status.body.supportCase.isMine, true);
            assert.equal((await notes("advisor", "support_response")).length, 1);
            assert.equal((await notes("advisor", "support_advisor_assigned")).length, 1);
        });

        await t.test("UC-6: a normal student's case goes to the advising advisor with the fewest open cases", async () => {
            const monaOffer = await SupportOffer.findOne({ student: students.mona._id, status: "pending" });
            assert.equal((await api("omar", "POST", `/offers/${monaOffer._id}/respond`, { decision: "accept" })).status, 404, "a student cannot answer someone else's offer");
            const accepted = await api("mona", "POST", `/offers/${monaOffer._id}/respond`, { decision: "accept" });
            assert.equal(accepted.status, 200);
            const monaCase = await SupportCase.findById(accepted.body.caseId).lean();
            assert.equal(String(monaCase.advisor), String(users.advisor2._id), "advisor already has Omar; the outsider is not in the advising system");
            const loads = await api("coordinator", "GET", "/advisors");
            assert.deepEqual(loads.body.advisors.map(a => [a.fullName, a.openCases]), [["advisor", 1], ["advisor2", 1]]);
        });

        await t.test("UC-7: the check-in is academic only, validated and saved", async () => {
            assert.equal((await api("omar", "PUT", "/me/check-in", { categories: ["financial"] })).status, 400, "non-academic options are gone");
            assert.equal((await api("omar", "PUT", "/me/check-in", { categories: ["language"], note: "x".repeat(1001) })).status, 400);
            assert.equal((await api("omar", "PUT", "/me/check-in", { categories: ["language"], note: "Lectures in English are hard to follow." })).status, 200);
            assert.equal((await api("karim", "PUT", "/me/check-in", { categories: ["language"] })).status, 409, "no case, no check-in");
        });

        let monaMeetingId, monaCaseId;
        await t.test("UC-9: a normal student books with their Back on Track advisor through Advising appointments", async () => {
            const hours = { day: 1, startDate: "2090-01-02", endDate: "2090-01-02", startTime: "09:00", endTime: "10:00", duration: 30, location: "C3.201" };
            assert.equal((await api("advisor2", "POST", "/advising-appointments/office-hours", hours)).status, 201);
            const slots = await api("mona", "GET", "/advising-appointments/availability?from=2090-01-02&to=2090-01-02");
            assert.equal(slots.status, 200);
            assert.equal(slots.body.advisor.fullName, "advisor2");
            assert.equal(slots.body.slots.length, 2);
            assert.equal((await api("karim", "GET", "/advising-appointments/availability?from=2090-01-02&to=2090-01-02")).status, 409, "no case, no advisor");
            const booked = await api("mona", "POST", "/advising-appointments", { slotId: slots.body.slots[0]._id, reason: "Back on Track meeting" });
            assert.equal(booked.status, 201, JSON.stringify(booked.body));
            monaMeetingId = booked.body.appointment._id;
            assert.equal((await api("karim", "POST", "/advising-appointments", { slotId: slots.body.slots[1]._id, reason: "x" })).status, 409);

            const overview = await api("mona", "GET", "/me");
            assert.equal(overview.body.nextMeeting.id, monaMeetingId);
            assert.equal(overview.body.supportCase.advisor.name, "advisor2");
            const cases = await api("advisor2", "GET", "/advisor/cases");
            monaCaseId = cases.body.cases[0].id;
            assert.equal(cases.body.cases[0].nextMeeting.id, monaMeetingId);
        });

        await t.test("UC-11, UC-17: meeting notes after the meeting, academic root causes only", async () => {
            assert.equal((await api("advisor2", "PUT", `/advisor/meetings/${monaMeetingId}/note`, { attendance: "attended", text: "x" })).status, 409, "not before the meeting");
            // Move the case open date and the meeting into the past.
            await SupportCase.collection.updateOne({ _id: new mongoose.Types.ObjectId(monaCaseId) }, { $set: { createdAt: new Date(Date.now() - 3 * 3600000) } });
            await Appointment.updateOne({ _id: monaMeetingId }, { $set: { startsAt: new Date(Date.now() - 3600000), endsAt: new Date(Date.now() - 1800000) } });
            const studentProgress = async () => (await api("mona", "GET", "/me")).body;
            const advisorProgress = async () => (await api("advisor2", "GET", "/advisor/cases")).body.cases.find(c => c.id === monaCaseId);
            for (const progress of [await studentProgress(), await advisorProgress()]) {
                assert.equal(progress.awaitingAttendance, true);
                assert.equal(progress.meetingsHeld, 0);
            }
            assert.equal((await api("advisor", "PUT", `/advisor/meetings/${monaMeetingId}/note`, { attendance: "attended", text: "x" })).status, 404, "only the meeting's advisor");
            assert.equal((await api("advisor2", "PUT", `/advisor/meetings/${monaMeetingId}/note`, { attendance: "attended" })).status, 400, "attended needs a note");
            assert.equal((await api("advisor2", "PUT", `/advisor/meetings/${monaMeetingId}/note`, { attendance: "missed" })).status, 200);
            for (const progress of [await studentProgress(), await advisorProgress()]) {
                assert.equal(progress.awaitingAttendance, false);
                assert.equal(progress.meetingsHeld, 0);
            }
            assert.equal((await api("advisor2", "PUT", `/advisor/meetings/${monaMeetingId}/note`, { attendance: "attended", text: "Weak study routine before exams." })).status, 200);
            assert.equal((await studentProgress()).meetingsHeld, 1);
            assert.equal((await advisorProgress()).meetingsHeld, 1);
            assert.equal((await api("advisor2", "PUT", `/advisor/cases/${monaCaseId}/root-cause`, { causes: ["family"] })).status, 400);
            assert.equal((await api("advisor2", "PUT", `/advisor/cases/${monaCaseId}/root-cause`, { causes: ["study_skills", "schedule"] })).status, 200);
            const detail = await api("advisor2", "GET", `/advisor/cases/${monaCaseId}`);
            assert.equal(detail.body.meetings[0].note, "Weak study routine before exams.");
            assert.equal(detail.body.meetings[0].attendance, "attended");
            assert.deepEqual(detail.body.case.rootCauses, ["study_skills", "schedule"]);
            assert.equal((await api("advisor", "GET", `/advisor/cases/${monaCaseId}`)).status, 404, "another advisor cannot open the case");

            const omarCaseId = (await api("advisor", "GET", "/advisor/cases")).body.cases[0].id;
            const omarDetail = await api("advisor", "GET", `/advisor/cases/${omarCaseId}`);
            // 120 completed + 5 registered hours: even 0.7s cannot pull 3.85 under 3.70 this term.
            assert.equal(omarDetail.body.path.items.find(item => item.reason === "probation").target.status, "not_this_term");
            assert.equal(omarDetail.body.case.checkIn.categories[0], "language");
        });

        await t.test("UC-16: staff never see private data; coordinators and admins never reach case endpoints", async () => {
            const status = await api("coordinator", "GET", `/students/${students.mona._id}/status`);
            const text = JSON.stringify(status.body);
            for (const secret of ["study routine", "study_skills", "checkIn", "rootCause"]) assert.ok(!text.includes(secret), `staff response leaked ${secret}`);
            assert.equal(status.body.supportCase.advisor.fullName, "advisor2");
            assert.equal((await api("advisor", "GET", `/students/${students.mona._id}/status`)).status, 403, "not their advisee");
            for (const key of ["coordinator", "admin", "omar"]) assert.equal((await api(key, "GET", "/advisor/cases")).status, 403);
            for (const key of ["advisor", "coordinator", "admin"]) assert.equal((await api(key, "GET", "/me")).status, 403);
            for (const path of ["/recommendations", "/counselors"]) assert.equal((await api("coordinator", "GET", path)).status, 404, "counselor endpoints are gone");
        });

        await t.test("UC-3, UC-12, UC-13: catalog items in the plan, removed resources stay marked", async () => {
            const resource = await api("admin", "POST", "/resources", { name: "Study skills workshop", type: "workshop", schedule: "Tuesday 12:00", location: "Online" });
            assert.equal(resource.status, 201);
            assert.equal((await api("coordinator", "GET", "/resources")).body.resources[0].id, resource.body.resource.id);
            assert.equal((await api("coordinator", "DELETE", `/resources/${resource.body.resource.id}`)).status, 403);
            const item = await api("advisor2", "POST", `/advisor/cases/${monaCaseId}/plan`, { resourceId: resource.body.resource.id, goal: "attend every session" });
            assert.equal(item.status, 201);
            const plan = `/advisor/cases/${monaCaseId}/plan`;
            const custom = await api("advisor2", "POST", plan, { title: "Revise MATH203 weekly" });
            assert.equal(custom.status, 201);
            const edit = { title: "Review MATH203 exercises", goal: "Complete practice sheet", deadline: "2027-02-28" };
            assert.equal((await api("advisor", "PATCH", `${plan}/${custom.body.item.id}`, edit)).status, 404);
            assert.equal((await api("advisor2", "PATCH", `${plan}/${custom.body.item.id}`, { ...edit, deadline: "2027-02-30" })).status, 400);
            assert.equal((await api("advisor2", "PATCH", `${plan}/${custom.body.item.id}`, edit)).status, 200);
            const order = { ids: [custom.body.item.id, item.body.item.id], revision: 0 };
            assert.equal((await api("advisor2", "PUT", `${plan}/order`, order)).status, 200);
            assert.equal((await api("advisor2", "PUT", `${plan}/order`, order)).status, 409, "stale order cannot overwrite");
            assert.equal((await api("admin", "DELETE", `/resources/${resource.body.resource.id}`)).status, 200);
            assert.equal((await api("advisor2", "POST", `/advisor/cases/${monaCaseId}/plan`, { resourceId: resource.body.resource.id })).status, 404);
            const overview = await api("mona", "GET", "/me");
            assert.equal(overview.body.plan.length, 2);
            assert.equal(overview.body.plan[0].title, edit.title);
            assert.equal(overview.body.plan[0].deadline, edit.deadline);
            assert.equal(overview.body.plan[1].noLongerOffered, true);
            assert.equal((await api("omar", "PATCH", `/me/plan/${item.body.item.id}`, { status: "done" })).status, 404);
            assert.equal((await api("mona", "PATCH", `/me/plan/${item.body.item.id}`, { status: "in_progress" })).status, 200);
            const activity = (await api("mona", "GET", "/me")).body.activity;
            assert.ok(activity.some(event => event.label === "Plan step started" && event.detail === "Study skills workshop"));
            assert.ok(activity.some(event => event.label === "Advising meeting attended"));
            assert.doesNotMatch(JSON.stringify(activity), /Weak study routine/);
        });

        await t.test("UC-2: an Administrator reassigns; the old advisor's notes stay private", async () => {
            assert.equal((await api("admin", "PUT", `/students/${students.mona._id}/advisor`, { advisorId: users.outsider._id })).status, 404, "advisor must be in the advising system");
            assert.equal((await api("coordinator", "PUT", `/students/${students.mona._id}/advisor`, { advisorId: users.advisor._id })).status, 403);
            assert.equal((await api("admin", "PUT", `/students/${students.mona._id}/advisor`, { advisorId: users.advisor._id })).status, 200);
            const detail = await api("advisor", "GET", `/advisor/cases/${monaCaseId}`);
            assert.equal(detail.status, 200);
            assert.ok(detail.body.meetings.every(m => m.advisor === undefined && m.note === ""));
            assert.equal((await api("advisor2", "GET", `/advisor/cases/${monaCaseId}`)).status, 404);
            // Admin assignment can also open a case for a student with none.
            const karim = await api("admin", "PUT", `/students/${students.karim._id}/advisor`, { advisorId: users.advisor2._id });
            assert.equal(karim.status, 200);
            assert.equal((await api("karim", "GET", "/me")).body.supportCase.advisor.name, "advisor2");
            const omarCase = await api("admin", "PUT", `/students/${students.omar._id}/advisor`, { advisorId: users.advisor2._id });
            assert.equal(omarCase.status, 200);
            const availability = "/advising-appointments/availability?from=2090-01-02&to=2090-01-02";
            assert.equal((await api("omar", "GET", availability)).body.advisor.fullName, "advisor");
            const support = await api("omar", "GET", `${availability}&purpose=back-on-track`);
            assert.equal(support.body.advisor.fullName, "advisor2");
            const booked = await api("omar", "POST", "/advising-appointments", {
                slotId: support.body.slots[1]._id, reason: "Academic progress", purpose: "back-on-track"
            });
            assert.equal(booked.status, 201, JSON.stringify(booked.body));
            assert.equal(booked.body.appointment.supportCase, omarCase.body.caseId);
        });

        await t.test("UC-14: clearing transfer; UC-19 closing a case; UC-15 masked statistics", async () => {
            assert.equal((await api("advisor2", "POST", `/students/${students.omar._id}/clear-transfer`)).status, 403);
            assert.equal((await api("advisor", "POST", `/students/${students.omar._id}/clear-transfer`)).status, 200);
            const path = (await api("omar", "GET", "/me")).body.path;
            assert.equal(path.items.find(item => item.reason === "transfer").cleared, true);
            assert.equal(path.allCleared, false);

            assert.equal((await api("advisor", "POST", `/advisor/cases/${monaCaseId}/close`, { reason: "goals_met" })).status, 200);
            assert.equal((await api("advisor", "POST", `/advisor/cases/${monaCaseId}/close`, { reason: "goals_met" })).status, 409);
            const overview = (await api("mona", "GET", "/me")).body;
            assert.equal(overview.supportCase.status, "closed");
            assert.equal(overview.plan.length, 2, "the plan stays readable");
            assert.equal(overview.activity[0].label, "Support case closed");

            const stats = await api("coordinator", "GET", "/statistics");
            assert.equal(stats.body.statistics.monitoredOffersCreated, "fewer than 3");
            assert.equal(stats.body.statistics.warningEmailsSent, "fewer than 3");
            assert.equal(stats.body.statistics.meetingsHeld, "fewer than 3");
            assert.equal(stats.body.statistics.checkInCategories.language, "fewer than 3");
            assert.equal(stats.body.statistics.checkInCategories.study_habits, 0);
            assert.equal((await api("advisor", "GET", "/statistics")).status, 403);
        });

        await t.test("students request support with the existing assignment policy and safely retry", async () => {
            const endpoint = "/me/request-support";
            assert.equal((await api("coordinator", "POST", endpoint, {})).status, 403);
            assert.equal((await api("mona", "GET", "/me")).body.canRequestSupport, true);
            const responses = await Promise.all([
                api("mona", "POST", endpoint, { studentId: students.omar._id }),
                api("mona", "POST", endpoint, {})
            ]);
            assert.deepEqual(responses.map(result => result.status).sort(), [200, 201]);
            assert.equal(responses[0].body.caseId, responses[1].body.caseId);
            const current = await SupportCase.findById(responses[0].body.caseId).lean();
            assert.equal(String(current.student), String(students.mona._id));
            assert.equal(current.source, "student_request");
            assert.equal((await SupportCase.findById(monaCaseId)).status, "closed");
            assert.equal((await api("mona", "GET", "/me")).body.activity[0].label, "Support requested");
            const assignedKey = String(current.advisor) === String(users.advisor._id) ? "advisor" : "advisor2";
            const assigned = await api(assignedKey, "GET", `/advisor/cases/${current._id}`);
            assert.equal(assigned.body.case.source, "student_request");
            assert.equal((await api("coordinator", "GET", "/assignments")).status, 403);
            const { assignments } = (await api("admin", "GET", "/assignments")).body;
            assert.equal(assignments.find(row => row.student === String(students.mona._id)).advisor.fullName, assignedKey);
        });

        await t.test("the student timeline excludes private notes", async () => {
            const omar = (await api("omar", "GET", "/me")).body;
            assert.ok(omar.activity.some(event => event.label === "Private check-in updated"));
            assert.ok(omar.activity.some(event => event.label === "Advising meeting booked"));
            assert.doesNotMatch(JSON.stringify(omar.activity), /Lectures in English|Weak study routine/);
        });
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect();
        await mongo.stop();
        process.env.JWT_SECRET = previousSecret;
    }
});
