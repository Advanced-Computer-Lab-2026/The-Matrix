// Runs only on a temporary local process. Never reads .env or MONGO_URI.
const test = require("node:test");
const assert = require("node:assert/strict");

test("requirement 59 staff details on an isolated database", {
    skip: process.env.MATRIX_ADVISING_SUMMARY_DB_TEST !== "1", timeout: 180000
}, async t => {
    const { MongoMemoryServer } = require("mongodb-memory-server");
    const mongoose = require("mongoose");
    const express = require("express");
    const jwt = require("jsonwebtoken");
    const { randomUUID } = require("node:crypto");
    const User = require("../models/User");
    const Student = require("../models/Student");
    const Term = require("../models/AcademicTerm");
    const Course = require("../models/Course");
    const Record = require("../models/AcademicRecord");
    const Schedule = require("../models/Schedule");
    const Extra = require("../models/ExtraHoursRequest");
    const Removal = require("../models/MandatoryRemovalRequest");
    const SlotChange = require("../models/SlotChangeRequest");
    const db = await MongoMemoryServer.create({ binary: { downloadDir: require("node:path").resolve(__dirname, "../../.cache/mongodb") } });
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = randomUUID();
    let server, f;
    try {
        await mongoose.connect(db.getUri(), { dbName: `advising_summary_test_${randomUUID().replaceAll("-", "")}` });
        const app = express(); app.use(express.json());
        app.use("/api/students", require("../routes/studentRoutes"));
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
        server = await new Promise(resolve => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
        const base = `http://127.0.0.1:${server.address().port}/api/students`;
        async function api(role = "advisor", suffix = "", options = {}) {
            const headers = { "Content-Type": "application/json" };
            if (role) headers.Authorization = `Bearer ${jwt.sign({ id: f.users[role]._id, jti: randomUUID() }, process.env.JWT_SECRET)}`;
            const response = await fetch(`${base}/${f.student._id}${suffix}`, { headers, ...options });
            return { status: response.status, body: await response.json() };
        }
        async function reset() {
            for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
            const users = {};
            for (const role of ["administrator", "coordinator", "advisor", "advising_student", "normal_student"]) users[role] = await User.create({
                fullName: role, email: `${role}@guc.edu.eg`, password: "isolated-test-only", role
            });
            const student = await Student.create({ user: users.advising_student._id, studentId: "99-00001", studentType: "advising",
                major: "CSEN", currentSemester: 8, studyGroup: 1, gpa: 2, academicStanding: "Good Academic Standing",
                advisingReasons: ["transfer", "unattended_courses"], workflowStatus: "Processed" });
            const values = { academicYear: "2090/2091", termStart: "2090-01-01", termEnd: "2090-12-31",
                teachingStart: "2090-02-01", teachingEnd: "2090-11-01", advisingDeadline: "2090-12-01", swapDeadline: "2090-12-01" };
            const term = await Term.create({ ...values, season: "Winter", isActive: true });
            const future = await Term.create({ ...values, season: "Spring" });
            const catalogue = [], records = [];
            for (const [index, code] of ["AS102", "SM101", "CPS402", "RPW401", "CSEN101", "CSEN201", "CSEN301"].entries()) {
                const course = await Course.create({ code, name: code, creditHours: 4, courseType: "core", majors: ["CSEN", "DMET"],
                    recommendedSemester: Math.min(index + 1, 6), offeringSeasons: ["Winter", "Spring"] });
                catalogue.push(course);
                records.push(await Record.create({ student: student._id, course: course._id, term: term._id, status: "completed" }));
            }
            f = { users, student, term, future, catalogue, records };
        }
        const updateStatus = (index, status) => Record.updateOne({ _id: f.records[index]._id }, { $set: { status } });
        await t.test("all three staff roles can read any advising student; students and inactive accounts cannot", async () => {
            await reset();
            const before = await Student.collection.findOne({ _id: f.student._id });
            for (const role of ["advisor", "coordinator", "administrator"]) {
                const result = await api(role);
                assert.equal(result.status, 200); assert.equal(result.body.student.allowance.allowed, 24);
                assert.equal(result.body.student.workflowStatus, "Not Started");
                assert.deepEqual(result.body.student.advisingReasons, ["transfer", "unattended_courses"]);
                assert.equal(result.body.student.bachelorProjectEligibility.eligible, true);
                assert.equal(result.body.student.advisingTerm._id, String(f.term._id));
            }
            assert.equal((await api(null)).status, 401);
            for (const role of ["advising_student", "normal_student"]) assert.equal((await api(role)).status, 403);
            assert.equal((await api("administrator", "/advising-draft", { method: "PUT", body: "{}" })).status, 403);
            assert.deepEqual(await Student.collection.findOne({ _id: f.student._id }), before);
            await User.updateOne({ _id: f.users.administrator._id }, { $set: { enrollmentStatus: "inactive" } });
            assert.equal((await api("administrator")).status, 403);
        });
        await t.test("allowance is calculated server-side and every probation band rounds upward", async () => {
            await reset();
            for (const [semester, normal, probation] of [[3, 34, 26], [4, 34, 26], [5, 30, 23], [6, 30, 23], [7, 28, 21], [8, 24, 18], [10, 24, 18]]) {
                for (const [gpa, expected] of [[3.69, normal], [3.70, probation]]) {
                    await Student.updateOne({ _id: f.student._id }, { $set: { currentSemester: semester, gpa } });
                    const result = (await api()).body.student;
                    assert.equal(result.allowance.allowed, expected);
                    assert.equal(result.allowance.increaseAllowed, gpa < 3.7);
                }
            }
        });
        await t.test("eligible one/two failures, ineligible third failure and unfinished English are distinguished", async () => {
            await reset();
            for (const index of [4, 5]) {
                await updateStatus(index, "failed");
                const result = (await api()).body.student.bachelorProjectEligibility;
                assert.equal(result.eligible, true); assert.equal(result.failedCourseException, true);
            }
            await updateStatus(6, "failed");
            assert.equal((await api()).body.student.bachelorProjectEligibility.eligible, false);
            await updateStatus(6, "completed");
            for (const index of [0, 1, 2, 3]) {
                await updateStatus(index, "failed");
                assert.equal((await api()).body.student.bachelorProjectEligibility.eligible, false);
                await updateStatus(index, "completed");
            }
            await updateStatus(4, "unattended");
            assert.equal((await api()).body.student.bachelorProjectEligibility.eligible, false);
        });
        await t.test("selected-term eligibility excludes future results and reports missing curriculum data", async () => {
            await reset(); await updateStatus(3, "failed");
            await Record.create({ student: f.student._id, course: f.catalogue[3]._id, term: f.future._id, status: "completed" });
            assert.equal((await api()).body.student.bachelorProjectEligibility.eligible, false);
            assert.equal((await api("administrator", `?termId=${f.future._id}`)).body.student.bachelorProjectEligibility.eligible, true);
            assert.equal((await api("advisor", "?termId=invalid")).status, 400);
            assert.equal((await api("advisor", `?termId=${new mongoose.Types.ObjectId()}`)).status, 404);
            await Course.deleteOne({ _id: f.catalogue[3]._id });
            const result = (await api()).body.student.bachelorProjectEligibility;
            assert.equal(result.eligible, null); assert.equal(result.status, "Cannot determine eligibility");
            assert.deepEqual(result.missingEnglishCodes, ["RPW401"]);
        });
        await t.test("missing academic records keep the 34-hour allowance visible and return unknown eligibility", async () => {
            await reset();
            await Student.updateOne({ _id: f.student._id }, { $set: { currentSemester: 3, gpa: 2.35 } });
            await Record.deleteMany({ student: f.student._id });
            const result = await api("administrator");
            assert.equal(result.status, 200); assert.equal(result.body.student.allowance.allowed, 34);
            assert.equal(result.body.student.bachelorProjectEligibility.eligible, null);
            assert.equal(result.body.student.bachelorProjectEligibility.status, "Cannot determine eligibility");
            assert.ok(result.body.student.bachelorProjectEligibility.missingInformation.some(message => message.includes("RPW401")));
        });
        await t.test("normal-student details remain unchanged and do not acquire an advising summary", async () => {
            await reset();
            await Student.updateOne({ _id: f.student._id }, { $set: { studentType: "normal", user: f.users.normal_student._id } });
            const result = await api("coordinator");
            assert.equal(result.status, 200); assert.equal(result.body.student.studentType, "normal");
            assert.equal(result.body.student.allowance, undefined);
            assert.equal((await api("advisor")).status, 404);
        });
        await t.test("workflow status uses selected-term actions, ignores other terms and preserves Processed", async () => {
            await reset();
            await Removal.collection.insertOne({ student: f.student._id, term: f.future._id, status: "Pending" });
            await SlotChange.collection.insertOne({ student: f.student._id, schedule: new mongoose.Types.ObjectId(), status: "Pending" });
            assert.equal((await api()).body.student.workflowStatus, "Not Started");
            const schedule = await Schedule.create({ student: f.student._id, term: f.term._id, scheduleType: "advising", createdBy: f.users.advisor._id, status: "Draft" });
            assert.equal((await api()).body.student.workflowStatus, "Draft");
            const request = { student: f.student._id, term: f.term._id, requestStatus: "Pending" };
            const { insertedId } = await Extra.collection.insertOne(request);
            assert.equal((await api()).body.student.workflowStatus, "Pending Approval");
            for (const settlementStatus of ["Awaiting Payment Choice", "Deferred to Next Installment"]) {
                await Extra.collection.updateOne({ _id: insertedId }, { $set: { requestStatus: "Approved", settlementStatus } });
                assert.equal((await api()).body.student.workflowStatus, settlementStatus);
            }
            await Schedule.updateOne({ _id: schedule._id }, { $set: { status: "Processed" } });
            assert.equal((await api()).body.student.workflowStatus, "Processed");
            await Schedule.updateOne({ _id: schedule._id }, { $set: { status: "Draft" } });
            await Extra.deleteMany({});
            await SlotChange.collection.insertOne({ student: f.student._id, schedule: schedule._id, status: "Pending" });
            assert.equal((await api()).body.student.workflowStatus, "Change Request Pending");
        });
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect(); await db.stop();
        if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
    }
});
