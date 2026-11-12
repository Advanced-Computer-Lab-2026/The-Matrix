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
        await t.test("restricted sequence pairs appear in the draft, submit below 157 hours, and are approved with cleanup", async () => {
            await fixture();
            await Course.updateOne({ _id: f.m._id }, { $set: { code: "ELCT301", name: "Electric Circuits I" } });
            await Course.updateOne({ _id: f.n._id }, { $set: { code: "ELCT401", name: "Electric Circuits II" } });
            await Record.create({ student: f.student._id, course: f.n._id, term: f.otherTerm._id, status: "failed" });
            const draft = await api("advisor", "GET", draftPath());
            assert.equal(draft.status, 200);
            const target = draft.body.mandatoryCourses.find(c => c._id === String(f.m._id));
            assert.ok(target.removalCases.includes("restricted_pair"));
            assert.equal(target.restrictedPairs[0].code, "ELCT401");
            const path = `/workflow-requests/mandatory-removals/${f.student.studentId}`;
            const body = { ...submit(), removalCase: "restricted_pair", pairedCourse: String(f.n._id) };
            assert.equal((await api("advisor", "POST", path, { ...body, pairedCourse: String(f.m._id) })).status, 409);
            const created = await api("advisor", "POST", path, body);
            assert.equal(created.status, 201, JSON.stringify(created.body));
            const details = await api("coordinator", "GET", decisionPath(created.body.request));
            assert.equal(details.body.request.pairedCourse.code, "ELCT401");
            const approved = await api("coordinator", "PATCH", decisionPath(created.body.request), { status: "Approved", responseNote: "Postpone Circuits I" });
            assert.equal(approved.status, 200, JSON.stringify(approved.body));
            const after = await api("advisor", "GET", draftPath());
            assert.ok(!after.body.mandatoryCourses.some(c => c._id === String(f.m._id)));
            assert.equal(after.body.schedule.courses.length, 0);
        });
        await t.test("ELCT201 Digital Logic and ELCT301 Circuits I do not qualify by department prefix alone", async () => {
            await fixture();
            await Course.updateOne({ _id: f.m._id }, { $set: { code: "ELCT301", name: "Electric Circuits I" } });
            await Course.updateOne({ _id: f.n._id }, { $set: { code: "ELCT201", name: "Digital Logic Design" } });
            await Record.create({ student: f.student._id, course: f.n._id, term: f.otherTerm._id, status: "failed" });
            const draft = await api("advisor", "GET", draftPath());
            for (const course of draft.body.mandatoryCourses) {
                assert.deepEqual(course.restrictedPairs, []);
                assert.ok(!course.removalCases.includes("restricted_pair"));
            }
            const response = await api("advisor", "POST", `/workflow-requests/mandatory-removals/${f.student.studentId}`,
                { ...submit(), removalCase: "restricted_pair", pairedCourse: String(f.n._id) });
            assert.equal(response.status, 409);
            assert.equal(await Removal.countDocuments({ removalCase: "restricted_pair" }), 0);
        });
        await t.test("restricted pairs are checked again at approval and are scoped to the selected term", async () => {
            await fixture();
            await Course.updateOne({ _id: f.m._id }, { $set: { code: "MATH103", name: "Maths" } });
            await Course.updateOne({ _id: f.n._id }, { $set: { code: "MATH203", name: "Mathematics I" } });
            await Record.create({ student: f.student._id, course: f.n._id, term: f.otherTerm._id, status: "failed" });
            const path = `/workflow-requests/mandatory-removals/${f.student.studentId}`;
            const body = { ...submit(), removalCase: "restricted_pair", pairedCourse: String(f.n._id) };
            await Offering.updateOne({ _id: f.on._id }, { $set: { term: f.otherTerm._id } });
            assert.equal((await api("advisor", "POST", path, body)).status, 409);
            await Offering.updateOne({ _id: f.on._id }, { $set: { term: f.term._id } });
            const created = await api("advisor", "POST", path, body);
            assert.equal(created.status, 201);
            await Record.create({ student: f.student._id, course: f.n._id, term: f.term._id, status: "completed" });
            const result = await api("coordinator", "PATCH", decisionPath(created.body.request), { status: "Approved", responseNote: "Try stale pair" });
            assert.equal(result.status, 409);
            assert.equal((await Removal.findById(created.body.request._id)).status, "Pending");
            assert.equal((await Schedule.findById(f.schedule._id)).courses.length, 1);
        });
        await t.test("Physics III practical and theoretical are not a restricted removal pair", async () => {
            await fixture();
            await Course.updateOne({ _id: f.m._id }, { $set: { code: "PHYSP301", name: "Physics III (p)" } });
            await Course.updateOne({ _id: f.n._id }, { $set: { code: "PHYST301", name: "Physics III (t)" } });
            await Record.create({ student: f.student._id, course: f.n._id, term: f.otherTerm._id, status: "failed" });
            const draft = await api("advisor", "GET", draftPath());
            assert.ok(draft.body.mandatoryCourses.every(c => !c.removalCases.includes("restricted_pair")));
            const result = await api("advisor", "POST", `/workflow-requests/mandatory-removals/${f.student.studentId}`,
                { ...submit(), removalCase: "restricted_pair", pairedCourse: String(f.n._id) });
            assert.equal(result.status, 409);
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
        async function makeupFixture(period = "First Makeup", failures = 2) {
            await fixture();
            const courses = [f.m, f.n];
            for (const suffix of [3, 4, 5, 6, 7]) courses.push(await Course.create({ code: `MAKEUP${suffix}`, name: `Subject ${suffix}`,
                creditHours: 3, courseType: "core", majors: ["CSEN"], offeringSeasons: ["Winter"] }));
            await Record.deleteMany({ student: f.student._id });
            for (let i = 0; i < 4; i++) await Record.create({ student: f.student._id, course: courses[i]._id,
                term: f.otherTerm._id, status: i < failures ? "failed" : "completed", assessmentPeriod: period });
            await Record.create({ student: f.student._id, course: courses[4]._id, term: f.otherTerm._id, status: "completed", assessmentPeriod: "First Makeup" });
            await Record.create({ student: f.student._id, course: courses[5]._id, term: f.otherTerm._id, status: "failed", assessmentPeriod: "Regular" });
            await Record.create({ student: new mongoose.Types.ObjectId(), course: courses[5]._id, term: f.otherTerm._id, status: "failed", assessmentPeriod: "First Makeup" });
            await Record.create({ student: f.student._id, course: courses[6]._id, term: f.otherTerm._id, status: "completed", assessmentPeriod: "First Makeup" });
            const path = `/workflow-requests/mandatory-removals/${f.student.studentId}`;
            const body = i => ({ ...submit(), course: String(courses[i]._id), removalCase: period === "First Makeup" ? "second_makeup" : "first_makeup" });
            return { courses, path, body };
        }
        await t.test("Second Makeup HTTP: only the two failed First Makeup courses qualify", async () => {
            const { courses, path, body } = await makeupFixture();
            const before = await api("advisor", "GET", draftPath());
            assert.equal(before.body.secondMakeupSelection.count, 0);
            for (const course of courses.slice(0, 2)) assert.ok(before.body.mandatoryCourses.find(c => c._id === String(course._id)).removalCases.includes("second_makeup"));
            for (const i of [2, 3, 4, 5, 6]) assert.equal((await api("advisor", "POST", path, body(i))).status, 409);
            assert.equal((await api("advisor", "POST", path, { ...body(0), courses: courses.slice(0, 4).map(c => String(c._id)) })).status, 400);
            assert.equal((await api("advisor", "POST", path, { ...body(0), course: courses.slice(0, 4).map(c => String(c._id)) })).status, 400);
            const one = await api("advisor", "POST", path, body(1));
            assert.equal(one.status, 201, JSON.stringify(one.body));
            assert.equal((await api("advisor", "GET", draftPath())).body.secondMakeupSelection.count, 1);
            const two = await api("advisor", "POST", path, body(0));
            assert.equal(two.status, 201);
            for (const i of [2, 3]) assert.equal((await api("advisor", "POST", path, body(i))).status, 409);
            const full = await api("advisor", "GET", draftPath());
            assert.equal(full.body.secondMakeupSelection.count, 2);
            assert.ok(full.body.mandatoryCourses.every(c => !c.removalCases.includes("second_makeup")));
            assert.equal((await api("coordinator", "PATCH", decisionPath(one.body.request), { status: "Approved", responseNote: "Eligible" })).status, 200);
            assert.equal((await api("advisor", "POST", path, body(2))).status, 409);
            assert.equal((await api("coordinator", "PATCH", decisionPath(two.body.request), { status: "Rejected", responseNote: "Use another subject" })).status, 200);
            assert.equal((await api("advisor", "POST", path, body(0))).status, 201);
        });
        await t.test("six First Makeup courses, four failures: one-course and two-course subsets are rejected", async () => {
            const { path, body } = await makeupFixture("First Makeup", 4);
            const scope = { student: f.student._id, term: f.otherTerm._id, assessmentPeriod: "First Makeup" };
            assert.equal(await Record.countDocuments(scope), 6);
            assert.equal(await Record.countDocuments({ ...scope, status: "failed" }), 4);
            const one = await api("advisor", "POST", path, body(0));
            assert.equal(one.status, 409);
            assert.match(one.body.message, /failed more than two courses in First Makeup/);
            // The API accepts a single course per request. Both submissions in
            // a two-course subset must fail, without creating either request.
            const two = await Promise.all([1, 2].map(i => api("advisor", "POST", path, body(i))));
            assert.deepEqual(two.map(r => r.status), [409, 409]);
            for (const response of two) assert.match(response.body.message, /failed more than two courses in First Makeup/);
            const bulk = await api("advisor", "POST", path, { ...body(0), courses: [body(0).course, body(1).course] });
            assert.equal(bulk.status, 400); // Bulk payloads are unsupported, not partially accepted.
            assert.equal(await Removal.countDocuments({ student: f.student._id }), 0);
        });
        await t.test("HTTP failure counts isolate students, academic terms, assessment periods and superseded attempts", async () => {
            for (const unrelated of ["student", "term", "period", "attempt"]) {
                const { courses, path, body } = await makeupFixture();
                const values = { student: f.student._id, course: courses[5]._id,
                    term: f.otherTerm._id, assessmentPeriod: "First Makeup", status: "failed" };
                if (unrelated === "student") {
                    values.student = new mongoose.Types.ObjectId();
                    await Record.create(values);
                } else if (unrelated === "term") {
                    values.term = f.term._id;
                    await Record.create(values);
                } else if (unrelated === "period") {
                    // The fixture already contains this student's Regular failure.
                    assert.equal(await Record.countDocuments({ ...values, assessmentPeriod: "Regular" }), 1);
                } else {
                    await Record.create(values);
                    await Record.create({ ...values, attemptNumber: 2, status: "completed" });
                }
                const response = await api("advisor", "POST", path, body(0));
                assert.equal(response.status, 201, `${unrelated}: ${JSON.stringify(response.body)}`);
                if (unrelated !== "term") {
                    const rejected = await api("advisor", "POST", path, body(5));
                    assert.equal(rejected.status, 409, unrelated);
                }
            }
        });
        await t.test("three or more failures reject every direct request, even a subset of two", async () => {
            for (const failures of [3, 4]) {
                const { path, body } = await makeupFixture("First Makeup", failures);
                for (const i of [0, 1]) {
                    const response = await api("advisor", "POST", path, body(i));
                    assert.equal(response.status, 409);
                    assert.match(response.body.message, /more than two courses/);
                }
                assert.equal(await Removal.countDocuments({}), 0);
                const draft = await api("advisor", "GET", draftPath());
                assert.ok(draft.body.mandatoryCourses.every(c => !c.removalCases.includes("second_makeup")));
            }
        });
        await t.test("pending and all-passed results block direct Second Makeup requests", async () => {
            for (const status of ["current", "unattended", "completed"]) {
                const { courses, path, body } = await makeupFixture("First Makeup", status === "completed" ? 0 : 2);
                if (status !== "completed") await Record.updateOne({ student: f.student._id, course: courses[2]._id }, { $set: { status } });
                assert.equal((await api("advisor", "POST", path, body(0))).status, 409);
                assert.equal(await Removal.countDocuments({}), 0);
            }
        });
        await t.test("approval recounts the entire pool after a third failure appears", async () => {
            const { courses, path, body } = await makeupFixture();
            const created = await api("advisor", "POST", path, body(0));
            assert.equal(created.status, 201);
            await Record.updateOne({ student: f.student._id, course: courses[2]._id }, { $set: { status: "failed" } });
            const response = await api("coordinator", "PATCH", decisionPath(created.body.request), { status: "Approved", responseNote: "Recheck pool" });
            assert.equal(response.status, 409);
            assert.match(response.body.message, /more than two courses/);
            assert.equal((await Removal.findById(created.body.request._id)).status, "Pending");
        });
        await t.test("simultaneous Second Makeup submissions cannot reserve more than two subjects", async () => {
            const { path, body } = await makeupFixture();
            const attempts = await Promise.all([0, 1, 2, 3].map(i => api("advisor", "POST", path, body(i))));
            assert.deepEqual(attempts.map(r => r.status).sort(), [201, 201, 409, 409], JSON.stringify(attempts));
            assert.equal(await Removal.countDocuments({ student: f.student._id, removalCase: "second_makeup", status: "Pending" }), 2);
        });
        await t.test("First Makeup HTTP permits four subjects and does not consume Second Makeup slots", async () => {
            const { path, body } = await makeupFixture("Regular", 4);
            for (const i of [0, 1, 2, 3]) assert.equal((await api("advisor", "POST", path, body(i))).status, 201);
            const response = await api("advisor", "GET", draftPath());
            assert.equal(response.body.secondMakeupSelection.count, 0);
            assert.equal(await Removal.countDocuments({ removalCase: "first_makeup", status: "Pending" }), 4);
        });
        await t.test("Second Makeup approval rejects stale First Makeup results without changing request or schedule", async () => {
            const { courses, path, body } = await makeupFixture();
            const created = await api("advisor", "POST", path, body(0));
            assert.equal(created.status, 201);
            await Record.updateOne({ student: f.student._id, course: courses[0]._id, assessmentPeriod: "First Makeup" }, { $set: { status: "completed" } });
            const response = await api("coordinator", "PATCH", decisionPath(created.body.request), { status: "Approved", responseNote: "Try outdated eligibility" });
            assert.equal(response.status, 409);
            assert.equal((await Removal.findById(created.body.request._id)).status, "Pending");
            assert.equal((await Schedule.findById(f.schedule._id)).courses.length, 1);
        });
        await t.test("HTTP second-makeup eligibility is independent of total failures and the strict 157-hour deferral boundary", async () => {
            await fixture(); const path = `/workflow-requests/mandatory-removals/${f.student._id}`;
            await Record.create({ student: f.student._id, course: f.m._id, term: f.otherTerm._id, status: "failed", assessmentPeriod: "First Makeup" });
            assert.equal((await api("advisor", "POST", path, { ...submit(), removalCase: "second_makeup" })).status, 201);
            await Removal.deleteMany({});
            const third = await Course.create({ code: "TEST103", name: "Third", creditHours: 3, courseType: "core", majors: ["CSEN"], offeringSeasons: ["Winter"] });
            for (const course of [f.n, third]) await Record.create({ student: f.student._id, course: course._id, term: f.otherTerm._id, status: "failed" });
            assert.equal((await api("advisor", "POST", path, { ...submit(), removalCase: "second_makeup" })).status, 201);
            await Removal.deleteMany({});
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
