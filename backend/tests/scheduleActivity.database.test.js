// Requirements 123-126. Opt-in only: `npm run test:activity:db`.
// Starts its OWN temporary MongoDB replica set; never reads .env or touches the app database.
const test = require("node:test");
const assert = require("node:assert/strict");

test("Schedule activity history (123-126) on an isolated MongoDB", { skip: process.env.MATRIX_ACTIVITY_DB_TEST !== "1", timeout: 900000 }, async t => {
    const { MongoMemoryReplSet } = require("mongodb-memory-server");
    const mongoose = require("mongoose");
    const express = require("express");
    const jwt = require("jsonwebtoken");
    const { randomUUID } = require("node:crypto");
    const User = require("../models/User");
    const Student = require("../models/Student");
    const Term = require("../models/AcademicTerm");
    const Schedule = require("../models/Schedule");
    const Activity = require("../models/ScheduleActivity");

    const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { downloadDir: require("node:path").resolve(__dirname, "../../.cache/mongodb") } });
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = randomUUID();
    let server;
    try {
        await mongoose.connect(repl.getUri(), { dbName: "activity_test" });
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
        const app = express();
        app.use(express.json());
        app.use("/api/student-schedules", require("../routes/studentScheduleRoutes"));
        app.use("/api/schedule-activities", require("../routes/scheduleActivityRoutes"));
        server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
        const base = `http://127.0.0.1:${server.address().port}/api`;
        let f;
        async function call(who, method, path, body, raw = false) {
            const headers = { "Content-Type": "application/json" };
            if (who) headers.Authorization = `Bearer ${jwt.sign({ id: f.users[who]._id, jti: randomUUID() }, process.env.JWT_SECRET)}`;
            const response = await fetch(base + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
            return { status: response.status, headers: response.headers, body: raw ? await response.text() : await response.json() };
        }
        const list = (who, query = "") => call(who, "GET", `/schedule-activities${query}`);
        const studentIds = r => r.body.activities.map(a => a.studentId).sort();

        async function fixture() {
            for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
            const users = {};
            const accounts = {
                coordinator: ["coordinator", "Mariam Abdelrahman", "mariam.abdelrahman@guc.edu.eg"],
                admin: ["administrator", "Omar El Sherif", "omar.elsherif@guc.edu.eg"],
                ahmed: ["advisor", "Ahmed Hassan", "ahmed.hassan@guc.edu.eg"],
                noha: ["advisor", "Noha Hamid", "noha.hamid@guc.edu.eg"],
                fares: ["advising_student", "Fares", "fares@student.guc.edu.eg"],
                hana: ["advising_student", "Hana", "hana@student.guc.edu.eg"],
                normal: ["normal_student", "Normal", "normal@student.guc.edu.eg"]
            };
            for (const [key, [role, fullName, email]] of Object.entries(accounts)) {
                users[key] = await User.create({ fullName, email, password: "unused", role, isInAdvisingSystem: role === "advisor" });
            }
            const student = (user, studentId, studentType, advisor) => Student.create({
                user: user._id, studentId, studentType, major: "CSEN", currentSemester: 5, studyGroup: 1, gpa: 2.5,
                academicStanding: "Good Academic Standing", assignedAdvisor: advisor?._id || null,
                workflowStatus: studentType === "advising" ? "Processed" : "Schedule Assigned"
            });
            const students = {
                fares: await student(users.fares, "64-10001", "advising", users.ahmed),
                hana: await student(users.hana, "64-10002", "advising", users.noha),
                normal: await student(users.normal, "64-10006", "normal")
            };
            const term = await Term.create({ academicYear: "2098/2099", season: "Winter", isActive: true, termStart: "2098-09-01", termEnd: "2099-01-31",
                teachingStart: "2098-09-20", teachingEnd: "2099-01-14", advisingDeadline: "2099-01-01", swapDeadline: "2099-01-01" });
            const schedule = (s, scheduleType, status, version) => Schedule.create({ student: s._id, term: term._id, scheduleType, status, version, createdBy: users.ahmed._id, courses: [] });
            const schedules = {
                fares: await schedule(students.fares, "advising", "Processed", 2),
                hana: await schedule(students.hana, "advising", "Draft", 4),
                normal: await schedule(students.normal, "standard", "Processed", 1)
            };
            const entry = (s, sch, action, version, staff, performedAt, reopeningReason = null) => ({
                student: s._id, schedule: sch._id, action, scheduleVersion: version, performedBy: staff._id,
                staffName: staff.fullName, staffEmail: staff.email, staffRole: staff.role, reopeningReason, performedAt: new Date(performedAt)
            });
            await Activity.insertMany([
                entry(students.hana, schedules.hana, "Processed", 2, users.noha, "2026-03-01T10:00:00Z"),
                entry(students.hana, schedules.hana, "Reopened", 3, users.coordinator, "2026-03-05T23:30:00Z", "=HYPERLINK(\"x\") \"quoted\""),
                entry(students.fares, schedules.fares, "Processed", 2, users.ahmed, "2026-03-10T08:00:00Z"),
                // Normal students are outside the advising history.
                entry(students.normal, schedules.normal, "Processed", 1, users.coordinator, "2026-03-02T08:00:00Z")
            ]);
            f = { users, students, schedules, term };
        }

        await t.test("123: access, automatic recording and per-student history", async () => {
            await fixture();
            assert.equal((await list(null)).status, 401);
            for (const who of ["ahmed", "fares", "normal"]) assert.equal((await list(who)).status, 403, who);

            // Reopening through the real workflow records an entry automatically.
            const reopen = await call("ahmed", "PATCH", "/student-schedules/64-10001/status", { status: "Reopened", reason: "  Prerequisite failed in makeup  " });
            assert.equal(reopen.status, 200, JSON.stringify(reopen.body));

            for (const who of ["coordinator", "admin"]) {
                const all = await list(who);
                assert.equal(all.status, 200);
                assert.equal(all.body.total, 4, "all advising students, normal students excluded");
                assert.deepEqual(studentIds(all), ["64-10001", "64-10001", "64-10002", "64-10002"]);
            }
            const newest = (await list("coordinator")).body.activities[0];
            assert.equal(newest.studentId, "64-10001");
            assert.equal(newest.action, "Reopened");
            assert.equal(newest.scheduleVersion, 3);
            assert.equal(newest.staffName, "Ahmed Hassan");
            assert.equal(newest.staffEmail, "ahmed.hassan@guc.edu.eg");
            assert.equal(newest.staffRole, "advisor");
            assert.equal(newest.reopeningReason, "Prerequisite failed in makeup");
            assert.equal(newest.term, "Winter 2098/2099");
            assert.ok(Date.now() - new Date(newest.performedAt).getTime() < 60000);
            assert.equal((await list("coordinator")).body.activities.find(a => a.action === "Processed").reopeningReason, null);

            // History from a selected student's advising details.
            const hana = await list("coordinator", "?student=64-10002");
            assert.deepEqual(studentIds(hana), ["64-10002", "64-10002"]);
            assert.equal((await list("coordinator", `?student=${f.students.hana._id}`)).body.total, 2);
            assert.equal((await list("coordinator", "?student=64-10006")).body.total, 0, "normal student");
            assert.equal((await list("coordinator", "?student=99-99999")).body.total, 0);
        });

        await t.test("124: filter by action type and date range", async () => {
            await fixture();
            assert.deepEqual(studentIds(await list("coordinator", "?action=Reopened")), ["64-10002"]);
            assert.equal((await list("coordinator", "?action=Processed")).body.total, 2);
            assert.deepEqual(studentIds(await list("coordinator", "?from=2026-03-05&to=2026-03-05")), ["64-10002"], "end date is inclusive");
            assert.deepEqual(studentIds(await list("coordinator", "?from=2026-03-06")), ["64-10001"]);
            assert.deepEqual(studentIds(await list("coordinator", "?to=2026-03-04")), ["64-10002"]);
            assert.equal((await list("coordinator", "?action=Processed&from=2026-03-02&to=2026-03-31")).body.total, 1);
            assert.equal((await list("coordinator", "?student=64-10002&action=Processed")).body.total, 1);
            for (const bad of ["?action=Deleted", "?from=2026-02-30", "?from=03/01/2026", "?from=2026-03-10&to=2026-03-01", "?page=0"]) {
                assert.equal((await list("coordinator", bad)).status, 400, bad);
            }
        });

        await t.test("125: search by student ID, staff name or GUC email", async () => {
            await fixture();
            const search = q => list("coordinator", `?search=${encodeURIComponent(q)}`);
            assert.deepEqual(studentIds(await search("64-10002")), ["64-10002", "64-10002"]);
            assert.deepEqual(studentIds(await search("10001")), ["64-10001"], "partial student ID");
            assert.deepEqual(studentIds(await search("ahmed hassan")), ["64-10001"], "staff name, case-insensitive");
            assert.deepEqual(studentIds(await search("NOHA")), ["64-10002"]);
            assert.deepEqual(studentIds(await search("mariam.abdelrahman@guc.edu.eg")), ["64-10002"], "staff GUC email");
            assert.equal((await search("64-10006")).body.total, 0, "normal students stay excluded");
            assert.equal((await search(".*")).body.total, 0, "regex characters are literal");
            assert.equal((await search("x".repeat(201))).status, 400);
            assert.equal((await list("coordinator", "?search=guc.edu.eg&action=Reopened")).body.total, 1, "search combines with filters");
        });

        await t.test("126: export the displayed history as CSV", async () => {
            await fixture();
            assert.equal((await call(null, "GET", "/schedule-activities/export", null, true)).status, 401);
            assert.equal((await call("ahmed", "GET", "/schedule-activities/export", null, true)).status, 403);

            const all = await call("admin", "GET", "/schedule-activities/export", null, true);
            assert.equal(all.status, 200);
            assert.match(all.headers.get("content-type"), /text\/csv/);
            assert.match(all.headers.get("content-disposition"), /attachment; filename="schedule-activity-\d{4}-\d{2}-\d{2}\.csv"/);
            const lines = all.body.replace(/^﻿/, "").trim().split("\r\n");
            assert.equal(lines[0], '"Student ID","Student name","Action","Schedule version","Term","Staff name","Staff GUC email","Staff role","Date and time (UTC)","Reopening reason"');
            assert.equal(lines.length, 1 + 3, "header plus every advising entry");
            assert.ok(lines[1].startsWith('"64-10001","Fares","Processed","2","Winter 2098/2099","Ahmed Hassan","ahmed.hassan@guc.edu.eg","advisor","2026-03-10 08:00:00"'), lines[1]);
            assert.ok(lines.some(l => l.includes('"\'=HYPERLINK(""x"") ""quoted"""')), "quotes escaped and formulas neutralized");

            const filtered = await call("coordinator", "GET", "/schedule-activities/export?action=Reopened&search=mariam", null, true);
            const filteredLines = filtered.body.replace(/^﻿/, "").trim().split("\r\n");
            assert.equal(filteredLines.length, 2, "export matches the displayed filters");
            assert.ok(filteredLines[1].includes('"Reopened"'));
            assert.equal((await call("coordinator", "GET", "/schedule-activities/export?action=Nope", null, true)).status, 400);
            const empty = await call("coordinator", "GET", "/schedule-activities/export?student=99-99999", null, true);
            assert.equal(empty.body.replace(/^﻿/, "").trim().split("\r\n").length, 1, "header only");
        });
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect();
        await repl.stop();
        process.env.JWT_SECRET = previousSecret;
    }
});
