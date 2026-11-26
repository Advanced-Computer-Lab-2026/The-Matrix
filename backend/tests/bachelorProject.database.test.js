// Opt-in integration suite. Own disposable replica set; never reads .env/MONGO_URI.
const test = require("node:test");
const assert = require("node:assert/strict");

test("requirement 60 bachelor-project HTTP workflows on an isolated replica set", {
    skip: process.env.MATRIX_BACHELOR_DB_TEST !== "1", timeout: 180000
}, async t => {
    const { MongoMemoryReplSet } = require("mongodb-memory-server");
    const mongoose = require("mongoose");
    const express = require("express");
    const jwt = require("jsonwebtoken");
    const { randomUUID } = require("node:crypto");
    const User = require("../models/User"), Student = require("../models/Student"), Term = require("../models/AcademicTerm");
    const Course = require("../models/Course"), Record = require("../models/AcademicRecord"), Schedule = require("../models/Schedule");
    const Offering = require("../models/CourseOffering"), Extra = require("../models/ExtraHoursRequest");
    const Preference = require("../models/SchedulingPreference"), Removal = require("../models/MandatoryRemovalRequest");
    const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { downloadDir: require("node:path").resolve(__dirname, "../../.cache/mongodb") } });
    const secret = process.env.JWT_SECRET; process.env.JWT_SECRET = randomUUID();
    let server, f;
    try {
        await mongoose.connect(repl.getUri(), { dbName: `bachelor_test_${randomUUID().replaceAll("-", "")}` });
        const app = express(); app.use(express.json());
        app.use("/api/students", require("../routes/studentRoutes"));
        app.use("/api/student-schedules", require("../routes/studentScheduleRoutes"));
        app.use("/api/workflow-requests", require("../routes/workflowRequestRoutes"));
        app.use("/api/payments", require("../routes/paymentRoutes"));
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
        server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
        const base = `http://127.0.0.1:${server.address().port}/api`;
        async function api(role, method, path, body) {
            const headers = { "Content-Type": "application/json" };
            if (role) headers.Authorization = `Bearer ${jwt.sign({ id: f.users[role]._id, jti: randomUUID() }, process.env.JWT_SECRET)}`;
            const res = await fetch(base + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
            const content = res.headers.get("content-type") || "";
            return { status: res.status, body: content.includes("application/json") ? await res.json() : await res.text() };
        }
        const projectPath = () => `/student-schedules/${f.student.studentId}/bachelor-project`;
        const draftPath = () => `/students/${f.student.studentId}/advising-draft`;
        const workflowPath = () => `/student-schedules/${f.student.studentId}/status`;
        async function getProject(role = "advisor", term = f.term) { return api(role, "GET", `${projectPath()}?termId=${term._id}`); }
        async function add(role = "advisor", term = f.term, overrides = {}) {
            const context = (await getProject(role, term)).body;
            return api(role, "POST", projectPath(), { termId: String(term._id), season: term.season,
                version: context.version ?? 0, policyVersion: context.policyVersion ?? 0, ...overrides });
        }
        const item = (offering, selectedSlots = []) => ({ offering: String(offering._id), selectedSlots });
        async function save(courses, overrides = {}) {
            const context = (await api("advisor", "GET", `${draftPath()}?term=${f.term._id}`)).body;
            return api("advisor", "PUT", draftPath(), { term: String(f.term._id), version: context.schedule?.version || 0,
                policyVersion: context.policyVersion, courses, ...overrides });
        }
        async function fixture(season = "Winter") {
            for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
            const users = {};
            for (const [key, role] of Object.entries({ advisor: "advisor", foreign: "advisor", coordinator: "coordinator", administrator: "administrator", student: "advising_student", normal: "normal_student" })) {
                users[key] = await User.create({ fullName: key, email: `${key}@guc.edu.eg`, password: "test-only-unused", role, isInAdvisingSystem: role === "advisor" });
            }
            const student = await Student.create({ user: users.student._id, studentId: "99-00001", studentType: "advising", major: "CSEN", currentSemester: 8,
                gpa: 2.35, studyGroup: 1, academicStanding: "Good Academic Standing", assignedAdvisor: users.advisor._id, workflowStatus: "Not Started" });
            const values = year => ({ academicYear: `${year}/${year + 1}`, termStart: `${year}-01-01`, termEnd: `${year}-12-31`,
                teachingStart: `${year}-02-01`, teachingEnd: `${year}-11-01`, advisingDeadline: `${year}-12-01`, swapDeadline: `${year}-12-01` });
            const term = await Term.create({ ...values(2090), season, isActive: true });
            const past = await Term.create({ ...values(2089), season: "Winter" });
            const catalogue = [], records = [], offerings = [];
            for (const [i, code] of ["AS102", "SM101", "CPS402", "RPW401", "CSEN101", "CSEN201", "CSEN301"].entries()) {
                const course = await Course.create({ code, name: code, creditHours: 2, courseType: "core", majors: ["CSEN", "DMET"], recommendedSemester: Math.min(i + 1, 6), offeringSeasons: ["Winter", "Spring"] });
                catalogue.push(course);
                records.push(await Record.create({ student: student._id, course: course._id, term: past._id, status: "completed" }));
            }
            for (const [i, data] of [
                { code: "CSEN701", name: "Core A", creditHours: 4 }, { code: "CSEN702", name: "Core B", creditHours: 4 },
                { code: "DE404", name: "German 4", creditHours: 4 }, { code: "MNGT601", name: "Introduction to Management", creditHours: 2 },
                { code: "CSEN703", name: "Core C", creditHours: 4 }, { code: "HUMA1001", name: "Project Management", creditHours: 4 },
                { code: "ELECT701", name: "Elective", creditHours: 4, courseType: "elective" },
                { code: "HUMA701", name: "Unrelated humanities", creditHours: 2, courseType: "huma" }
            ].entries()) {
                const course = await Course.create({ courseType: "core", majors: ["CSEN", "DMET"], recommendedSemester: 7,
                    offeringSeasons: ["Winter", "Spring", "Summer"], ...data });
                catalogue.push(course);
                const offering = await Offering.create({ course: course._id, term: term._id, isPublished: true,
                    eligibleMajors: ["CSEN", "DMET"], eligibleSemesters: [8], slots: [{ type: "lecture", groupNumber: "1", day: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"][i % 5],
                        startTime: i < 5 ? "10:00" : "11:45", endTime: i < 5 ? "11:30" : "13:15", room: `H${100 + i}`, maximumCapacity: 10 }] });
                offerings.push(offering);
            }
            f = { users, student, term, past, catalogue, records, offerings };
        }
        // Since the payment workflow, choosing Next Installment only records the choice;
        // the student must also confirm the deferral before the hours count as settled.
        async function deferToNextInstallment(requestPath, requestId) {
            assert.equal((await api("student", "PATCH", `${requestPath}/settlement`, { settlementOption: "Next Installment" })).status, 200);
            const confirmed = await api("student", "POST", `/payments/extra-hours/${requestId}/defer`, { confirm: true });
            assert.equal(confirmed.status, 201, JSON.stringify(confirmed.body));
        }
        async function requestAndApprove(courseIndexes = [0], settle = false) {
            const created = await api("advisor", "POST", `/workflow-requests/extra-hours/${f.student.studentId}`, {
                term: String(f.term._id), courses: courseIndexes.map(i => ({ course: String(f.offerings[i].course), hours: f.catalogue.find(c => String(c._id) === String(f.offerings[i].course)).creditHours }))
            });
            assert.equal(created.status, 201, JSON.stringify(created.body));
            const requestPath = `/workflow-requests/extra-hours/request/${created.body.request._id}`;
            const approved = await api("coordinator", "PATCH", requestPath, { status: "Approved", responseNote: "Eligibility and full companion hours confirmed" });
            assert.equal(approved.status, 200, JSON.stringify(approved.body));
            if (settle) await deferToNextInstallment(requestPath, created.body.request._id);
            return { created: created.body.request, approved: approved.body.request, requestPath };
        }

        await t.test("only an assigned active advisor or coordinator can add; administrators/students/other advisors cannot", async () => {
            await fixture();
            const input = { termId: String(f.term._id), season: "Winter", version: 0, policyVersion: 0 };
            assert.equal((await api(null, "POST", projectPath(), input)).status, 401);
            for (const role of ["administrator", "student", "normal", "foreign"]) {
                assert.equal((await api(role, "POST", projectPath(), input)).status, 403, role);
                assert.equal((await getProject(role)).status, 403, role);
            }
            await User.updateOne({ _id: f.users.advisor._id }, { $set: { isInAdvisingSystem: false } });
            assert.equal((await api("advisor", "POST", projectPath(), input)).status, 403);
            await User.updateOne({ _id: f.users.advisor._id }, { $set: { isInAdvisingSystem: true, enrollmentStatus: "inactive" } });
            assert.equal((await api("advisor", "POST", projectPath(), input)).status, 403);
            assert.equal((await add("coordinator")).status, 201);
        });
        await t.test("Winter and Spring create persisted drafts with project metadata and optional preferences", async () => {
            for (const season of ["Winter", "Spring"]) {
                await fixture(season);
                const before = await Record.find({ student: f.student._id }).lean();
                const added = await add(); assert.equal(added.status, 201, JSON.stringify(added.body));
                const stored = await Schedule.findOne({ student: f.student._id, term: f.term._id });
                assert.equal(stored.bachelorProject.season, season); assert.equal(String(stored.bachelorProject.addedBy), String(f.users.advisor._id));
                assert.ok(stored.bachelorProject.addedAt); assert.equal(stored.status, "Draft"); assert.equal(stored.courses.length, 0);
                assert.equal((await getProject()).body.bachelorProject.season, season);
                assert.deepEqual(await Record.find({ student: f.student._id }).lean(), before);
                assert.equal((await api("advisor", "GET", `${draftPath()}?term=${f.term._id}`)).body.schedule.bachelorProject.season, season);
                assert.equal((await api("student", "GET", `/student-schedules/${f.student.studentId}`)).status, 403);
                assert.equal((await save([])).status, 200);
                // The project alone is a complete schedule when eligibility is met.
                assert.equal((await api("coordinator", "PATCH", workflowPath(), { status: "Ready for Student Review" })).status, 200);
                const view = await api("student", "GET", `/student-schedules/${f.student.studentId}`);
                assert.equal(view.status, 200); assert.equal(view.body.bachelorProject.season, season);
                assert.equal((await api("student", "POST", `/student-schedules/${f.student.studentId}/confirm`)).status, 200);
            }
        });
        await t.test("Summer, season mismatch, missing term, deadlines and malformed versions are rejected without drafts", async () => {
            await fixture("Summer");
            assert.equal((await add("advisor", f.term, { season: "Winter" })).status, 400);
            assert.equal((await add("advisor", f.term, { season: "Summer" })).status, 400);
            await fixture();
            assert.equal((await add("advisor", f.term, { season: "Spring" })).status, 400);
            assert.equal((await add("advisor", f.term, { termId: String(new mongoose.Types.ObjectId()) })).status, 404);
            assert.equal((await add("advisor", f.term, { termId: "bad" })).status, 400);
            assert.equal((await add("advisor", f.term, { policyVersion: "0" })).status, 400);
            await Term.updateOne({ _id: f.term._id }, { $set: { advisingDeadline: new Date("2000-01-01") } });
            assert.equal((await add()).status, 409);
            assert.equal(await Schedule.countDocuments(), 0);
        });
        await t.test("eligibility allows one/two failed courses, blocks three, English failures and unknown data", async () => {
            await fixture();
            for (const i of [4, 5]) await Record.updateOne({ _id: f.records[i]._id }, { $set: { status: "failed" } });
            assert.equal((await getProject()).body.canAdd, true);
            assert.equal((await add()).status, 201);
            await fixture();
            for (const i of [4, 5, 6]) await Record.updateOne({ _id: f.records[i]._id }, { $set: { status: "failed" } });
            assert.equal((await add()).status, 409);
            await fixture(); await Record.updateOne({ _id: f.records[3]._id }, { $set: { status: "failed" } });
            assert.equal((await add()).status, 409);
            await Record.deleteOne({ _id: f.records[3]._id });
            // A required course with no result is not completed: not eligible, so the project cannot be added.
            const context = await getProject(); assert.equal(context.body.eligibility.eligible, false); assert.equal(context.body.canAdd, false);
            const result = await add(); assert.equal(result.status, 409); assert.match(result.body.message, /Complete/);
            assert.equal(await Schedule.countDocuments(), 0);
        });
        await t.test("four companions save/reopen through the shared selector; third core/humanity, elective and bad offerings fail", async () => {
            await fixture(); assert.equal((await add()).status, 201);
            const selected = f.offerings.slice(0, 4).map(o => item(o));
            const saved = await save(selected); assert.equal(saved.status, 200, JSON.stringify(saved.body));
            assert.equal(saved.body.schedule.extraCreditHours, 14); assert.ok(saved.body.schedule.courses.every(c => c.extraHours));
            const reopened = (await api("advisor", "GET", `${draftPath()}?term=${f.term._id}`)).body;
            assert.equal(reopened.schedule.courses.length, 4); assert.equal(reopened.schedule.bachelorProject.season, "Winter");
            assert.ok(reopened.offerings.find(o => String(o.course._id) === String(f.offerings[6].course)).eligibilityIssues.some(s => /companion/.test(s)));
            for (const courses of [[0, 1, 4], [2, 3, 5], [6], [7], [0, 1, 2, 3, 4]]) {
                assert.equal((await save(courses.map(i => item(f.offerings[i])))).status, 409, String(courses));
            }
            await Offering.updateOne({ _id: f.offerings[0]._id }, { $set: { isPublished: false } });
            assert.equal((await save([item(f.offerings[0])])).status, 409);
            await Offering.updateOne({ _id: f.offerings[0]._id }, { $set: { isPublished: true } });
            await Course.updateOne({ _id: f.offerings[0].course }, { $set: { prerequisites: [new mongoose.Types.ObjectId()] } });
            assert.equal((await save([item(f.offerings[0])])).status, 409);
        });
        await t.test("full companion hours require approval and settlement even below allowance, then slots/review/processing work", async () => {
            await fixture(); assert.equal((await add()).status, 201);
            assert.equal((await save([item(f.offerings[0])])).status, 200);
            const slotItem = item(f.offerings[0], [String(f.offerings[0].slots[0]._id)]);
            assert.equal((await save([slotItem])).status, 409);
            const partial = await api("advisor", "POST", `/workflow-requests/extra-hours/${f.student.studentId}`, {
                term: String(f.term._id), courses: [{ course: String(f.offerings[0].course), hours: 3 }] });
            assert.equal(partial.status, 400);
            const request = await requestAndApprove();
            assert.equal(request.created.requestedHours, 4); assert.equal(request.created.totalCost, 3200);
            assert.equal(request.approved.settlementStatus, "Awaiting Payment Choice");
            assert.equal((await save([slotItem])).status, 409);
            assert.equal((await getProject()).body.settlements[0].activated, false);
            assert.equal((await api("coordinator", "PATCH", workflowPath(), { status: "Ready for Student Review" })).status, 409);
            assert.equal((await api("advisor", "PUT", `/student-schedules/${f.student.studentId}/courses/CSEN701/slots`, { selectedSlots: slotItem.selectedSlots })).status, 409);
            assert.equal((await api("foreign", "PUT", `/student-schedules/${f.student.studentId}/courses/CSEN701/slots`, { selectedSlots: slotItem.selectedSlots })).status, 403);
            await deferToNextInstallment(request.requestPath, request.created._id);
            assert.equal((await getProject()).body.settlements[0].activated, true);
            const saved = await save([slotItem]); assert.equal(saved.status, 200, JSON.stringify(saved.body));
            assert.equal(saved.body.schedule.allowedCreditHours, 4); assert.equal(saved.body.schedule.extraCreditHours, 4);
            assert.equal((await Offering.findById(f.offerings[0]._id)).slots[0].assignedStudentCount, 1);
            assert.equal((await api("coordinator", "PATCH", workflowPath(), { status: "Ready for Student Review" })).status, 200);
            assert.equal((await api("student", "POST", `/student-schedules/${f.student.studentId}/confirm`)).status, 200);
            assert.equal((await api("coordinator", "PATCH", workflowPath(), { status: "Processed" })).status, 200);
            assert.equal((await getProject()).body.bachelorProject.season, "Winter");
        });
        await t.test("Paid activates; failed/refunded/unpaid or partial approvals cannot bypass settlement checks", async () => {
            for (const [settlementStatus, activated] of [["Paid", true], ["Failed", false], ["Refunded", false], ["Awaiting Payment Choice", false]]) {
                await fixture(); assert.equal((await add()).status, 201);
                await save([item(f.offerings[0])]);
                const request = await requestAndApprove();
                // Simulates the payment provider's persisted result, never a client-controlled payment field.
                await Extra.updateOne({ _id: request.created._id }, { $set: { settlementStatus } });
                assert.equal((await getProject()).body.settlements[0].activated, activated);
                assert.equal((await save([item(f.offerings[0], [String(f.offerings[0].slots[0]._id)])])).status, activated ? 200 : 409);
                if (activated) {
                    // Student-supplied flags cannot remove the project or turn companions into ordinary courses.
                    const persisted = await save([item(f.offerings[0], [String(f.offerings[0].slots[0]._id)])], { bachelorProject: null });
                    assert.equal(persisted.status, 200); assert.ok(persisted.body.schedule.bachelorProject);
                    assert.equal(persisted.body.schedule.courses[0].extraHours, true);
                    await Extra.updateOne({ _id: request.created._id }, { $set: { "courses.0.hours": 3 } });
                    assert.equal((await getProject()).body.settlements[0].activated, false);
                }
            }
        });
        await t.test("probation student may take the project alone but cannot add companions or request their hours", async () => {
            await fixture(); await Student.updateOne({ _id: f.student._id }, { $set: { gpa: 3.70 } });
            assert.equal((await add()).status, 201);
            assert.equal((await save([item(f.offerings[0])])).status, 409);
            const request = await api("advisor", "POST", `/workflow-requests/extra-hours/${f.student.studentId}`, {
                term: String(f.term._id), courses: [{ course: String(f.offerings[0].course), hours: 4 }] });
            assert.equal(request.status, 409); assert.match(request.body.message, /Probation/);
        });
        await t.test("mandatory-first and approved removal workflows remain effective for project companions", async () => {
            await fixture(); await add();
            await Record.updateOne({ _id: f.records[4]._id }, { $set: { status: "failed" } });
            const mandatory = await Offering.create({ course: f.catalogue[4]._id, term: f.term._id, isPublished: true,
                eligibleMajors: ["CSEN"], eligibleSemesters: [8], slots: [{ type: "lecture", groupNumber: "1", day: "Friday", startTime: "10:00", endTime: "11:30", room: "H99", maximumCapacity: 5 }] });
            assert.equal((await save([item(f.offerings[0])])).status, 409);
            assert.equal((await save([item(mandatory), item(f.offerings[0])])).status, 200);
            assert.equal((await save([item(f.offerings[0])])).status, 409);
            const removal = await Removal.create({ student: f.student._id, term: f.term._id, course: f.catalogue[4]._id,
                advisor: f.users.advisor._id, removalCase: "first_makeup", reason: "First makeup available" });
            const approved = await api("coordinator", "PATCH", `/workflow-requests/mandatory-removals/request/${removal._id}`, { status: "Approved", responseNote: "Approved" });
            assert.equal(approved.status, 200, JSON.stringify(approved.body));
            const schedule = await Schedule.findOne({ student: f.student._id, term: f.term._id });
            assert.ok(schedule.bachelorProject); assert.equal(schedule.courses.length, 1);
            assert.equal(schedule.extraCreditHours, 4); assert.equal(schedule.allowedCreditHours, 0);
        });
        await t.test("stale editors, concurrent duplicate additions, and processed schedules cannot overwrite project state", async () => {
            await fixture();
            const context = (await getProject()).body;
            const input = { termId: String(f.term._id), season: "Winter", version: context.version, policyVersion: context.policyVersion };
            const results = await Promise.all([api("advisor", "POST", projectPath(), input), api("coordinator", "POST", projectPath(), input)]);
            assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
            assert.equal(await Schedule.countDocuments(), 1);
            assert.equal((await save([], { version: 0, policyVersion: 0 })).status, 409);
            assert.equal((await add()).status, 409);
            await Schedule.updateOne({ student: f.student._id }, { $set: { status: "Processed" } });
            assert.equal((await add()).status, 409);
        });
        await t.test("existing draft selections and preferences survive adding a project; lost eligibility blocks later saves", async () => {
            await fixture();
            await Preference.create({ student: f.student._id, term: f.term._id, preferences: [], note: "Prefer Sunday" });
            assert.equal((await save([item(f.offerings[0])])).status, 200);
            assert.equal((await add()).status, 201);
            const context = (await api("advisor", "GET", `${draftPath()}?term=${f.term._id}`)).body;
            assert.equal(context.schedule.courses.length, 1); assert.equal(context.preferences.note, "Prefer Sunday");
            await Record.deleteOne({ _id: f.records[3]._id });
            const result = await save([item(f.offerings[0])]);
            assert.equal(result.status, 409); assert.match(result.body.message, /Complete/);
        });
        await t.test("existing assigned groups cannot bypass fees when adding a project and settled assignments are preserved", async () => {
            await fixture();
            const selected = item(f.offerings[0], [String(f.offerings[0].slots[0]._id)]);
            assert.equal((await save([selected])).status, 200);
            const failed = await add(); assert.equal(failed.status, 409); assert.match(failed.body.message, /Settle/);
            assert.equal((await Schedule.findOne({ student: f.student._id })).bachelorProject, null);
            // Obtain ordinary approval for the whole course's four extra hours,
            // then use the existing settlement record when attaching the project.
            const created = await api("advisor", "POST", `/workflow-requests/extra-hours/${f.student.studentId}`, {
                term: String(f.term._id), graduatingWithinOneYear: true, courses: [{ course: String(f.offerings[0].course), hours: 4 }] });
            assert.equal(created.status, 201);
            const path = `/workflow-requests/extra-hours/request/${created.body.request._id}`;
            assert.equal((await api("coordinator", "PATCH", path, { status: "Approved", responseNote: "Approved full course hours" })).status, 200);
            await deferToNextInstallment(path, created.body.request._id);
            const added = await add(); assert.equal(added.status, 201, JSON.stringify(added.body));
            assert.deepEqual(added.body.schedule.courses[0].selectedSlots, selected.selectedSlots);
            assert.equal((await Offering.findById(f.offerings[0]._id)).slots[0].assignedStudentCount, 1);
            const removed = await save([]); assert.equal(removed.status, 200);
            assert.ok(removed.body.schedule.bachelorProject); assert.equal(removed.body.schedule.extraCreditHours, 0);
            assert.equal((await Offering.findById(f.offerings[0]._id)).slots[0].assignedStudentCount, 0);
        });
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect(); await repl.stop();
        if (secret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = secret;
    }
});
