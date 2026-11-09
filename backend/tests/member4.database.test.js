// Opt-in only. This test starts its OWN temporary replica set. It never reads
// .env or MONGO_URI and never connects to the application's database.
const test = require("node:test");
const assert = require("node:assert/strict");

test("Member 4 HTTP workflows on an isolated MongoDB replica set", { skip: process.env.MATRIX_MEMBER4_DB_TEST !== "1", timeout: 900000 }, async t => {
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
    const Schedule = require("../models/Schedule");
    const Record = require("../models/AcademicRecord");
    const Removal = require("../models/MandatoryRemovalRequest");
    const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { downloadDir: require("node:path").resolve(__dirname, "../../.cache/mongodb") } });
    let server;
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = randomUUID();
    try {
        await mongoose.connect(repl.getUri(), { dbName: `member4_test_${randomUUID().replaceAll("-", "")}` });
        const app = express(); app.use(express.json());
        app.use("/api/students", require("../routes/studentRoutes"));
        app.use("/api/workflow-requests", require("../routes/workflowRequestRoutes"));
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
        server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
        const base = `http://127.0.0.1:${server.address().port}/api`;
        let f;
        async function api(role, method, path, body) {
            const headers = { "Content-Type": "application/json" };
            if (role) headers.Authorization = `Bearer ${jwt.sign({ id: f.users[role]._id, jti: randomUUID() }, process.env.JWT_SECRET)}`;
            const response = await fetch(base + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
            return { status: response.status, body: await response.json() };
        }
        async function fixture() {
            for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
            const users = {};
            for (const [key, role] of Object.entries({ advisor: "advisor", foreign: "advisor", coordinator: "coordinator", administrator: "administrator", student: "advising_student" })) {
                users[key] = await User.create({ fullName: key === "advisor" ? "Test Advisor" : key, email: `${key}@guc.edu.eg`, password: "test-only-unused", role, isInAdvisingSystem: role === "advisor" });
            }
            const student = await Student.create({ user: users.student._id, studentId: "99-00001", studentType: "advising", major: "CSEN", currentSemester: 3, studyGroup: 1,
                gpa: 2, academicStanding: "Good Academic Standing", assignedAdvisor: users.advisor._id, workflowStatus: "Draft" });
            const termValues = { academicYear: "2090/2091", termStart: "2090-01-01", termEnd: "2090-12-31", teachingStart: "2090-02-01", teachingEnd: "2090-12-01", advisingDeadline: "2090-12-01", swapDeadline: "2090-12-01" };
            const term = await Term.create({ ...termValues, season: "Winter", isActive: true });
            const otherTerm = await Term.create({ ...termValues, academicYear: "2089/2090", season: "Spring" });
            const m = await Course.create({ code: "TEST101", name: "Mandatory", creditHours: 4, courseType: "core", majors: ["CSEN"], recommendedSemester: 3, offeringSeasons: ["Winter", "Spring"] });
            const n = await Course.create({ code: "TEST102", name: "Optional", creditHours: 3, courseType: "core", majors: ["CSEN"], recommendedSemester: 3, offeringSeasons: ["Winter", "Spring"] });
            const slot = { type: "lecture", groupNumber: "1", day: "Sunday", startTime: "10:00", endTime: "11:00", room: "TEST", maximumCapacity: 2 };
            const om = await Offering.create({ course: m._id, term: term._id, isPublished: true, eligibleMajors: ["CSEN"], eligibleSemesters: [3], slots: [{ ...slot, assignedStudentCount: 1 }] });
            const on = await Offering.create({ course: n._id, term: term._id, isPublished: true, eligibleMajors: ["CSEN"], eligibleSemesters: [3], slots: [{ ...slot, day: "Monday" }] });
            await Record.create({ student: student._id, course: m._id, term: otherTerm._id, status: "failed" });
            const courses = [{ course: m._id, offering: om._id, selectedSlots: [om.slots[0]._id], mandatory: true }];
            const schedule = await Schedule.create({ student: student._id, term: term._id, scheduleType: "advising", createdBy: users.advisor._id, courses, selectedCreditHours: 4, allowedCreditHours: 34 });
            f = { users, student, term, otherTerm, m, n, om, on, schedule, courses };
            return f;
        }
        const draftPath = () => `/students/${f.student.studentId}/advising-draft?term=${f.term._id}`;
        const submit = () => ({ term: String(f.term._id), course: String(f.m._id), removalCase: "first_makeup", reason: "Eligible for makeup" });
        async function pending(extra = {}) { return Removal.create({ student: f.student._id, course: f.m._id, term: f.term._id, advisor: f.users.advisor._id, reason: "Test reason", removalCase: "first_makeup", ...extra }); }
        const decisionPath = request => `/workflow-requests/mandatory-removals/request/${request._id}`;

        await t.test("advisor submission enforces assignment, role, reason and pending uniqueness", async () => {
            await fixture(); const path = `/workflow-requests/mandatory-removals/${f.student.studentId}`;
            assert.equal((await api(null, "POST", path, submit())).status, 401);
            for (const role of ["student", "coordinator", "administrator", "foreign"]) assert.equal((await api(role, "POST", path, submit())).status, 403);
            assert.equal((await api("advisor", "POST", path, { ...submit(), reason: "  " })).status, 400);
            assert.equal((await api("advisor", "POST", path, { ...submit(), removalCase: "restricted_pair" })).status, 409);
            const results = await Promise.all([api("advisor", "POST", path, submit()), api("advisor", "POST", path, submit())]);
            assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
            assert.equal(await Removal.countDocuments({ status: "Pending" }), 1);
        });
        await t.test("coordinator list searches every field, combines filters and opens details", async () => {
            await fixture(); const request = await pending({ submittedAt: new Date("2026-05-10T23:59:59Z") });
            await pending({ status: "Rejected", submittedAt: new Date("2026-05-11T00:00:00Z") });
            for (const search of [f.student.studentId, f.m.code, "Test Advisor", "advisor@guc.edu.eg"]) {
                const r = await api("coordinator", "GET", `/workflow-requests/mandatory-removals?search=${encodeURIComponent(search)}&status=Pending&advisor=${f.users.advisor._id}&from=2026-05-10&to=2026-05-10`);
                assert.equal(r.status, 200); assert.equal(r.body.total, 1); assert.equal(r.body.requests[0]._id, String(request._id));
            }
            assert.equal((await api("advisor", "GET", "/workflow-requests/mandatory-removals")).status, 403);
            assert.equal((await api("coordinator", "GET", decisionPath(request))).body.request.reason, "Test reason");
            assert.equal((await api("advisor", "GET", decisionPath(request))).status, 403);
        });
        await t.test("HTTP submission applies second-makeup failure counts and the strict 157-hour boundary", async () => {
            await fixture(); const path = `/workflow-requests/mandatory-removals/${f.student._id}`;
            await Record.create({ student: f.student._id, course: f.m._id, term: f.otherTerm._id, status: "failed", assessmentPeriod: "First Makeup" });
            assert.equal((await api("advisor", "POST", path, { ...submit(), removalCase: "second_makeup" })).status, 201);
            await Removal.deleteMany({});
            const third = await Course.create({ code: "TEST103", name: "Third", creditHours: 3, courseType: "core", majors: ["CSEN"], offeringSeasons: ["Winter"] });
            for (const course of [f.n, third]) await Record.create({ student: f.student._id, course: course._id, term: f.otherTerm._id, status: "failed" });
            assert.equal((await api("advisor", "POST", path, { ...submit(), removalCase: "second_makeup" })).status, 409);
            await Student.updateOne({ _id: f.student._id }, { $set: { completedCreditHours: 157 } });
            assert.equal((await api("advisor", "POST", path, { ...submit(), removalCase: "deferral_hours" })).status, 409);
            await Student.updateOne({ _id: f.student._id }, { $set: { completedCreditHours: 158 } });
            assert.equal((await api("advisor", "POST", path, { ...submit(), removalCase: "deferral_hours" })).status, 201);
        });
        await t.test("decisions require coordinator and a response note; rejection keeps draft and mandatory list", async () => {
            await fixture(); const request = await pending();
            for (const role of ["advisor", "administrator", "student"]) assert.equal((await api(role, "PATCH", decisionPath(request), { status: "Approved", responseNote: "ok" })).status, 403);
            assert.equal((await api("coordinator", "PATCH", decisionPath(request), { status: "Approved", responseNote: "  " })).status, 400);
            assert.equal((await api("coordinator", "PATCH", decisionPath(request), { status: "Rejected", responseNote: "Keep mandatory" })).status, 200);
            const draft = await api("advisor", "GET", draftPath());
            assert.equal(draft.body.mandatoryCourses.length, 1); assert.equal(draft.body.schedule.courses.length, 1);
            assert.equal(draft.body.schedule.version, 1);
            assert.equal((await Offering.findById(f.om._id)).slots[0].assignedStudentCount, 1);
        });
        await t.test("approval cleans only this student/term, resets review, updates totals and releases seats", async () => {
            await fixture(); const request = await pending();
            await Schedule.updateOne({ _id: f.schedule._id }, { $set: { status: "Ready for Student Review" } });
            const otherOffering = await Offering.create({ course: f.m._id, term: f.otherTerm._id, isPublished: true,
                eligibleMajors: ["CSEN"], eligibleSemesters: [3], slots: [{ type: "lecture", groupNumber: "1", day: "Sunday", startTime: "10:00", endTime: "11:00", room: "TEST", maximumCapacity: 2, assignedStudentCount: 1 }] });
            await Schedule.create({ student: f.student._id, term: f.otherTerm._id, scheduleType: "advising", createdBy: f.users.advisor._id,
                courses: [{ course: f.m._id, offering: otherOffering._id, selectedSlots: [otherOffering.slots[0]._id], mandatory: true }] });
            const otherStudent = await Student.create({ user: new mongoose.Types.ObjectId(), studentId: "99-00002", studentType: "advising", major: "CSEN", currentSemester: 3,
                studyGroup: 1, gpa: 2, academicStanding: "Good Academic Standing", workflowStatus: "Draft" });
            await Schedule.create({ student: otherStudent._id, term: f.term._id, scheduleType: "advising", createdBy: f.users.advisor._id, courses: f.courses });
            await Offering.updateOne({ _id: f.om._id }, { $set: { "slots.0.assignedStudentCount": 2 } });
            assert.equal((await api("coordinator", "PATCH", decisionPath(request), { status: "Approved", responseNote: "Makeup permitted" })).status, 200);
            const draft = (await api("advisor", "GET", draftPath())).body;
            assert.equal(draft.mandatoryCourses.length, 0); assert.equal(draft.schedule.courses.length, 0);
            assert.equal(draft.schedule.selectedCreditHours, 0); assert.equal(draft.schedule.extraCreditHours, 0);
            assert.equal(draft.schedule.status, "Draft"); assert.equal(draft.schedule.version, 2); assert.equal(draft.policyVersion, 1);
            // The other student keeps their seat and schedule.
            assert.equal((await Offering.findById(f.om._id)).slots[0].assignedStudentCount, 1);
            assert.equal((await Schedule.findOne({ student: otherStudent._id })).courses.length, 1);
            assert.equal((await Offering.findById(otherOffering._id)).slots[0].assignedStudentCount, 1);
            assert.equal((await Schedule.findOne({ term: f.otherTerm._id })).courses.length, 1);
            const other = await api("advisor", "GET", `/students/${f.student._id}/advising-draft?term=${f.otherTerm._id}`);
            assert.equal(other.body.mandatoryCourses.length, 1);
            await Schedule.deleteOne({ term: f.otherTerm._id });
        });
        await t.test("approval releases a draft's last reserved seat and leaves processed schedules intact", async () => {
            await fixture(); let request = await pending();
            assert.equal((await api("coordinator", "PATCH", decisionPath(request), { status: "Approved", responseNote: "ok" })).status, 200);
            assert.equal((await Offering.findById(f.om._id)).slots[0].assignedStudentCount, 0);
            await fixture(); request = await pending();
            await Schedule.updateOne({ _id: f.schedule._id }, { $set: { status: "Processed" } });
            assert.equal((await api("coordinator", "PATCH", decisionPath(request), { status: "Approved", responseNote: "ok" })).status, 200);
            assert.equal((await Schedule.findById(f.schedule._id)).courses.length, 1);
            assert.equal((await Offering.findById(f.om._id)).slots[0].assignedStudentCount, 1);
        });
        await t.test("legacy pending requests require explicit scope and the candidate list respects the selected term", async () => {
            await fixture(); const request = await pending({ term: null });
            assert.equal((await api("coordinator", "PATCH", decisionPath(request), { status: "Approved", responseNote: "ok" })).status, 409);
            assert.equal((await api("coordinator", "PATCH", decisionPath(request), { status: "Approved", responseNote: "ok", term: String(f.term._id) })).status, 200);
            const path = `/students/${f.student._id}/mandatory-course-candidates`;
            assert.equal((await api("advisor", "GET", `${path}?term=${f.term._id}`)).body.count, 0);
            assert.equal((await api("advisor", "GET", `${path}?term=${f.otherTerm._id}`)).body.count, 1);
        });
        await t.test("cleanup failure rolls back the decision, revision and draft", async () => {
            await fixture(); const request = await pending();
            await Offering.deleteOne({ _id: f.om._id });
            const r = await api("coordinator", "PATCH", decisionPath(request), { status: "Approved", responseNote: "ok" });
            assert.equal(r.status, 409);
            assert.equal((await Removal.findById(request._id)).status, "Pending");
            assert.equal((await Student.findById(f.student._id)).advisingRevision, 0);
            assert.equal((await Schedule.findById(f.schedule._id)).version, 1);
            assert.equal((await Schedule.findById(f.schedule._id)).courses.length, 1);
        });
        await t.test("concurrent decisions resolve once and stale draft saves cannot restore the course", async () => {
            await fixture(); const request = await pending();
            const draft = (await api("advisor", "GET", draftPath())).body;
            const results = await Promise.all([1, 2].map(() => api("coordinator", "PATCH", decisionPath(request), { status: "Approved", responseNote: "ok" })));
            assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
            const stale = await api("advisor", "PUT", draftPath(), { term: String(f.term._id), version: draft.schedule.version, policyVersion: draft.policyVersion,
                courses: [{ offering: String(f.om._id), selectedSlots: [String(f.om.slots[0]._id)] }] });
            assert.equal(stale.status, 409);
            assert.equal((await Schedule.findById(f.schedule._id)).courses.length, 0);
        });
        await t.test("approval without a draft invalidates an already-open new-draft editor", async () => {
            await fixture(); await Schedule.deleteOne({ _id: f.schedule._id });
            const draft = (await api("advisor", "GET", draftPath())).body;
            const request = await pending();
            assert.equal((await api("coordinator", "PATCH", decisionPath(request), { status: "Approved", responseNote: "ok" })).status, 200);
            const stale = await api("advisor", "PUT", draftPath(), { term: String(f.term._id), version: 0, policyVersion: draft.policyVersion, courses: [] });
            assert.equal(stale.status, 409); assert.equal(await Schedule.countDocuments({}), 0);
        });
        await t.test("a simultaneous save and approval cannot restore the approved course", async () => {
            await fixture(); const request = await pending();
            const body = { term: String(f.term._id), version: 1, policyVersion: 0, courses: [
                { offering: String(f.om._id), selectedSlots: [String(f.om.slots[0]._id)] },
                { offering: String(f.on._id), selectedSlots: [String(f.on.slots[0]._id)] }
            ] };
            const [save, decision] = await Promise.all([
                api("advisor", "PUT", draftPath(), body),
                api("coordinator", "PATCH", decisionPath(request), { status: "Approved", responseNote: "ok" })
            ]);
            assert.equal(decision.status, 200); assert.ok([200, 409].includes(save.status));
            const schedule = await Schedule.findById(f.schedule._id);
            assert.ok(!schedule.courses.some(c => String(c.course) === String(f.m._id)));
            assert.equal((await Offering.findById(f.om._id)).slots[0].assignedStudentCount, 0);
        });
        await t.test("concurrent draft writers cannot both reserve the final optional-course seat", async () => {
            await fixture();
            const otherStudent = await Student.create({ user: new mongoose.Types.ObjectId(), studentId: "99-00002", studentType: "advising", major: "CSEN", currentSemester: 3,
                studyGroup: 1, gpa: 2, academicStanding: "Good Academic Standing", assignedAdvisor: f.users.advisor._id, workflowStatus: "Draft" });
            await Offering.updateOne({ _id: f.on._id }, { $set: { "slots.0.maximumCapacity": 1 } });
            const n = { offering: String(f.on._id), selectedSlots: [String(f.on.slots[0]._id)] };
            const results = await Promise.all([
                api("advisor", "PUT", draftPath(), { term: String(f.term._id), version: 1, policyVersion: 0,
                    courses: [{ offering: String(f.om._id), selectedSlots: [String(f.om.slots[0]._id)] }, n] }),
                api("advisor", "PUT", `/students/${otherStudent.studentId}/advising-draft`, { term: String(f.term._id), version: 0, policyVersion: 0, courses: [n] })
            ]);
            assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
            assert.equal((await Offering.findById(f.on._id)).slots[0].assignedStudentCount, 1);
            assert.equal(await Schedule.countDocuments({ "courses.offering": f.on._id }), 1);
        });
        await t.test("draft add/remove uses shared eligibility, assignment and mandatory protections", async () => {
            await fixture();
            assert.equal((await api("foreign", "GET", draftPath())).status, 403);
            assert.equal((await api("student", "GET", draftPath())).status, 403);
            let draft = (await api("advisor", "GET", draftPath())).body;
            const body = courses => ({ term: String(f.term._id), version: draft.schedule.version, policyVersion: draft.policyVersion, courses });
            assert.equal((await api("advisor", "PUT", draftPath(), body([]))).status, 409);
            const m = { offering: String(f.om._id), selectedSlots: [String(f.om.slots[0]._id)] };
            const n = { offering: String(f.on._id), selectedSlots: [String(f.on.slots[0]._id)] };
            await Course.updateOne({ _id: f.n._id }, { $set: { prerequisites: [new mongoose.Types.ObjectId()] } });
            assert.equal((await api("advisor", "PUT", draftPath(), body([m, n]))).status, 409);
            await Course.updateOne({ _id: f.n._id }, { $set: { prerequisites: [] } });
            assert.equal((await api("advisor", "PUT", draftPath(), body([m, n]))).status, 200);
            assert.equal((await Offering.findById(f.on._id)).slots[0].assignedStudentCount, 1);
            draft = (await api("coordinator", "GET", draftPath())).body;
            assert.equal((await api("coordinator", "PUT", draftPath(), body([m]))).status, 200);
            assert.equal((await Offering.findById(f.on._id)).slots[0].assignedStudentCount, 0);
            assert.equal((await Schedule.findById(f.schedule._id)).selectedCreditHours, 4);
        });
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect(); await repl.stop();
        if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
    }
});
