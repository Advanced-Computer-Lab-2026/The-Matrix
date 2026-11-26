// Requirement 62 integration checks. Own temporary replica set, no .env/MONGO_URI.
const test = require("node:test");
const assert = require("node:assert/strict");

test("62: create and continue an open advising draft on an isolated database", {
    skip: process.env.MATRIX_OPEN_DRAFT_DB_TEST !== "1", timeout: 180000
}, async t => {
    const { MongoMemoryReplSet } = require("mongodb-memory-server");
    const mongoose = require("mongoose"), express = require("express"), jwt = require("jsonwebtoken");
    const { randomUUID } = require("node:crypto");
    const User = require("../models/User"), Student = require("../models/Student"), Term = require("../models/AcademicTerm");
    const Course = require("../models/Course"), Offering = require("../models/CourseOffering"), Schedule = require("../models/Schedule");
    const Preference = require("../models/SchedulingPreference"), Record = require("../models/AcademicRecord");
    const ExtraHours = require("../models/ExtraHoursRequest"), Removal = require("../models/MandatoryRemovalRequest");
    const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { downloadDir: require("node:path").resolve(__dirname, "../../.cache/mongodb") } });
    const secret = process.env.JWT_SECRET; process.env.JWT_SECRET = randomUUID();
    let server, f;
    try {
        await mongoose.connect(repl.getUri(), { dbName: `open_draft_test_${randomUUID().replaceAll("-", "")}` });
        const app = express(); app.use(express.json());
        app.use("/api/students", require("../routes/studentRoutes"));
        app.use("/api/students", require("../routes/schedulingPreferenceRoutes"));
        app.use("/api/student-schedules", require("../routes/studentScheduleRoutes"));
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
        server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
        const base = `http://127.0.0.1:${server.address().port}/api`;
        async function api(role, method, path, body) {
            const headers = { "Content-Type": "application/json" };
            if (role) headers.Authorization = `Bearer ${jwt.sign({ id: f.users[role]._id, jti: randomUUID() }, process.env.JWT_SECRET)}`;
            const res = await fetch(base + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
            return { status: res.status, body: await res.json() };
        }
        const path = (studentId = f.student.studentId) => `/students/${studentId}/advising-draft`;
        const get = (role = "advisor", term = f.term, studentId = f.student.studentId) => api(role, "GET", `${path(studentId)}?term=${term._id}`);
        async function save(courses = [], role = "advisor", term = f.term, extra = {}) {
            const context = (await get(role, term)).body;
            return api(role, "PUT", path(), { term: String(term._id), courses, version: context.schedule?.version || 0,
                policyVersion: context.policyVersion, ...extra });
        }
        async function fixture() {
            for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
            const users = {};
            for (const [key, role] of Object.entries({ advisor: "advisor", foreign: "advisor", coordinator: "coordinator", administrator: "administrator", student: "advising_student" })) {
                users[key] = await User.create({ fullName: key, email: `${key}@guc.edu.eg`, password: "test-only-unused", role, isInAdvisingSystem: role === "advisor" });
            }
            const student = await Student.create({ user: users.student._id, studentId: "99-00001", studentType: "advising", major: "CSEN", currentSemester: 3,
                gpa: 2.35, studyGroup: 1, academicStanding: "Good Academic Standing", assignedAdvisor: users.advisor._id, workflowStatus: "Not Started" });
            const values = { academicYear: "2090/2091", termStart: "2090-01-01", termEnd: "2090-12-31", teachingStart: "2090-02-01",
                teachingEnd: "2090-11-01", advisingDeadline: "2090-12-01", swapDeadline: "2090-12-01" };
            const term = await Term.create({ ...values, season: "Winter", isActive: true });
            const otherTerm = await Term.create({ ...values, academicYear: "2089/2090", season: "Spring" });
            const courses = [], offerings = [];
            for (const [i, code] of ["DRAFT101", "DRAFT102"].entries()) {
                const course = await Course.create({ code, name: `Draft course ${i + 1}`, creditHours: 4, courseType: "core", majors: ["CSEN"],
                    recommendedSemester: 3, offeringSeasons: ["Winter", "Spring"] }); courses.push(course);
                offerings.push(await Offering.create({ course: course._id, term: term._id, isPublished: true, eligibleMajors: ["CSEN"], eligibleSemesters: [3],
                    slots: [{ type: "lecture", groupNumber: "1", day: i ? "Monday" : "Sunday", startTime: "10:00", endTime: "11:30", room: `H${100 + i}`, maximumCapacity: 5 }] }));
            }
            f = { users, student, term, otherTerm, courses, offerings };
        }
        const item = index => ({ offering: String(f.offerings[index]._id), selectedSlots: [] });

        await t.test("GET previews creation without writing; missing preferences do not block an empty persisted draft", async () => {
            await fixture();
            const preview = await get(); assert.equal(preview.status, 200); assert.equal(preview.body.schedule, null);
            assert.deepEqual(preview.body.preferences.preferences, []); assert.equal(preview.body.preferences.note, "");
            assert.equal(await Schedule.countDocuments(), 0); assert.equal(await Preference.countDocuments(), 0);
            const created = await save([], "advisor", f.term, { status: "Processed", createdBy: String(f.users.administrator._id) });
            assert.equal(created.status, 200, JSON.stringify(created.body)); assert.equal(created.body.created, true);
            assert.equal(created.body.schedule.status, "Draft"); assert.equal(created.body.schedule.version, 1);
            assert.equal(created.body.schedule.scheduleType, "advising"); assert.equal(created.body.schedule.courses.length, 0);
            assert.equal(created.body.schedule.selectedCreditHours, 0); assert.equal(created.body.schedule.allowedCreditHours, 34);
            assert.equal(created.body.schedule.createdBy, String(f.users.advisor._id));
            assert.equal((await Student.findById(f.student._id)).workflowStatus, "Draft");
            assert.equal(await Preference.countDocuments(), 0);
            assert.equal((await get()).body.schedule._id, created.body.schedule._id);
            const studentView = await api("student", "GET", `/student-schedules/${f.student.studentId}`);
            assert.equal(studentView.status, 403);
        });
        await t.test("latest term-specific preferences include priority, note, timestamp and course information", async () => {
            await fixture();
            const submitted = await api("student", "PUT", `/students/${f.student._id}/scheduling-preferences`, {
                term: String(f.term._id), note: "Prefer early groups", preferences: [
                    { type: "preferred_group", groupNumber: "2", course: String(f.courses[0]._id), priority: 3 },
                    { type: "desired_day_off", day: "Friday", priority: 1 },
                    { type: "preferred_time", startTime: "08:15", endTime: "09:45", priority: 2 }
                ] });
            assert.equal(submitted.status, 200);
            const before = await Preference.findOne({ student: f.student._id, term: f.term._id }).lean();
            await Preference.create({ student: f.student._id, term: f.otherTerm._id, note: "Other term only", preferences: [] });
            const context = (await get()).body;
            assert.equal(context.preferences.note, "Prefer early groups"); assert.ok(context.preferences.lastUpdatedAt);
            assert.deepEqual(context.preferences.preferences.map(p => p.priority), [1, 2, 3]);
            assert.equal(context.preferences.preferences[2].course.code, "DRAFT101");
            assert.equal((await save()).body.created, true);
            assert.deepEqual(await Preference.findById(before._id).lean(), before);
            const updated = await api("student", "PUT", `/students/${f.student._id}/scheduling-preferences`, {
                term: String(f.term._id), preferences: [{ type: "avoided_day", day: "Thursday", priority: 1 }], note: "Latest note" });
            assert.equal(updated.status, 200);
            assert.equal((await get()).body.preferences.note, "Latest note");
            assert.equal((await get("coordinator", f.otherTerm)).body.preferences.note, "Other term only");
        });
        await t.test("advisor/coordinator can reopen, modify and re-save incomplete selections on the same draft", async () => {
            await fixture(); const created = await save([], "coordinator");
            assert.equal(created.body.created, true); const scheduleId = created.body.schedule._id;
            let result = await save([item(0)], "advisor");
            assert.equal(result.status, 200); assert.equal(result.body.created, false); assert.equal(result.body.schedule._id, scheduleId);
            assert.equal(result.body.schedule.version, 2); assert.ok(result.body.validationIssues.length);
            const reopened = (await get("coordinator")).body;
            assert.deepEqual(reopened.schedule.courses[0].selectedSlots, []);
            assert.equal(reopened.schedule.courses[0].offering, String(f.offerings[0]._id));
            result = await save([item(0), item(1)], "coordinator");
            assert.equal(result.status, 200); assert.equal(result.body.schedule.courses.length, 2);
            assert.equal(result.body.schedule.createdBy, String(f.users.coordinator._id));
            assert.equal((await get()).body.schedule.selectedCreditHours, 8); assert.equal(await Schedule.countDocuments(), 1);
        });
        await t.test("empty drafts save despite missing mandatory courses and without published offerings", async () => {
            await fixture();
            await Record.create({ student: f.student._id, course: f.courses[0]._id, term: f.otherTerm._id, status: "failed" });
            await Offering.updateMany({}, { $set: { isPublished: false } });
            const created = await save(); assert.equal(created.status, 200, JSON.stringify(created.body));
            // Requirement 63 (Option A): with no published offering, DRAFT101 is a warning, not a blocking issue.
            assert.ok(created.body.warnings.some(issue => issue.includes("DRAFT101") && issue.includes("cannot be taken this term")));
            assert.ok(!created.body.validationIssues.some(issue => issue.includes("DRAFT101")));
            assert.equal(created.body.schedule.status, "Draft");
        });
        await t.test("63: candidates match Requirement 61 and mandatory selections persist before optional courses", async () => {
            await fixture();
            await Record.create([
                { student: f.student._id, course: f.courses[0]._id, term: f.otherTerm._id, status: "failed" },
                { student: f.student._id, course: f.courses[0]._id, term: f.term._id, status: "unattended" }
            ]);
            const candidates = await api("advisor", "GET", `/students/${f.student._id}/mandatory-course-candidates?term=${f.term._id}`);
            assert.equal(candidates.status, 200); assert.equal(candidates.body.count, 1);
            const context = (await get()).body;
            assert.deepEqual(context.mandatoryCourses.map(c => c._id), candidates.body.mandatoryCourseCandidates.map(c => c.courseId));
            assert.deepEqual([...context.mandatoryCourses[0].academicStatuses].sort(), ["failed", "unattended"]);
            assert.equal((await save([item(1)])).status, 409); assert.equal(await Schedule.countDocuments(), 0);
            const selected = await save([item(0)]); assert.equal(selected.status, 200);
            assert.equal(selected.body.schedule.selectedCreditHours, 4); assert.equal(selected.body.schedule.courses[0].mandatory, true);
            assert.equal((await get()).body.schedule.courses[0].offering, String(f.offerings[0]._id));
            assert.equal((await save([item(0), item(1)], "coordinator")).status, 200);
            assert.equal((await save([item(1)])).status, 409); // Member 4 removal workflow remains mandatory.
        });
        await t.test("63: exact allowance leaves no optional hours until a matching approval is settled", async () => {
            await fixture();
            await Student.updateOne({ _id: f.student._id }, { $set: { currentSemester: 5 } });
            await Offering.updateMany({}, { $set: { eligibleSemesters: [5] } });
            await Course.updateOne({ _id: f.courses[0]._id }, { $set: { creditHours: 30 } });
            await Record.create({ student: f.student._id, course: f.courses[0]._id, term: f.otherTerm._id, status: "failed" });
            const mandatory = await save([item(0)]); assert.equal(mandatory.status, 200, JSON.stringify(mandatory.body));
            assert.equal(mandatory.body.schedule.selectedCreditHours, 30); assert.equal(mandatory.body.schedule.allowedCreditHours, 30);
            assert.equal((await save([item(0), item(1)])).status, 409);
            const approval = await ExtraHours.create({ student: f.student._id, advisor: f.users.advisor._id, term: f.term._id,
                courses: [{ course: f.courses[1]._id, courseCategory: "new", hours: 4, pricePerHour: 100, subtotal: 400 }],
                requestedHours: 4, totalCost: 400, requestStatus: "Pending", settlementStatus: "Pending",
                eligibilityChecks: { isOnProbation: false, graduatingWithinOneYear: true, standardAllowance: 30,
                    maximumAllowedHours: 34, currentSelectedHours: 30, eligible: true } });
            assert.equal((await save([item(0), item(1)])).status, 409);
            await ExtraHours.updateOne({ _id: approval._id }, { $set: { requestStatus: "Approved" } });
            assert.equal((await save([item(0), item(1)])).status, 409);
            for (const settlementStatus of ["Paid", "Deferred to Next Installment"]) {
                await ExtraHours.updateOne({ _id: approval._id }, { $set: { settlementStatus } });
                const result = await save([item(0), item(1)]); assert.equal(result.status, 200, JSON.stringify(result.body));
                assert.equal(result.body.schedule.selectedCreditHours, 34); assert.equal(result.body.schedule.allowedCreditHours, 34);
                assert.equal(result.body.schedule.extraCreditHours, 4);
                const context = (await get()).body;
                assert.equal(context.allowance.maximumApprovedTotal, 34);
                assert.equal(context.offerings.find(o => o._id === String(f.offerings[1]._id)).approvedExtraHours, 4);
            }
        });
        await t.test("63: pending/rejected and other-term removals do not waive a mandatory course; approved removals and completed retakes do", async () => {
            await fixture();
            await Record.create({ student: f.student._id, course: f.courses[0]._id, term: f.otherTerm._id, status: "unattended" });
            const removal = await Removal.collection.insertOne({ student: f.student._id, advisor: f.users.advisor._id,
                course: f.courses[0]._id, term: f.term._id, status: "Pending" });
            for (const status of ["Pending", "Rejected"]) {
                await Removal.updateOne({ _id: removal.insertedId }, { $set: { status } });
                assert.equal((await get()).body.mandatoryCourses.length, 1);
                assert.equal((await save([item(1)])).status, 409);
            }
            await Removal.updateOne({ _id: removal.insertedId }, { $set: { status: "Approved", term: f.otherTerm._id } });
            assert.equal((await get()).body.mandatoryCourses.length, 1);
            await Removal.updateOne({ _id: removal.insertedId }, { $set: { term: f.term._id } });
            assert.equal((await get()).body.mandatoryCourses.length, 0);
            assert.equal((await save([item(1)])).status, 200);
            await Removal.deleteMany({});
            await Record.create({ student: f.student._id, course: f.courses[0]._id, term: f.term._id, status: "completed", assessmentPeriod: "First Makeup" });
            assert.equal((await get()).body.mandatoryCourses.length, 0);
            const candidates = await api("advisor", "GET", `/students/${f.student._id}/mandatory-course-candidates?term=${f.term._id}`);
            assert.equal(candidates.body.count, 0);
        });
        await t.test("63: unavailable mandatory offerings are explained without relaxing eligibility", async () => {
            await fixture();
            await Record.create({ student: f.student._id, course: f.courses[0]._id, term: f.otherTerm._id, status: "failed" });
            await Offering.updateOne({ _id: f.offerings[0]._id }, { $set: { isPublished: false } });
            let context = (await get()).body;
            assert.match(context.mandatoryCourses[0].eligibilityIssues.join(), /No published offering/);
            // Option A: a mandatory course with no offering this term warns but does not block other courses.
            assert.equal(context.mandatoryCourses[0].availableThisTerm, false);
            const unblocked = await save([item(1)]);
            assert.equal(unblocked.status, 200);
            assert.match(unblocked.body.warnings.join(), /cannot be taken this term \(No published offering/);
            assert.equal((await save()).status, 200); // Incomplete drafts remain valid.
            await Offering.updateOne({ _id: f.offerings[0]._id }, { $set: { isPublished: true, eligibleMajors: ["DMET"] } });
            context = (await get()).body;
            assert.match(context.mandatoryCourses[0].eligibilityIssues.join(), /major or semester/);
            assert.equal((await save([item(0)])).status, 409);
            assert.equal((await save([item(1)])).status, 200); // Still not available to this student, so still not blocking.
        });
        await t.test("70: course selector data and direct saves agree on every academic exclusion", async () => {
            await fixture();
            await Record.create([
                { student: f.student._id, course: f.courses[0]._id, term: f.otherTerm._id, status: "failed" },
                { student: f.student._id, course: f.courses[0]._id, term: f.otherTerm._id, status: "completed", assessmentPeriod: "First Makeup" }
            ]);
            const cases = [
                { code: "ELIGIBLE", prerequisites: [f.courses[0]._id] },
                { code: "COMPLETED", completed: true, reason: /already completed/ },
                { code: "UNMET", prerequisites: [new mongoose.Types.ObjectId()], reason: /prerequisites/ },
                { code: "SEASON", offeringSeasons: ["Spring"], reason: /season/ },
                { code: "PROGRESSION", recommendedSemester: 5, reason: /progression/ },
                { code: "OVERRIDE", recommendedSemester: 1, recommendedSemestersByMajor: { CSEN: 5 }, reason: /progression/ },
                { code: "CURRICULUM", recommendedSemester: undefined, reason: /Curriculum semester/ },
                { code: "MAJOR", majors: ["DMET"], reason: /this major/ },
                { code: "OFFERMAJOR", eligibleMajors: ["DMET"], reason: /major or semester/ },
                { code: "OFFERSEM", eligibleSemesters: [5], reason: /major or semester/ },
                { code: "UNPUBLISHED", isPublished: false, absent: true },
                { code: "OTHERTERM", otherTerm: true, absent: true },
                { code: "NOOFFERING", noOffering: true, absent: true }
            ];
            for (const entry of cases) {
                const c = await Course.create({ name: entry.code, creditHours: 4, courseType: "core", majors: ["CSEN"],
                    recommendedSemester: 3, offeringSeasons: ["Winter"], ...entry }); entry.course = c;
                if (!entry.noOffering) entry.offering = await Offering.create({ course: c._id, term: entry.otherTerm ? f.otherTerm._id : f.term._id,
                    isPublished: entry.isPublished ?? true, eligibleMajors: entry.eligibleMajors || ["CSEN"], eligibleSemesters: entry.eligibleSemesters || [3], slots: [] });
                if (entry.completed) await Record.create({ student: f.student._id, course: c._id, term: f.otherTerm._id, status: "completed" });
            }
            const context = (await get("coordinator")).body;
            assert.equal(context.eligibilitySummary.publishedOfferings, 12);
            assert.equal(context.eligibilitySummary.eligibleOfferings, 2);
            for (const entry of cases) {
                const result = context.offerings.find(o => o.course?.code === entry.code);
                if (entry.absent) assert.equal(result, undefined, entry.code);
                else if (entry.reason) assert.match(result.eligibilityIssues.join(), entry.reason, entry.code);
                else assert.deepEqual(result.eligibilityIssues, []);
                if (entry.offering) {
                    const saved = await save([{ offering: String(entry.offering._id), selectedSlots: [] }]);
                    assert.equal(saved.status, entry.reason || entry.absent ? 409 : 200, `${entry.code}: ${JSON.stringify(saved.body)}`);
                }
            }
            assert.equal((await get()).body.schedule.courses[0].offering, String(cases[0].offering._id));
        });
        await t.test("70: all published eligible offerings are returned without pagination or teaching-group prerequisites", async () => {
            await fixture();
            for (let i = 0; i < 30; i++) {
                const c = await Course.create({ code: `EXTRA${i}`, name: `Eligible course ${i}`, creditHours: 1, courseType: "core",
                    majors: ["CSEN"], recommendedSemester: 3, offeringSeasons: ["Winter"] });
                await Offering.create({ course: c._id, term: f.term._id, isPublished: true, eligibleMajors: ["CSEN"], eligibleSemesters: [3], slots: [] });
            }
            const context = (await get()).body;
            assert.equal(context.offerings.length, 32); assert.equal(context.eligibilitySummary.eligibleOfferings, 32);
            const last = context.offerings.find(o => o.course.code === "EXTRA29"); assert.deepEqual(last.eligibilityIssues, []);
            assert.equal((await save([{ offering: last._id, selectedSlots: [] }])).status, 200);
            await Offering.updateMany({}, { $set: { isPublished: false } });
            const empty = await get(); assert.equal(empty.status, 200); assert.deepEqual(empty.body.offerings, []);
            assert.equal(empty.body.eligibilitySummary.publishedOfferings, 0);
            assert.ok(empty.body.eligibilitySummary.exclusionReasons.some(r => /published/.test(r.reason)));
        });
        await t.test("70: future results and unresolved record terms do not prove completion or prerequisites", async () => {
            await fixture();
            const future = await Term.create({ ...(await Term.findById(f.term._id).lean()), _id: new mongoose.Types.ObjectId(), academicYear: "2091/2092", isActive: false });
            await Record.create({ student: f.student._id, course: f.courses[0]._id, term: future._id, status: "completed" });
            await Course.updateOne({ _id: f.courses[1]._id }, { $set: { prerequisites: [f.courses[0]._id] } });
            let context = (await get()).body;
            assert.deepEqual(context.offerings.find(o => o.course.code === "DRAFT101").eligibilityIssues, []);
            assert.match(context.offerings.find(o => o.course.code === "DRAFT102").eligibilityIssues.join(), /prerequisites/);
            assert.equal((await save([item(1)])).status, 409);
            const later = await get("advisor", future);
            assert.equal(later.status, 200); assert.equal(later.body.eligibilitySummary.publishedOfferings, 0);
            await Record.create({ student: f.student._id, course: f.courses[0]._id, term: new mongoose.Types.ObjectId(), status: "completed" });
            context = (await get()).body;
            assert.match(context.offerings.find(o => o.course.code === "DRAFT101").eligibilityIssues.join(), /missing academic-term/);
            assert.equal((await save([item(0)])).status, 409);
            await Offering.create({ course: new mongoose.Types.ObjectId(), term: f.term._id, isPublished: true,
                eligibleMajors: ["CSEN"], eligibleSemesters: [3], slots: [] });
            const orphan = await get(); assert.equal(orphan.status, 200);
            assert.ok(orphan.body.offerings.some(o => !o.course && o.eligibilityIssues.some(issue => /catalogue/.test(issue))));
        });
        await t.test("73: totals refresh after saved selection and catalogue changes, including unavailable offerings", async () => {
            await fixture();
            let context = (await get()).body;
            assert.deepEqual(context.creditHours, { selectedCreditHours: 0, allowedCreditHours: 34, extraCreditHours: 0,
                approvedExtraCreditHours: 0, remainingCreditHours: 34, uncoveredCreditHours: 0 });
            await save([item(0), item(1)]);
            context = (await get("coordinator")).body;
            assert.equal(context.creditHours.selectedCreditHours, 8); assert.equal(context.creditHours.remainingCreditHours, 26);
            await Schedule.updateOne({ student: f.student._id }, { $set: { selectedCreditHours: 999, allowedCreditHours: 999, extraCreditHours: 999 } });
            await Course.updateOne({ _id: f.courses[0]._id }, { $set: { creditHours: 6 } });
            await Offering.updateOne({ _id: f.offerings[0]._id }, { $set: { isPublished: false } });
            const before = await Schedule.findOne({ student: f.student._id }).lean();
            context = (await get()).body;
            assert.equal(context.creditHours.selectedCreditHours, 10); assert.equal(context.creditHours.remainingCreditHours, 24);
            assert.equal(context.savedCourseDetails.length, 2); assert.equal(context.offerings.length, 1);
            assert.deepEqual(await Schedule.findById(before._id).lean(), before); // GET never repairs or writes cached totals.
            await Offering.updateOne({ _id: f.offerings[0]._id }, { $set: { isPublished: true } });
            await save([item(1)]);
            assert.equal((await get()).body.creditHours.selectedCreditHours, 4);
            await save([]);
            assert.equal((await get()).body.creditHours.remainingCreditHours, 34);
            await save([item(0)]); await Course.deleteOne({ _id: f.courses[0]._id });
            context = (await get()).body;
            assert.equal(context.creditHours.selectedCreditHours, null); assert.match(context.creditHours.issue, /missing or invalid/);
        });
        await t.test("73: only current-term approved and settled requests affect live displayed allowance", async () => {
            await fixture();
            await Student.updateOne({ _id: f.student._id }, { $set: { currentSemester: 5 } });
            await Offering.updateMany({}, { $set: { eligibleSemesters: [5] } });
            await Course.updateOne({ _id: f.courses[0]._id }, { $set: { creditHours: 30 } });
            const approval = await ExtraHours.create({ student: f.student._id, advisor: f.users.advisor._id, term: f.term._id,
                courses: [{ course: f.courses[1]._id, courseCategory: "new", hours: 4, pricePerHour: 800, subtotal: 3200 }],
                requestedHours: 4, totalCost: 3200, requestStatus: "Approved", settlementStatus: "Paid",
                eligibilityChecks: { isOnProbation: false, graduatingWithinOneYear: true, standardAllowance: 30,
                    maximumAllowedHours: 34, currentSelectedHours: 30, eligible: true } });
            assert.equal((await save([item(0), item(1)])).status, 200);
            for (const [requestStatus, settlementStatus, expected] of [["Pending","Paid",30], ["Rejected","Paid",30],
                ["Withdrawn","Paid",30], ["Approved","Awaiting Payment Choice",30], ["Approved","Paid",34],
                ["Approved","Deferred to Next Installment",34], ["Approved","Failed",30], ["Approved","Cancelled",30], ["Approved","Refunded",30]]) {
                await ExtraHours.updateOne({ _id: approval._id }, { $set: { requestStatus, settlementStatus } });
                const context = (await get()).body;
                assert.equal(context.creditHours.selectedCreditHours, 34); assert.equal(context.creditHours.extraCreditHours, 4);
                assert.equal(context.creditHours.allowedCreditHours, expected, `${requestStatus}/${settlementStatus}`);
                assert.equal(context.creditHours.approvedExtraCreditHours, expected - 30);
                assert.equal(context.creditHours.uncoveredCreditHours, 34 - expected);
            }
            await ExtraHours.updateOne({ _id: approval._id }, { $set: { term: f.otherTerm._id, settlementStatus: "Paid" } });
            assert.equal((await get()).body.creditHours.allowedCreditHours, 30);
            await Student.updateOne({ _id: f.student._id }, { $set: { gpa: 3.7 } });
            assert.equal((await get()).body.creditHours.allowedCreditHours, 23);
            assert.equal((await get("advisor", f.otherTerm)).body.creditHours.selectedCreditHours, 0);
        });
        await t.test("74: partial teaching groups and mandatory selections persist in MongoDB and continue in a new staff session", async () => {
            await fixture();
            const Activity = require("../models/ScheduleActivity");
            await Record.create([
                { student: f.student._id, course: f.courses[0]._id, term: f.otherTerm._id, status: "failed" },
                { student: f.student._id, course: f.courses[1]._id, term: f.otherTerm._id, status: "unattended" }
            ]);
            const original = f.offerings[0].slots[0].toObject(); delete original._id;
            await Offering.updateOne({ _id: f.offerings[0]._id }, { $set: { slots: [original,
                { ...original, day: "Tuesday" }, { ...original, type: "tutorial", day: "Wednesday" }] } });
            const configured = await Offering.findById(f.offerings[0]._id);
            const slotIds = configured.slots.map(slot => String(slot._id));
            const firstPartial = { offering: String(configured._id), selectedSlots: [slotIds[0]] };
            let result = await save([firstPartial]);
            assert.equal(result.status, 200, JSON.stringify(result.body));
            assert.ok(result.body.validationIssues.some(issue => issue.includes("DRAFT102")));
            assert.ok(result.body.validationIssues.some(issue => /complete lecture group/.test(issue)));
            assert.equal(result.body.schedule.status, "Draft"); assert.equal(result.body.schedule.processedAt, null);
            const savedId = result.body.schedule._id;

            // An independent database client verifies durable data, not a response/UI cache.
            const client = new mongoose.mongo.MongoClient(repl.getUri());
            try {
                await client.connect();
                const raw = await client.db(mongoose.connection.name).collection("schedules").findOne({ _id: new mongoose.Types.ObjectId(savedId) });
                assert.equal(raw.status, "Draft"); assert.equal(raw.version, 1); assert.equal(raw.courses.length, 1);
                assert.deepEqual(raw.courses[0].selectedSlots.map(String), [slotIds[0]]);
            } finally { await client.close(); }

            // Each request gets a new authenticated token, and can use either student-ID form.
            let reopened = await get("coordinator", f.term, String(f.student._id));
            assert.equal(reopened.status, 200);
            assert.equal(reopened.body.schedule._id, savedId);
            assert.deepEqual(reopened.body.schedule.courses[0].selectedSlots, [slotIds[0]]);
            result = await save([{ ...firstPartial, selectedSlots: [slotIds[0], slotIds[1]] }, item(1)], "coordinator");
            assert.equal(result.status, 200, JSON.stringify(result.body));
            assert.equal(result.body.schedule._id, savedId); assert.equal(result.body.schedule.version, 2);
            assert.equal(result.body.schedule.courses.length, 2);
            assert.deepEqual(result.body.schedule.courses[1].selectedSlots, []);
            assert.ok(result.body.validationIssues.some(issue => /tutorial|complete slot selection/.test(issue)));
            reopened = await get("advisor");
            assert.deepEqual(reopened.body.schedule.courses[0].selectedSlots, [slotIds[0], slotIds[1]]);
            assert.deepEqual(reopened.body.schedule.courses[1].selectedSlots, []);
            assert.equal(await Schedule.countDocuments(), 1); assert.equal(await Activity.countDocuments(), 0);
            assert.equal((await Student.findById(f.student._id)).workflowStatus, "Draft");
            const counts = (await Offering.findById(configured._id)).slots.map(slot => slot.assignedStudentCount);
            assert.deepEqual(counts, [1,1,0]);

            const before = await Schedule.findById(savedId).lean();
            for (const status of ["Ready for Student Review", "Processed"]) {
                const transition = await api("coordinator", "PATCH", `/student-schedules/${f.student.studentId}/status`, { status });
                assert.equal(transition.status, 409, JSON.stringify(transition.body));
                assert.deepEqual(await Schedule.findById(savedId).lean(), before);
            }
            assert.equal(await Activity.countDocuments(), 0);
            // Still editable after failed final checks, with partial groups retained exactly.
            result = await save([firstPartial, item(1)]);
            assert.equal(result.status, 200); assert.equal(result.body.schedule.version, 3);
            assert.deepEqual((await get()).body.schedule.courses[0].selectedSlots, [slotIds[0]]);
        });
        await t.test("74: empty and unconfigured-group drafts save without processing or requiring preferences", async () => {
            await fixture(); await Offering.updateOne({ _id: f.offerings[0]._id }, { $set: { slots: [] } });
            const empty = await save([], "coordinator"); assert.equal(empty.status, 200);
            const partial = await save([item(0)]); assert.equal(partial.status, 200, JSON.stringify(partial.body));
            assert.equal(partial.body.schedule._id, empty.body.schedule._id);
            assert.equal(partial.body.schedule.status, "Draft"); assert.equal(partial.body.schedule.processedAt, null);
            const reopened = (await get("coordinator")).body;
            assert.equal(reopened.schedule.courses[0].offering, item(0).offering);
            assert.deepEqual(reopened.schedule.courses[0].selectedSlots, []);
            assert.equal(await Preference.countDocuments(), 0);
            const continued = await save([item(0), item(1)], "coordinator");
            assert.equal(continued.status, 200); assert.equal(continued.body.schedule.courses.length, 2);
        });
        await t.test("ownership, roles and inactive advisors prevent unauthorized reads and creation", async () => {
            await fixture(); const body = { term: String(f.term._id), version: 0, policyVersion: 0, courses: [] };
            assert.equal((await api(null, "PUT", path(), body)).status, 401);
            for (const role of ["foreign", "administrator", "student"]) {
                assert.equal((await get(role)).status, 403); assert.equal((await api(role, "PUT", path(), body)).status, 403);
            }
            await User.updateOne({ _id: f.users.advisor._id }, { $set: { isInAdvisingSystem: false } });
            assert.equal((await api("advisor", "PUT", path(), body)).status, 403);
            assert.equal(await Schedule.countDocuments(), 0);
            await Student.updateOne({ _id: f.student._id }, { $set: { studentType: "normal" } });
            assert.equal((await api("coordinator", "PUT", path(), body)).status, 403);
        });
        await t.test("term/deadline/version validation and reviewed schedules preserve existing state", async () => {
            await fixture(); const body = { term: String(f.term._id), version: 0, policyVersion: 0, courses: [] };
            for (const change of [{ version: "0" }, { policyVersion: -1 }, { courses: null }, { term: "invalid" }]) {
                assert.equal((await api("advisor", "PUT", path(), { ...body, ...change })).status, 400);
            }
            assert.equal((await api("advisor", "PUT", path(), { ...body, term: String(new mongoose.Types.ObjectId()) })).status, 404);
            await Term.updateOne({ _id: f.term._id }, { $set: { advisingDeadline: new Date("2000-01-01") } });
            assert.equal((await api("advisor", "PUT", path(), body)).status, 403);
            assert.equal(await Schedule.countDocuments(), 0); assert.equal((await Student.findById(f.student._id)).advisingRevision, 0);
            await Term.updateOne({ _id: f.term._id }, { $set: { advisingDeadline: new Date("2090-12-01") } });
            await save();
            await Schedule.updateOne({ student: f.student._id }, { $set: { status: "Ready for Student Review" } });
            const before = await Schedule.findOne({ student: f.student._id }).lean();
            assert.equal((await save()).status, 409);
            assert.deepEqual(await Schedule.findById(before._id).lean(), before);
        });
        await t.test("student ID forms and selected terms identify separate drafts without overwriting", async () => {
            await fixture();
            const winter = await save(); const spring = await save([], "coordinator", f.otherTerm);
            assert.equal(winter.status, 200); assert.equal(spring.status, 200); assert.notEqual(winter.body.schedule._id, spring.body.schedule._id);
            assert.equal((await get("advisor", f.term, String(f.student._id))).body.schedule._id, winter.body.schedule._id);
            assert.equal(await Schedule.countDocuments({ student: f.student._id }), 2);
        });
        await t.test("concurrent creation and stale edits cannot replace an existing draft", async () => {
            await fixture(); const body = { term: String(f.term._id), version: 0, policyVersion: 0, courses: [] };
            const results = await Promise.all([api("advisor", "PUT", path(), body), api("coordinator", "PUT", path(), body)]);
            assert.deepEqual(results.map(r => r.status).sort(), [200, 409]); assert.equal(await Schedule.countDocuments(), 1);
            assert.equal((await save([item(0)])).status, 200);
            assert.equal((await api("advisor", "PUT", path(), body)).status, 409);
            assert.equal((await get()).body.schedule.courses.length, 1);
        });
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect(); await repl.stop();
        if (secret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = secret;
    }
});
