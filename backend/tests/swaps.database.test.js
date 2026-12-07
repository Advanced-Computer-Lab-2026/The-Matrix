// Opt-in only (npm run test:swaps:db). Starts its OWN temporary MongoDB replica
// set; it never reads .env or MONGO_URI and never touches the real database.
// Covers Requirements 35-39 (whole-schedule swaps) and 121 (deadline reminders).
const test = require("node:test");
const assert = require("node:assert/strict");

test("Whole-schedule swaps and reminders on an isolated MongoDB replica set", { skip: process.env.MATRIX_SWAPS_DB_TEST !== "1", timeout: 900000 }, async t => {
    const { MongoMemoryReplSet } = require("mongodb-memory-server");
    const mongoose = require("mongoose");
    const express = require("express");
    const jwt = require("jsonwebtoken");
    const { randomUUID } = require("node:crypto");
    const User = require("../models/User");
    const Student = require("../models/Student");
    const Term = require("../models/AcademicTerm");
    const Course = require("../models/Course");
    const Offering = require("../models/CourseOffering");
    const Template = require("../models/ScheduleTemplate");
    const Schedule = require("../models/Schedule");
    const SwapRequest = require("../models/SwapRequest");
    const Notification = require("../models/Notification");
    const { runAdvisingDeadlineReminders } = require("../services/scheduledJobs");

    const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { downloadDir: require("node:path").resolve(__dirname, "../../.cache/mongodb") } });
    let server;
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = randomUUID();
    try {
        await mongoose.connect(repl.getUri(), { dbName: `swaps_test_${randomUUID().replaceAll("-", "")}` });
        const app = express(); app.use(express.json());
        app.use("/api/student-schedules", require("../routes/studentScheduleRoutes"));
        app.use("/api/notifications", require("../routes/notificationRoutes"));
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
        server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
        const base = `http://127.0.0.1:${server.address().port}/api`;

        const DAY = 24 * 60 * 60 * 1000;
        let f;
        async function api(userKey, method, path, body) {
            const headers = { "Content-Type": "application/json",
                Authorization: `Bearer ${jwt.sign({ id: f.users[userKey]._id, jti: randomUUID() }, process.env.JWT_SECRET)}` };
            const response = await fetch(base + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
            return { status: response.status, body: await response.json() };
        }
        const notes = async (userKey, type) => Notification.find({ recipient: f.users[userKey]._id, ...(type ? { type } : {}) }).lean();

        async function fixture() {
            for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
            const users = {};
            const roles = { s1: "normal_student", s2: "normal_student", s3: "normal_student", advisor: "advisor", coordinator: "coordinator", adv: "advising_student" };
            for (const [key, role] of Object.entries(roles)) {
                users[key] = await User.create({ fullName: key, email: `${key}@${role.includes("student") ? "student." : ""}guc.edu.eg`, password: "test-only-unused", role, isInAdvisingSystem: role === "advisor" });
            }
            const now = Date.now();
            const term = await Term.create({ academicYear: "2090/2091", season: "Winter", isActive: true,
                termStart: new Date(now - 30 * DAY), termEnd: new Date(now + 120 * DAY), teachingStart: new Date(now - 20 * DAY), teachingEnd: new Date(now + 100 * DAY),
                advisingDeadline: new Date(now + 2 * DAY), swapDeadline: new Date(now + 10 * DAY) });
            const courseInfo = { creditHours: 4, courseType: "core", majors: ["CSEN"], recommendedSemester: 3, offeringSeasons: ["Winter", "Spring"] };
            const a = await Course.create({ code: "TST101", name: "Course A", ...courseInfo });
            const b = await Course.create({ code: "TST102", name: "Course B", ...courseInfo });
            const slot = (groupNumber, day, startTime, endTime) => ({ type: "lecture", groupNumber, day, startTime, endTime, room: "H16", maximumCapacity: 50, assignedStudentCount: 2 });
            const offA = await Offering.create({ course: a._id, term: term._id, isPublished: true, eligibleMajors: ["CSEN"], eligibleSemesters: [3],
                slots: [slot("1", "Sunday", "08:15", "09:45"), slot("2", "Monday", "08:15", "09:45")] });
            const offB = await Offering.create({ course: b._id, term: term._id, isPublished: true, eligibleMajors: ["CSEN"], eligibleSemesters: [3],
                slots: [slot("1", "Sunday", "10:00", "11:30"), slot("2", "Monday", "10:00", "11:30")] });
            const items = (index, withB = true) => [
                { courseOffering: offA._id, selectedSlots: [offA.slots[index]._id] },
                ...(withB ? [{ courseOffering: offB._id, selectedSlots: [offB.slots[index]._id] }] : [])
            ];
            const base = { term: term._id, major: "CSEN", semester: 3, isPublished: true };
            const G1 = await Template.create({ ...base, studyGroup: "G1", courses: items(0) });
            const G2 = await Template.create({ ...base, studyGroup: "G2", courses: items(1) });
            const G3 = await Template.create({ ...base, studyGroup: "G3", courses: items(1, false) });
            const students = {};
            const studentIds = { s1: "90-00001", s2: "90-00002", s3: "90-00003" };
            for (const [key, group] of [["s1", G1], ["s2", G2], ["s3", G2]]) {
                students[key] = await Student.create({ user: users[key]._id, studentId: studentIds[key], studentType: "normal", major: "CSEN", currentSemester: 3,
                    studyGroup: Number(group.studyGroup.slice(1)), gpa: 2, academicStanding: "Good Academic Standing", workflowStatus: "Schedule Assigned" });
                await Schedule.create({ student: students[key]._id, term: term._id, scheduleType: "standard", standardGroup: group._id, status: "Processed",
                    createdBy: users.coordinator._id, processedAt: new Date(),
                    courses: group.courses.map(item => ({ course: String(item.courseOffering) === String(offA._id) ? a._id : b._id, offering: item.courseOffering, selectedSlots: item.selectedSlots })) });
            }
            students.adv = await Student.create({ user: users.adv._id, studentId: "90-00010", studentType: "advising", major: "CSEN", currentSemester: 3, studyGroup: 1,
                gpa: 2, academicStanding: "Good Academic Standing", assignedAdvisor: users.advisor._id, workflowStatus: "Draft" });
            f = { users, students, term, G1, G2, G3, ids: { ...studentIds, adv: "90-00010" } };
            return f;
        }
        const path = (key, suffix = "") => `/student-schedules/${f.ids[key]}/swaps${suffix}`;

        await t.test("35: rejects groups with different subjects, then opens one request and notifies eligible students", async () => {
            await fixture();
            const mismatch = await api("s1", "POST", path("s1"), { desiredGroups: [String(f.G3._id)] });
            assert.equal(mismatch.status, 409, JSON.stringify(mismatch.body));
            const own = await api("s1", "POST", path("s1"), { desiredGroups: [String(f.G1._id)] });
            assert.equal(own.status, 400);

            const created = await api("s1", "POST", path("s1"), { desiredGroups: [String(f.G2._id)] });
            assert.equal(created.status, 201, JSON.stringify(created.body));
            assert.equal(created.body.swapRequest.currentGroup.studyGroup, "G1");
            assert.equal(created.body.swapRequest.currentGroup.courses.length, 2);

            const again = await api("s1", "POST", path("s1"), { desiredGroups: [String(f.G2._id)] });
            assert.equal(again.status, 409);
            assert.equal(await SwapRequest.countDocuments({ status: "Open" }), 1);

            assert.equal((await notes("s1", "swap_opened")).length, 1);
            assert.equal((await notes("s2", "swap_available")).length, 1);
            assert.equal((await notes("s3", "swap_available")).length, 1);
        });

        await t.test("36: eligible students see the request without the requester's identity", async () => {
            const visible = await api("s2", "GET", path("s2", "/open"));
            assert.equal(visible.status, 200, JSON.stringify(visible.body));
            assert.equal(visible.body.swapRequests.length, 1);
            const item = visible.body.swapRequests[0];
            assert.equal(item.currentGroup.studyGroup, "G1");
            assert.deepEqual(item.desiredGroups.map(g => g.studyGroup), ["G2"]);
            const text = JSON.stringify(visible.body);
            for (const secret of ["requester", f.ids.s1, String(f.students.s1._id), "s1@"]) assert.ok(!text.includes(secret), `leaked ${secret}`);

            const self = await api("s1", "GET", path("s1", "/open"));
            assert.equal(self.body.swapRequests.length, 0);
        });

        await t.test("37: two students complete at once and only the first succeeds; the swap is atomic", async () => {
            const swapId = (await SwapRequest.findOne({ status: "Open" }))._id;
            const results = await Promise.all([
                api("s2", "POST", path("s2", `/${swapId}/complete`)),
                api("s3", "POST", path("s3", `/${swapId}/complete`))
            ]);
            const statuses = results.map(r => r.status).sort();
            assert.deepEqual(statuses, [200, 409], JSON.stringify(results.map(r => r.body)));
            const winner = results[0].status === 200 ? "s2" : "s3";
            const loser = winner === "s2" ? "s3" : "s2";

            const schedule = async key => Schedule.findOne({ student: f.students[key]._id }).lean();
            const [s1, w, l] = [await schedule("s1"), await schedule(winner), await schedule(loser)];
            assert.equal(String(s1.standardGroup), String(f.G2._id));
            assert.equal(String(w.standardGroup), String(f.G1._id));
            assert.equal(String(l.standardGroup), String(f.G2._id));
            assert.deepEqual(s1.courses.map(c => String(c.selectedSlots[0])), f.G2.courses.map(c => String(c.selectedSlots[0])));
            assert.deepEqual(w.courses.map(c => String(c.selectedSlots[0])), f.G1.courses.map(c => String(c.selectedSlots[0])));
            assert.equal((await Student.findById(f.students.s1._id)).studyGroup, 2);
            assert.equal((await Student.findById(f.students[winner]._id)).studyGroup, 1);

            const request = await SwapRequest.findById(swapId);
            assert.equal(request.status, "Completed");
            assert.equal(String(request.completedWith), String(f.students[winner]._id));
            assert.equal((await notes("s1", "swap_completed")).length, 1);
            assert.equal((await notes(winner, "swap_completed")).length, 1);
            assert.equal((await notes(loser, "swap_completed")).length, 0);
            f.winner = winner; f.swapId = swapId;
        });

        await t.test("38 and 39: history shows both sides; completed requests cannot be withdrawn", async () => {
            const mine = await api("s1", "GET", path("s1"));
            assert.equal(mine.status, 200);
            assert.equal(mine.body.swapRequests[0].status, "Completed");
            assert.equal(mine.body.swapRequests[0].myRole, "requester");
            assert.equal(mine.body.swapRequests[0].movedFrom, "G1");
            assert.equal(mine.body.swapRequests[0].movedTo, "G2");
            const theirs = await api(f.winner, "GET", path(f.winner));
            assert.equal(theirs.body.swapRequests[0].myRole, "completer");
            assert.equal(theirs.body.swapRequests[0].movedTo, "G1");

            const completed = await api("s1", "DELETE", path("s1", `/${f.swapId}`));
            assert.equal(completed.status, 409);

            const created = await api(f.winner, "POST", path(f.winner), { desiredGroups: [String(f.G2._id)] });
            assert.equal(created.status, 201, JSON.stringify(created.body));
            const withdrawn = await api(f.winner, "DELETE", path(f.winner, `/${created.body.swapRequest.id}`));
            assert.equal(withdrawn.status, 200);
            assert.equal(withdrawn.body.swapRequest.status, "Withdrawn");
            assert.equal((await api(f.winner, "DELETE", path(f.winner, `/${created.body.swapRequest.id}`))).status, 409);
            const otherStudent = await api("s1", "DELETE", path(f.winner, `/${created.body.swapRequest.id}`));
            assert.equal(otherStudent.status, 403);
        });

        await t.test("open requests expire after the swap deadline", async () => {
            await fixture();
            const created = await api("s1", "POST", path("s1"), { desiredGroups: [String(f.G2._id)] });
            assert.equal(created.status, 201);
            await Term.updateOne({ _id: f.term._id }, { swapDeadline: new Date(Date.now() - 1000) });
            const mine = await api("s1", "GET", path("s1"));
            assert.equal(mine.body.swapRequests[0].status, "Expired");
            assert.equal((await notes("s1", "swap_expired")).length, 1);
            const late = await api("s2", "POST", path("s2", `/${created.body.swapRequest.id}/complete`));
            assert.equal(late.status, 403);
        });

        await t.test("121: open advising schedules trigger one reminder per window", async () => {
            await fixture();
            const first = await runAdvisingDeadlineReminders();
            assert.equal(first.openSchedules, 1);
            assert.equal((await notes("advisor", "advising_deadline_reminder")).length, 1);
            assert.equal((await notes("coordinator", "advising_deadline_reminder")).length, 1);
            await runAdvisingDeadlineReminders();
            assert.equal((await notes("advisor", "advising_deadline_reminder")).length, 1, "reminder must not repeat");

            const manual = await api("coordinator", "POST", "/notifications/reminders/run", {});
            assert.equal(manual.status, 200);
            assert.equal((await api("s1", "POST", "/notifications/reminders/run", {})).status, 403);
        });
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect();
        await repl.stop();
        process.env.JWT_SECRET = previousSecret;
    }
});
