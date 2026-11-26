// Opt-in integration tests. No .env is loaded and no application URI is read.
// The database belongs to a temporary local MongoDB process created below.
const test = require("node:test");
const assert = require("node:assert/strict");

test("requirement 24 HTTP duplication on an isolated database", {
    skip: process.env.MATRIX_OFFERING_COPY_DB_TEST !== "1", timeout: 180000
}, async t => {
    const { MongoMemoryServer } = require("mongodb-memory-server");
    const mongoose = require("mongoose");
    const express = require("express");
    const jwt = require("jsonwebtoken");
    const { randomUUID } = require("node:crypto");
    const User = require("../models/User");
    const Term = require("../models/AcademicTerm");
    const Course = require("../models/Course");
    const Offering = require("../models/CourseOffering");
    const db = await MongoMemoryServer.create({
        binary: { downloadDir: require("node:path").resolve(__dirname, "../../.cache/mongodb") }
    });
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = randomUUID();
    let server;
    let fixture;
    try {
        await mongoose.connect(db.getUri(), { dbName: `offering_copy_test_${randomUUID().replaceAll("-", "")}` });
        const app = express(); app.use(express.json());
        app.use("/api/course-offerings", require("../routes/courseOfferingRoutes"));
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
        server = await new Promise(resolve => {
            const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
        });
        const url = `http://127.0.0.1:${server.address().port}/api/course-offerings`;
        async function api(role = "administrator", body = fixture.input) {
            const headers = { "Content-Type": "application/json" };
            if (role) headers.Authorization = `Bearer ${jwt.sign({ id: fixture.users[role]._id, jti: randomUUID() }, process.env.JWT_SECRET)}`;
            const response = await fetch(`${url}/duplicate`, { method: "POST", headers, body: JSON.stringify(body) });
            return { status: response.status, body: await response.json() };
        }
        async function reset(season = "Winter") {
            for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
            const users = {};
            for (const role of ["administrator", "coordinator", "advisor", "normal_student", "advising_student"]) {
                users[role] = await User.create({ fullName: role, email: `${role}@guc.edu.eg`, password: "isolated-test-only", role });
            }
            const termValues = year => ({ academicYear: `${year}/${year + 1}`, termStart: `${year}-01-01`,
                termEnd: `${year}-12-31`, teachingStart: `${year}-02-01`, teachingEnd: `${year}-11-01`,
                advisingDeadline: `${year}-12-01`, swapDeadline: `${year}-12-01` });
            const source = await Term.create({ ...termValues(2089), season });
            const target = await Term.create({ ...termValues(2090), season: "Winter" });
            const courses = [];
            for (const code of ["COPY301", "COPY302"]) courses.push(await Course.create({ code, name: code,
                creditHours: 4, courseType: "core", majors: ["CSEN", "DMET"], recommendedSemester: 3,
                offeringSeasons: ["Winter", "Spring", "Summer"] }));
            const slots = ["lecture", "tutorial", "lab"].map((type, i) => ({ type, groupNumber: `${i + 1}`,
                day: ["Sunday", "Monday", "Tuesday"][i], startTime: "10:00", endTime: "11:30",
                room: i === 0 ? "H1" : `C${i + 1}`, maximumCapacity: 40 + i, assignedStudentCount: 10 + i }));
            const original = await Offering.create({ course: courses[0]._id, term: source._id, isPublished: true,
                instructors: [{ name: "Teacher", email: "teacher@guc.edu.eg" }], eligibleMajors: ["CSEN", "DMET"],
                eligibleSemesters: [3, 5], slots });
            fixture = { users, source, target, courses, original,
                input: { sourceAcademicYear: source.academicYear, sourceSeason: season, targetTermId: String(target._id) } };
            return fixture;
        }
        await t.test("authentication and all non-administrator roles are denied without copying", async () => {
            await reset();
            assert.equal((await api(null)).status, 401);
            for (const role of ["coordinator", "advisor", "normal_student", "advising_student"]) assert.equal((await api(role)).status, 403);
            await User.updateOne({ _id: fixture.users.administrator._id }, { $set: { enrollmentStatus: "inactive" } });
            assert.equal((await api()).status, 403);
            assert.equal(await Offering.countDocuments({ term: fixture.target._id }), 0);
        });
        await t.test("invalid input, missing terms, same term and reverse chronology never write", async () => {
            await reset();
            const valid = fixture.input;
            for (const change of [{ sourceAcademicYear: [valid.sourceAcademicYear] }, { sourceSeason: ["Winter"] },
                { sourceSeason: "Autumn" }, { sourceAcademicYear: "" }, { targetTermId: "invalid" },
                { targetTermId: [valid.targetTermId] }, { targetTermId: String(fixture.source._id) }]) {
                assert.equal((await api("administrator", { ...valid, ...change })).status, 400);
            }
            assert.equal((await api("administrator", { ...valid, sourceAcademicYear: "missing" })).status, 404);
            assert.equal((await api("administrator", { ...valid, targetTermId: String(new mongoose.Types.ObjectId()) })).status, 404);
            assert.equal((await api("administrator", { sourceAcademicYear: fixture.target.academicYear,
                sourceSeason: fixture.target.season, targetTermId: String(fixture.source._id) })).status, 400);
            assert.equal(await Offering.countDocuments({ term: fixture.target._id }), 0);
        });
        await t.test("Winter, Spring and Summer copy all teaching fields with fresh slots and zero students", async () => {
            for (const season of ["Winter", "Spring", "Summer"]) {
                const f = await reset(season);
                // Imported legacy fields must never leak into the new offering.
                await Offering.collection.updateOne({ _id: f.original._id }, { $set: {
                    enrolledStudents: [f.users.advising_student._id], activityHistory: [{ action: "Published" }],
                    "slots.0.remainingCapacity": 7, "slots.0.enrolledStudents": [f.users.advising_student._id]
                } });
                const sourceBefore = await Offering.collection.findOne({ _id: f.original._id });
                const related = ["schedules", "scheduletemplates", "swaprequests", "slotchangerequests", "scheduleactivities", "students"];
                const before = {};
                for (const name of related) {
                    const collection = mongoose.connection.db.collection(name);
                    await collection.insertOne({ marker: "source-only", term: f.source._id, offering: f.original._id,
                        selectedSlots: [f.original.slots[0]._id], student: f.users.advising_student._id });
                    before[name] = await collection.find({}).toArray();
                }
                const result = await api();
                assert.equal(result.status, 201); assert.equal(result.body.copiedCount, 1);
                assert.equal(result.body.skippedCount, 0); assert.equal(result.body.failedCount, 0);
                const copy = await Offering.findOne({ term: f.target._id });
                assert.equal(String(copy.course), String(f.courses[0]._id)); assert.equal(copy.isPublished, false);
                assert.deepEqual(copy.eligibleMajors.toObject(), ["CSEN", "DMET"]);
                assert.deepEqual(copy.eligibleSemesters.toObject(), [3, 5]);
                assert.deepEqual(copy.instructors.map(i => ({ name: i.name, email: i.email })), [{ name: "Teacher", email: "teacher@guc.edu.eg" }]);
                for (let i = 0; i < copy.slots.length; i++) {
                    for (const key of ["type", "groupNumber", "day", "startTime", "endTime", "room", "maximumCapacity"]) assert.equal(copy.slots[i][key], f.original.slots[i][key]);
                    assert.notEqual(String(copy.slots[i]._id), String(f.original.slots[i]._id));
                    assert.equal(copy.slots[i].assignedStudentCount, 0);
                    assert.equal(copy.slots[i].remainingCapacity, copy.slots[i].maximumCapacity);
                    assert.equal(result.body.copied[0].slots[i].remainingCapacity, copy.slots[i].maximumCapacity);
                }
                assert.equal(copy.slots.length, 3);
                const storedCopy = await Offering.collection.findOne({ _id: copy._id });
                for (const key of ["enrolledStudents", "activityHistory"]) assert.equal(Object.hasOwn(storedCopy, key), false);
                assert.equal(Object.hasOwn(storedCopy.slots[0], "remainingCapacity"), false);
                assert.equal(Object.hasOwn(storedCopy.slots[0], "enrolledStudents"), false);
                assert.deepEqual(await Offering.collection.findOne({ _id: f.original._id }), sourceBefore);
                for (const name of related) assert.deepEqual(await mongoose.connection.db.collection(name).find({}).toArray(), before[name]);
                // Scheduling must still wait for an administrator to publish this draft.
                assert.equal(await Offering.countDocuments({ term: f.target._id, isPublished: true }), 0);
            }
        });
        await t.test("existing offering stays byte-for-byte unchanged and retry skips the copy", async () => {
            const f = await reset();
            const existing = await Offering.create({ course: f.courses[0]._id, term: f.target._id,
                isPublished: true, slots: [{ ...f.original.slots[0].toObject(), room: "H77", assignedStudentCount: 5 }] });
            const before = await Offering.collection.findOne({ _id: existing._id });
            const result = await api();
            assert.equal(result.body.copiedCount, 0); assert.equal(result.body.skippedCount, 1);
            assert.deepEqual(await Offering.collection.findOne({ _id: existing._id }), before);
            await Offering.deleteOne({ _id: existing._id });
            assert.equal((await api()).body.copiedCount, 1);
            const retry = await api();
            assert.equal(retry.body.copiedCount, 0); assert.equal(retry.body.skippedCount, 1);
            assert.equal(await Offering.countDocuments({ term: f.target._id }), 1);
        });
        await t.test("conflicting drafts are copied and room/instructor conflicts are returned", async () => {
            const f = await reset();
            await Offering.create({ course: f.courses[1]._id, term: f.target._id, isPublished: false,
                instructors: [{ name: "Teacher", email: "teacher@guc.edu.eg" }],
                slots: [{ ...f.original.slots[0].toObject(), room: " h 1 ", startTime: "10:00", endTime: "11:30" }] });
            const result = await api();
            assert.equal(result.status, 201); assert.equal(result.body.copiedCount, 1);
            assert.deepEqual(result.body.conflicts.map(c => c.type).sort(), ["Instructor", "Room"]);
            assert.equal((await Offering.findOne({ term: f.target._id, course: f.courses[0]._id })).isPublished, false);
        });
        await t.test("concurrent copies cannot overwrite or create duplicate offerings", async () => {
            const f = await reset();
            const results = await Promise.all([api(), api()]);
            assert.ok(results.every(r => r.status === 201));
            assert.equal(results.reduce((sum, r) => sum + r.body.copiedCount, 0), 1);
            assert.equal(results.reduce((sum, r) => sum + r.body.skippedCount, 0), 1);
            assert.equal(await Offering.countDocuments({ term: f.target._id }), 1);
        });
        await t.test("22 source offerings copy completely, including the nine with no assigned instructors", async () => {
            const f = await reset();
            const missingCodes = ["DE101", "AS102", "PHYST301", "PHYSP301", "ELCT301", "DE303", "CSEN501", "EDPT201", "CHEMT102"];
            const codes = [f.courses[0].code, ...Array.from({ length: 12 }, (_, i) => `COPY${400 + i}`), ...missingCodes];
            for (const code of codes.slice(1)) {
                const course = await Course.create({ code, name: code, creditHours: 2, courseType: "core",
                    majors: ["CSEN", "DMET"], recommendedSemester: 3, offeringSeasons: ["Winter"] });
                await Offering.create({ course: course._id, term: f.source._id, isPublished: true,
                    instructors: missingCodes.includes(code) ? [] : [{ name: "Teacher", email: "teacher@guc.edu.eg" }],
                    eligibleMajors: ["CSEN", "DMET"], eligibleSemesters: [3, 5],
                    slots: Array.from({ length: 6 }, (_, i) => ({ type: ["lecture", "tutorial", "lab"][i % 3],
                        groupNumber: String(i + 1), day: "Sunday", startTime: "10:00", endTime: "11:30",
                        room: i % 3 === 0 ? `H${i + 1}` : `R${i}`, maximumCapacity: 30, assignedStudentCount: 4 })) });
            }
            const original = await Offering.collection.find({ term: f.source._id }).toArray();
            const first = await api();
            assert.equal(first.status, 201); assert.equal(first.body.sourceCount, 22);
            assert.equal(first.body.copiedCount, 22); assert.equal(first.body.skippedCount, 0); assert.equal(first.body.failedCount, 0);
            assert.equal(await Offering.countDocuments({ term: f.target._id }), 22);
            for (const code of missingCodes) {
                const copy = first.body.copied.find(o => o.course.code === code);
                assert.ok(copy, code); assert.equal(copy.isPublished, false);
                assert.deepEqual(copy.instructors, []); assert.equal(copy.slots.length, 6);
                assert.ok(copy.slots.every(slot => slot.assignedStudentCount === 0 && slot.remainingCapacity === 30));
            }
            // Reproduce the reported partial target: retain the thirteen copies
            // with instructors and retry through the endpoint, never manual inserts.
            const missingIds = first.body.copied.filter(o => missingCodes.includes(o.course.code)).map(o => new mongoose.Types.ObjectId(o._id));
            await Offering.deleteMany({ _id: { $in: missingIds } });
            const existing = await Offering.collection.find({ term: f.target._id }).toArray();
            assert.equal(existing.length, 13);
            const retry = await api();
            assert.equal(retry.body.sourceCount, 22); assert.equal(retry.body.copiedCount, 9);
            assert.equal(retry.body.skippedCount, 13); assert.equal(retry.body.failedCount, 0);
            assert.deepEqual(retry.body.copied.map(o => o.course.code).sort(), [...missingCodes].sort());
            assert.equal(await Offering.countDocuments({ term: f.target._id }), 22);
            for (const entry of existing) assert.deepEqual(await Offering.collection.findOne({ _id: entry._id }), entry);
            assert.deepEqual(await Offering.collection.find({ term: f.source._id }).toArray(), original);
            const token = jwt.sign({ id: f.users.administrator._id, jti: randomUUID() }, process.env.JWT_SECRET);
            const response = await fetch(`${url}?term=${f.target._id}`, { headers: { Authorization: `Bearer ${token}` } });
            const list = await response.json();
            assert.equal(response.status, 200); assert.equal(list.count, 22);
            assert.deepEqual(list.offerings.map(o => o.course.code).sort(), [...codes].sort());
        });
        await t.test("offerings with no teaching groups or assigned instructors are copied and listed as empty drafts", async () => {
            const f = await reset();
            await Offering.updateOne({ _id: f.original._id }, { $set: { slots: [], instructors: [] } });
            const result = await api();
            assert.equal(result.status, 201); assert.equal(result.body.copiedCount, 1); assert.equal(result.body.failedCount, 0);
            const copy = result.body.copied[0];
            assert.equal(copy.isPublished, false); assert.deepEqual(copy.slots, []); assert.deepEqual(copy.instructors, []);
            const token = jwt.sign({ id: f.users.administrator._id, jti: randomUUID() }, process.env.JWT_SECRET);
            const response = await fetch(`${url}?term=${f.target._id}`, { headers: { Authorization: `Bearer ${token}` } });
            const list = await response.json();
            assert.equal(response.status, 200); assert.equal(list.count, 1); assert.equal(list.offerings[0]._id, copy._id);
            assert.deepEqual(list.offerings[0].slots, []);
        });
        await t.test("normal offering creation still requires an instructor and at least one teaching group", async () => {
            const f = await reset();
            const token = jwt.sign({ id: f.users.administrator._id, jti: randomUUID() }, process.env.JWT_SECRET);
            const body = { course: String(f.courses[1]._id), term: String(f.target._id),
                instructors: [{ name: "Teacher", email: "teacher@guc.edu.eg" }], eligibleMajors: ["CSEN"],
                eligibleSemesters: [3], slots: f.original.slots.toObject() };
            for (const [change, expected] of [[{ instructors: [] }, /instructor/], [{ slots: [] }, /slot/]]) {
                const response = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
                    body: JSON.stringify({ ...body, ...change }) });
                const result = await response.json();
                assert.equal(response.status, 400); assert.match(result.error, expected);
            }
            assert.equal(await Offering.countDocuments({ term: f.target._id }), 0);
        });
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect(); await db.stop();
        if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
    }
});
