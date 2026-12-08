// Opt-in only (npm run test:backontrack:db). Starts its OWN temporary MongoDB;
// it never reads .env or MONGO_URI and never touches the real database.
// Covers the Back on Track use cases end to end through the real routes.
const test = require("node:test");
const assert = require("node:assert/strict");

test("Back on Track end to end on an isolated MongoDB", { skip: process.env.MATRIX_BOT_DB_TEST !== "1", timeout: 900000 }, async t => {
    const { MongoMemoryServer } = require("mongodb-memory-server");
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
    const CounselingSession = require("../models/CounselingSession");
    const { runMonitoring } = require("../services/backOnTrack");

    const mongo = await MongoMemoryServer.create({ binary: { downloadDir: require("node:path").resolve(__dirname, "../../.cache/mongodb") } });
    let server;
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = randomUUID();
    const DAY = 24 * 60 * 60 * 1000;
    try {
        await mongoose.connect(mongo.getUri(), { dbName: `bot_test_${randomUUID().replaceAll("-", "")}` });
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
        const app = express(); app.use(express.json());
        app.use("/api/back-on-track", require("../routes/backOnTrackRoutes"));
        server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
        const base = `http://127.0.0.1:${server.address().port}/api/back-on-track`;

        const users = {};
        async function api(userKey, method, path, body) {
            const headers = { "Content-Type": "application/json", Authorization: `Bearer ${jwt.sign({ id: users[userKey]._id, jti: randomUUID() }, process.env.JWT_SECRET)}` };
            const response = await fetch(base + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
            return { status: response.status, body: await response.json() };
        }
        const notes = (key, type) => Notification.find({ recipient: users[key]._id, ...(type ? { type } : {}) }).lean();

        // ---- fixture: Omar (advising, slipping + probation), Mona (normal, failed a course), Karim (normal, fine)
        const roles = { admin: "administrator", coordinator: "coordinator", advisor: "advisor", advisor2: "advisor", omar: "advising_student", mona: "normal_student", karim: "normal_student" };
        for (const [key, role] of Object.entries(roles)) {
            users[key] = await User.create({ fullName: key, email: `${key}@${role.includes("student") ? "student." : ""}guc.edu.eg`, password: "unused", role });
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

        await t.test("UC-1: only an Administrator creates counselors, with a staff email", async () => {
            assert.equal((await api("coordinator", "POST", "/counselors", { fullName: "X", email: "x@guc.edu.eg", password: "Password123!" })).status, 403);
            assert.equal((await api("admin", "POST", "/counselors", { fullName: "X", email: "x@student.guc.edu.eg", password: "Password123!" })).status, 400);
            const nour = await api("admin", "POST", "/counselors", { fullName: "Ms. Nour", email: "nour@guc.edu.eg", password: "Password123!" });
            const hany = await api("admin", "POST", "/counselors", { fullName: "Mr. Hany", email: "hany@guc.edu.eg", password: "Password123!" });
            assert.equal(nour.status, 201);
            users.nour = await User.findById(nour.body.counselor.id);
            users.hany = await User.findById(hany.body.counselor.id);
            assert.equal(users.nour.role, "counselor");
        });

        await t.test("UC-4: the AI monitor flags Omar and Mona, not Karim, once per term", async () => {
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
            const started = await api("coordinator", "POST", "/monitoring/run");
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
            assert.equal(status.summary.total, status.summary.checked);
            assert.equal(status.progress.step, "done");
        });

        await t.test("UC-6: dismissing blocks a new AI email this term; accepting assigns the least-loaded counselor", async () => {
            const omarOffer = await SupportOffer.findOne({ student: students.omar._id, status: "pending" });
            assert.equal((await api("omar", "POST", `/offers/${omarOffer._id}/respond`, { decision: "dismiss" })).status, 200);
            const after = await runMonitoring({ mailer: async () => { throw new Error("no"); }, writer: async () => ({ body: "x", writtenBy: "template" }), delayMs: 0 });
            assert.equal(after.offersCreated, 0);

            const monaOffer = await SupportOffer.findOne({ student: students.mona._id, status: "pending" });
            assert.equal((await api("omar", "POST", `/offers/${monaOffer._id}/respond`, { decision: "accept" })).status, 404, "a student cannot answer someone else's offer");
            const accepted = await api("mona", "POST", `/offers/${monaOffer._id}/respond`, { decision: "accept" });
            assert.equal(accepted.status, 200);
            const monaCase = await SupportCase.findById(accepted.body.caseId).lean();
            assert.ok([String(users.nour._id), String(users.hany._id)].includes(String(monaCase.counselor)));
            users.monaCounselorKey = String(monaCase.counselor) === String(users.nour._id) ? "nour" : "hany";
        });

        await t.test("UC-5: an advisor refers only their own student; Omar accepts and gets the other counselor", async () => {
            assert.equal((await api("advisor2", "POST", "/referrals", { studentId: students.omar._id, reason: "x" })).status, 403);
            const referral = await api("advisor", "POST", "/referrals", { studentId: students.omar._id, reason: "two failed courses, worth a talk" });
            assert.equal(referral.status, 201);
            assert.equal((await api("advisor", "POST", "/referrals", { studentId: students.omar._id })).status, 409, "only one open referral");
            const status = await api("advisor", "GET", `/students/${students.omar._id}/status`);
            assert.equal(status.body.referral.status, "Referred");

            const overview = await api("omar", "GET", "/me");
            assert.equal(overview.body.offer.source, "advisor_referral");
            const accepted = await api("omar", "POST", `/offers/${overview.body.offer.id}/respond`, { decision: "accept" });
            assert.equal(accepted.status, 200);
            const omarCase = await SupportCase.findById(accepted.body.caseId).lean();
            const expected = users.monaCounselorKey === "nour" ? "hany" : "nour";
            assert.equal(String(omarCase.counselor), String(users[expected]._id), "fewest open cases wins");
            users.omarCounselorKey = expected;
            assert.equal((await api("advisor", "GET", `/students/${students.omar._id}/status`)).body.referral.status, "Accepted");
            assert.equal((await notes("advisor", "support_response")).length, 1);
        });

        await t.test("UC-7: the private check-in is validated and saved", async () => {
            assert.equal((await api("omar", "PUT", "/me/check-in", { categories: ["bogus"] })).status, 400);
            assert.equal((await api("omar", "PUT", "/me/check-in", { categories: ["adapting_to_university"], note: "x".repeat(1001) })).status, 400);
            const saved = await api("omar", "PUT", "/me/check-in", { categories: ["adapting_to_university"], note: "Lectures in English are hard to follow." });
            assert.equal(saved.status, 200);
        });

        let slotId;
        await t.test("UC-8, UC-9, UC-10: slots, overlap, booking race and the 2-hour rule", async () => {
            const c = users.omarCounselorKey;
            const start = new Date(now + 3 * DAY);
            const slot = await api(c, "POST", "/counselor/slots", { start: start.toISOString(), place: "C7.201" });
            assert.equal(slot.status, 201);
            assert.equal((await api(c, "POST", "/counselor/slots", { start: new Date(start.getTime() + 10 * 60000).toISOString(), place: "C7.201" })).status, 409);
            slotId = slot.body.slot.id;

            const slots = await api("omar", "GET", "/me/slots");
            assert.deepEqual(slots.body.slots.map(s => s.id), [slotId]);
            const results = await Promise.all([api("omar", "POST", `/sessions/${slotId}/book`), api("omar", "POST", `/sessions/${slotId}/book`)]);
            assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
            assert.equal((await api("mona", "POST", `/sessions/${slotId}/book`)).status, 409, "another counselor's student cannot book it");

            // A session less than 2 hours away cannot be cancelled by the student.
            await CounselingSession.updateOne({ _id: slotId }, { $set: { start: new Date(Date.now() + 60 * 60000), end: new Date(Date.now() + 90 * 60000) } });
            assert.equal((await api("omar", "POST", `/sessions/${slotId}/cancel`)).status, 409);
            await CounselingSession.updateOne({ _id: slotId }, { $set: { start: new Date(Date.now() - 60 * 60000), end: new Date(Date.now() - 30 * 60000) } });
        });

        await t.test("UC-11, UC-17, UC-18: notes, root cause gate, recommendation to the advisor", async () => {
            const c = users.omarCounselorKey;
            const cases = await api(c, "GET", "/counselor/cases");
            const caseId = cases.body.cases.find(item => item.student.studentId === "91-00001").id;
            assert.equal((await api(c, "PUT", `/counselor/sessions/${slotId}/note`, { text: "Struggles with English lectures." })).status, 200);
            assert.equal((await api(c, "POST", `/counselor/cases/${caseId}/recommendations`, { type: "lighter_course_load", reason: "x" })).status, 409, "needs an academic cause first");
            assert.equal((await api(c, "PUT", `/counselor/cases/${caseId}/root-cause`, { causes: [{ kind: "academic", category: "health" }] })).status, 400);
            assert.equal((await api(c, "PUT", `/counselor/cases/${caseId}/root-cause`, { causes: [{ kind: "academic", category: "language" }] })).status, 200);
            const recommendation = await api(c, "POST", `/counselor/cases/${caseId}/recommendations`, { type: "lighter_course_load", reason: "English-language difficulty; a lighter load next term would help" });
            assert.equal(recommendation.status, 201);
            assert.equal(recommendation.body.recommendation.recipientRole, "advisor");
            assert.equal((await notes("advisor", "counselor_recommendation")).length, 1);

            const other = c === "nour" ? "hany" : "nour";
            assert.equal((await api(other, "GET", `/counselor/cases/${caseId}`)).status, 404, "another counselor cannot open the case");
            const detail = await api(c, "GET", `/counselor/cases/${caseId}`);
            assert.equal(detail.body.sessions[0].note, "Struggles with English lectures.");
            // 120 completed + 5 registered hours: even 0.7s cannot pull 3.85 under 3.70 this term.
            assert.equal(detail.body.path.items.find(item => item.reason === "probation").target.status, "not_this_term");
        });

        await t.test("UC-16: staff never see private data, and cannot reach counselor endpoints", async () => {
            const status = await api("advisor", "GET", `/students/${students.omar._id}/status`);
            const text = JSON.stringify(status.body);
            for (const secret of ["English lectures", "adapting_to_university", "Lectures in English", "checkIn", "rootCause", "\"category\""]) {
                assert.ok(!text.includes(secret), `advisor response leaked ${secret}`);
            }
            assert.equal(status.body.recommendations.length, 1);
            for (const key of ["advisor", "coordinator", "admin"]) {
                assert.equal((await api(key, "GET", "/counselor/cases")).status, 403);
                assert.equal((await api(key, "GET", "/me")).status, 403);
            }
        });

        await t.test("UC-18: the advisor answers; normal students' recommendations go to the Coordinator", async () => {
            const list = await api("advisor", "GET", "/recommendations");
            const id = list.body.recommendations[0].id;
            assert.equal((await api("advisor2", "PATCH", `/recommendations/${id}`, { status: "done" })).status, 403);
            assert.equal((await api("advisor", "PATCH", `/recommendations/${id}`, { status: "done", reply: "Lighter load planned" })).status, 200);
            assert.equal((await api("advisor", "PATCH", `/recommendations/${id}`, { status: "done" })).status, 409);

            const mc = users.monaCounselorKey;
            const caseId = (await api(mc, "GET", "/counselor/cases")).body.cases.find(item => item.student.studentId === "91-00002").id;
            await api(mc, "PUT", `/counselor/cases/${caseId}/root-cause`, { causes: [{ kind: "academic", category: "study_skills" }] });
            const rec = await api(mc, "POST", `/counselor/cases/${caseId}/recommendations`, { type: "other", reason: "Study-skills workshop would help" });
            assert.equal(rec.body.recommendation.recipientRole, "coordinator");
            assert.equal((await api("coordinator", "GET", "/recommendations")).body.recommendations.length, 1);
        });

        await t.test("UC-3, UC-12, UC-13: catalog items in the plan, removed resources stay marked", async () => {
            const resource = await api("admin", "POST", "/resources", { name: "English academic support", type: "english_support", schedule: "Sunday 2:00", location: "C7.201" });
            assert.equal(resource.status, 201);
            const c = users.omarCounselorKey;
            const caseId = (await api(c, "GET", "/counselor/cases")).body.cases.find(item => item.student.studentId === "91-00001").id;
            const item = await api(c, "POST", `/counselor/cases/${caseId}/plan`, { resourceId: resource.body.resource.id, goal: "attend every week" });
            assert.equal(item.status, 201);
            assert.equal((await api("admin", "DELETE", `/resources/${resource.body.resource.id}`)).status, 200);
            assert.equal((await api(c, "POST", `/counselor/cases/${caseId}/plan`, { resourceId: resource.body.resource.id })).status, 404);
            const overview = await api("omar", "GET", "/me");
            assert.equal(overview.body.plan[0].noLongerOffered, true);
            assert.equal((await api("mona", "PATCH", `/me/plan/${item.body.item.id}`, { status: "done" })).status, 404);
            assert.equal((await api("omar", "PATCH", `/me/plan/${item.body.item.id}`, { status: "in_progress" })).status, 200);
        });

        await t.test("UC-2: reassignment hides the old counselor's notes from the new one", async () => {
            const oldKey = users.omarCounselorKey, newKey = oldKey === "nour" ? "hany" : "nour";
            assert.equal((await api("admin", "PUT", `/students/${students.omar._id}/counselor`, { counselorId: users[newKey]._id })).status, 200);
            const caseId = (await api(newKey, "GET", "/counselor/cases")).body.cases.find(item => item.student.studentId === "91-00001").id;
            const detail = await api(newKey, "GET", `/counselor/cases/${caseId}`);
            assert.ok(detail.body.sessions.every(session => session.note === ""));
            assert.equal((await api(oldKey, "GET", `/counselor/cases/${caseId}`)).status, 404);
            users.omarCounselorKey = newKey;
        });

        await t.test("UC-14: clearing transfer; UC-19 closing a case; UC-15 masked statistics", async () => {
            assert.equal((await api("advisor2", "POST", `/students/${students.omar._id}/clear-transfer`)).status, 403);
            assert.equal((await api("advisor", "POST", `/students/${students.omar._id}/clear-transfer`)).status, 200);
            const path = (await api("omar", "GET", "/me")).body.path;
            assert.equal(path.items.find(item => item.reason === "transfer").cleared, true);
            assert.equal(path.allCleared, false);

            const c = users.omarCounselorKey;
            const caseId = (await api(c, "GET", "/counselor/cases")).body.cases.find(item => item.student.studentId === "91-00001").id;
            assert.equal((await api(c, "POST", `/counselor/cases/${caseId}/close`, { reason: "goals_met" })).status, 200);
            assert.equal((await api(c, "POST", `/counselor/cases/${caseId}/close`, { reason: "goals_met" })).status, 409);
            assert.equal((await api("omar", "GET", "/me")).body.supportCase.status, "closed");

            const stats = await api("coordinator", "GET", "/statistics");
            assert.equal(stats.body.statistics.aiWarningsSent, "fewer than 3");
            assert.equal(stats.body.statistics.checkInCategories.adapting_to_university, "fewer than 3");
            assert.equal(stats.body.statistics.checkInCategories.health, 0);
            assert.equal((await api("advisor", "GET", "/statistics")).status, 403);
        });

        await t.test("UC-1: deactivating a counselor unassigns their open cases", async () => {
            const key = users.monaCounselorKey;
            const result = await api("admin", "PATCH", `/counselors/${users[key]._id}/status`, { active: false });
            assert.equal(result.body.studentsUnassigned, 1);
            const overview = await api("mona", "GET", "/me");
            assert.equal(overview.body.supportCase.counselor, null);
        });
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect();
        await mongo.stop();
        process.env.JWT_SECRET = previousSecret;
    }
});
