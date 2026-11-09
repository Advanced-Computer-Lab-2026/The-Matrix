// Requirements 110-114. Opt-in only: `npm run test:graduation:db`.
// Starts its OWN temporary MongoDB; never reads .env or touches the app database.
const test = require("node:test");
const assert = require("node:assert/strict");

test("Graduation plan review (110-114) on an isolated MongoDB", { skip: process.env.MATRIX_GRADUATION_DB_TEST !== "1", timeout: 900000 }, async t => {
    const { MongoMemoryServer } = require("mongodb-memory-server");
    const mongoose = require("mongoose");
    const express = require("express");
    const jwt = require("jsonwebtoken");
    const { randomUUID } = require("node:crypto");
    const User = require("../models/User");
    const Student = require("../models/Student");
    const Course = require("../models/Course");
    const Plan = require("../models/GraduationPlan");
    const ExitExam = require("../models/ExitExamRequest");
    const Notification = require("../models/Notification");

    const mongo = await MongoMemoryServer.create({ binary: { downloadDir: require("node:path").resolve(__dirname, "../../.cache/mongodb") } });
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = randomUUID();
    let server;
    try {
        await mongoose.connect(mongo.getUri(), { dbName: "graduation_test" });
        const app = express();
        app.use(express.json());
        app.use("/api/graduation-plans", require("../routes/graduationPlanRoutes"));
        server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
        const base = `http://127.0.0.1:${server.address().port}/api/graduation-plans`;
        let f;
        async function api(who, method, path = "", body) {
            const headers = { "Content-Type": "application/json" };
            if (who) headers.Authorization = `Bearer ${jwt.sign({ id: f.users[who]._id, jti: randomUUID() }, process.env.JWT_SECRET)}`;
            const response = await fetch(base + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
            return { status: response.status, body: await response.json() };
        }
        const ids = r => r.body.plans.map(p => String(p._id)).sort();
        const sorted = (...plans) => plans.map(p => String(p._id)).sort();

        async function fixture() {
            for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
            const users = {};
            const accounts = {
                coordinator: ["coordinator", "Mariam Coordinator", "mariam.c@guc.edu.eg"],
                ahmed: ["advisor", "Ahmed Hassan", "ahmed.hassan@guc.edu.eg"],
                nour: ["advisor", "Nour Mahmoud", "nour.mahmoud@guc.edu.eg"],
                admin: ["administrator", "Admin", "admin@guc.edu.eg"],
                fares: ["advising_student", "Fares Student", "fares@student.guc.edu.eg"],
                hana: ["advising_student", "Hana Student", "hana@student.guc.edu.eg"],
                normal: ["normal_student", "Normal Student", "normal@student.guc.edu.eg"]
            };
            for (const [key, [role, fullName, email]] of Object.entries(accounts)) {
                users[key] = await User.create({ fullName, email, password: "unused", role, isInAdvisingSystem: role === "advisor" });
            }
            const studentDoc = (user, studentId, studentType, advisor) => Student.create({
                user: user._id, studentId, studentType, major: "CSEN", currentSemester: 8, studyGroup: 1, gpa: 2.5,
                academicStanding: "Good Academic Standing", assignedAdvisor: advisor?._id || null,
                workflowStatus: studentType === "advising" ? "Not Started" : "Schedule Assigned"
            });
            const students = {
                fares: await studentDoc(users.fares, "64-10001", "advising", users.ahmed),
                hana: await studentDoc(users.hana, "64-10002", "advising", users.nour),
                normal: await studentDoc(users.normal, "64-10006", "normal")
            };
            const course = (code, creditHours) => Course.create({ code, name: `${code} name`, creditHours, courseType: "core", majors: ["CSEN"], recommendedSemester: 8, offeringSeasons: ["Winter", "Spring", "Summer"] });
            const c1 = await course("CSEN501", 4), c2 = await course("CSEN601", 6), c3 = await course("CSEN403", 4);
            const year = "2026/2027";
            const terms = (...list) => list.map(([season, academicYear, courses]) => ({ season, academicYear, courses }));
            const approved = await ExitExam.create({ student: students.hana._id, advisor: users.nour._id, course: c3._id, reason: "Not offered", status: "Approved" });
            const pending = await ExitExam.create({ student: students.fares._id, advisor: users.ahmed._id, course: c3._id, reason: "Not offered" });
            const plans = {
                submitted: await Plan.create({ student: students.fares._id, advisor: users.ahmed._id, status: "Submitted", submittedAt: new Date("2026-05-10T12:00:00Z"),
                    plannedTerms: terms(["Spring", year, [c2._id]], ["Winter", year, [c1._id]]) }),
                draft: await Plan.create({ student: students.fares._id, advisor: users.ahmed._id, status: "Draft",
                    plannedTerms: terms(["Winter", year, [c1._id]]) }),
                returned: await Plan.create({ student: students.fares._id, advisor: users.ahmed._id, status: "Draft", submittedAt: new Date("2026-05-01T08:00:00Z"),
                    plannedTerms: terms(["Winter", year, [c1._id]]),
                    decisionHistory: [{ decision: "Rejected", coordinator: users.coordinator._id, responseNote: "Fix it" }] }),
                hanaSubmitted: await Plan.create({ student: students.hana._id, advisor: users.nour._id, status: "Submitted", submittedAt: new Date("2026-05-11T00:00:00Z"),
                    exitExamRequest: approved._id, plannedTerms: terms(["Winter", year, [c1._id]], ["Summer", year, [c2._id]]) }),
                hanaAccepted: await Plan.create({ student: students.hana._id, advisor: users.nour._id, status: "Accepted", submittedAt: new Date("2026-04-01T00:00:00Z"), acceptedAt: new Date("2026-04-03T00:00:00Z"),
                    plannedTerms: terms(["Winter", year, [c1._id]]),
                    decisionHistory: [
                        { decision: "Rejected", coordinator: users.coordinator._id, responseNote: "Earlier rejection" },
                        { decision: "Accepted", coordinator: users.coordinator._id, responseNote: "Looks good" }
                    ] }),
                tooLong: await Plan.create({ student: students.fares._id, advisor: users.ahmed._id, status: "Submitted", submittedAt: new Date("2026-05-12T00:00:00Z"),
                    plannedTerms: terms(["Winter", year, [c1._id]], ["Winter", "2027/2028", [c2._id]]) }),
                pendingExam: await Plan.create({ student: students.fares._id, advisor: users.ahmed._id, status: "Submitted", submittedAt: new Date("2026-05-13T00:00:00Z"),
                    exitExamRequest: pending._id, plannedTerms: terms(["Winter", year, [c1._id]]) })
            };
            f = { users, students, plans, approved, pending };
        }

        await t.test("110: access control and role-based visibility", async () => {
            await fixture();
            assert.equal((await api(null, "GET")).status, 401);
            for (const who of ["admin", "normal", "fares"]) assert.equal((await api(who, "GET")).status, 403);

            const p = f.plans;
            const coordinator = await api("coordinator", "GET");
            assert.equal(coordinator.status, 200);
            assert.deepEqual(ids(coordinator), sorted(p.submitted, p.hanaSubmitted, p.hanaAccepted, p.tooLong, p.pendingExam));
            assert.equal(coordinator.body.total, 5);
            assert.ok(coordinator.body.advisors.length >= 2);

            const ahmed = await api("ahmed", "GET");
            assert.deepEqual(ids(ahmed), sorted(p.submitted, p.returned, p.tooLong, p.pendingExam));
            assert.equal(ahmed.body.plans.find(x => String(x._id) === String(p.returned._id)).displayStatus, "Rejected");
            assert.deepEqual(ids(await api("nour", "GET")), sorted(p.hanaSubmitted, p.hanaAccepted));

            // Details: private drafts never leak.
            assert.equal((await api("coordinator", "GET", `/${p.draft._id}`)).status, 404);
            assert.equal((await api("coordinator", "GET", `/${p.returned._id}`)).status, 404);
            assert.equal((await api("nour", "GET", `/${p.draft._id}`)).status, 404);
            assert.equal((await api("nour", "GET", `/${p.submitted._id}`)).status, 404);
            assert.equal((await api("ahmed", "GET", `/${p.draft._id}`)).status, 200);
            assert.equal((await api("coordinator", "GET", "/not-an-id")).status, 400);
            const detail = await api("coordinator", "GET", `/${p.submitted._id}`);
            assert.equal(detail.status, 200);
            const plan = detail.body.graduationPlan;
            assert.deepEqual(plan.plannedTerms.map(x => x.season), ["Winter", "Spring"], "terms are chronological");
            assert.equal(plan.student.studentId, "64-10001");
            assert.equal(plan.advisor.email, "ahmed.hassan@guc.edu.eg");
            assert.equal(plan.plannedTerms[0].courses[0].code, "CSEN501");
            assert.equal(plan.totalCreditHours, 10);
        });

        await t.test("111: filters by status, advisor and submission date", async () => {
            await fixture();
            const p = f.plans;
            assert.deepEqual(ids(await api("coordinator", "GET", "?status=Accepted")), sorted(p.hanaAccepted));
            assert.deepEqual(ids(await api("coordinator", "GET", "?status=Submitted")), sorted(p.submitted, p.hanaSubmitted, p.tooLong, p.pendingExam));
            assert.deepEqual(ids(await api("coordinator", "GET", `?advisor=${f.users.nour._id}`)), sorted(p.hanaSubmitted, p.hanaAccepted));
            assert.deepEqual(ids(await api("coordinator", "GET", "?from=2026-05-10&to=2026-05-11")), sorted(p.submitted, p.hanaSubmitted));
            assert.deepEqual(ids(await api("coordinator", "GET", "?date=2026-05-12")), sorted(p.tooLong));
            assert.deepEqual(ids(await api("coordinator", "GET", `?status=Submitted&advisor=${f.users.ahmed._id}&from=2026-05-12`)), sorted(p.tooLong, p.pendingExam));
            assert.deepEqual(ids(await api("ahmed", "GET", "?status=Rejected")), sorted(p.returned));
            for (const bad of ["?status=Draft", "?status=Rejected", "?advisor=xyz", "?from=2026-13-01", "?from=2026-05-12&to=2026-05-01", "?page=0"]) {
                assert.equal((await api("coordinator", "GET", bad)).status, 400, bad);
            }
        });

        await t.test("112: search by student ID, advisor name or GUC email", async () => {
            await fixture();
            const p = f.plans;
            const nourPlans = sorted(p.hanaSubmitted, p.hanaAccepted);
            const faresPlans = sorted(p.submitted, p.tooLong, p.pendingExam);
            for (const search of ["64-10002", "nour mahmoud", "NOUR", "nour.mahmoud@guc.edu.eg", "hana@student.guc.edu.eg"]) {
                assert.deepEqual(ids(await api("coordinator", "GET", `?search=${encodeURIComponent(search)}`)), nourPlans, search);
            }
            for (const search of ["64-10001", "Ahmed Hassan", "ahmed.hassan@guc"]) {
                assert.deepEqual(ids(await api("coordinator", "GET", `?search=${encodeURIComponent(search)}`)), faresPlans, search);
            }
            assert.equal((await api("coordinator", "GET", "?search=.*")).body.total, 0, "regex characters are literal");
            assert.equal((await api("coordinator", "GET", `?search=${"x".repeat(201)}`)).status, 400);
            assert.deepEqual(ids(await api("coordinator", "GET", "?search=64-10002&status=Accepted")), sorted(p.hanaAccepted));
            // Advisors only ever search inside their own plans.
            assert.equal((await api("ahmed", "GET", "?search=64-10002")).body.total, 0);
        });

        await t.test("113: coordinator accepts or rejects with a response note", async () => {
            await fixture();
            const p = f.plans;
            const decide = (who, plan, body) => api(who, "PATCH", `/${plan._id}/decision`, body);
            const accept = { decision: "Accepted", responseNote: "Can graduate within one year", confirmOneYear: true };
            for (const who of ["ahmed", "admin", "fares"]) assert.equal((await decide(who, p.submitted, accept)).status, 403);
            assert.equal((await decide("coordinator", p.submitted, { ...accept, responseNote: "   " })).status, 400);
            assert.equal((await decide("coordinator", p.submitted, { ...accept, decision: "Maybe" })).status, 400);
            assert.equal((await decide("coordinator", p.submitted, { ...accept, confirmOneYear: false })).status, 400);
            assert.equal((await decide("coordinator", p.tooLong, accept)).status, 409, "spans more than one year");
            assert.equal((await decide("coordinator", p.pendingExam, accept)).status, 409, "exit exam still pending");
            assert.equal((await decide("coordinator", p.draft, accept)).status, 404, "private drafts are invisible");
            assert.equal((await decide("coordinator", p.hanaAccepted, accept)).status, 409, "already accepted");

            // Exactly one of two simultaneous decisions wins.
            const results = await Promise.all([decide("coordinator", p.submitted, accept), decide("coordinator", p.submitted, accept)]);
            assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
            const accepted = await Plan.findById(p.submitted._id);
            assert.equal(accepted.status, "Accepted");
            assert.ok(accepted.acceptedAt);
            assert.equal(accepted.decisionHistory.length, 1);
            assert.equal(accepted.decisionHistory[0].responseNote, "Can graduate within one year");

            // An approved exit exam allows acceptance; rejection is allowed whatever the blockers.
            assert.equal((await decide("coordinator", p.hanaSubmitted, accept)).status, 200);
            const rejected = await decide("coordinator", p.tooLong, { decision: "Rejected", responseNote: "Fit it into one year" });
            assert.equal(rejected.status, 200);
            assert.equal(rejected.body.graduationPlan.status, "Draft");
            assert.equal(rejected.body.graduationPlan.displayStatus, "Rejected");
            assert.equal((await api("coordinator", "GET", `/${p.tooLong._id}`)).status, 404, "rejected plan is a private draft again");
            const advisorView = await api("ahmed", "GET", `/${p.tooLong._id}`);
            assert.equal(advisorView.body.graduationPlan.lastDecision.responseNote, "Fit it into one year");

            // Submitted/accepted plans are read-only; only the creator may edit a draft.
            assert.equal((await api("ahmed", "PUT", `/${p.submitted._id}`, {})).status, 409);
            assert.equal((await api("nour", "PUT", `/${p.tooLong._id}`, {})).status, 404);

            const notes = await Notification.find({ type: "graduation_plan_decided" });
            assert.ok(notes.some(n => String(n.recipient) === String(f.users.ahmed._id) && /accepted/i.test(n.title)));
            assert.ok(notes.some(n => String(n.recipient) === String(f.users.fares._id) && /accepted/i.test(n.title)));
            assert.ok(notes.some(n => String(n.recipient) === String(f.users.ahmed._id) && /rejected/i.test(n.title)));
            assert.ok(!notes.some(n => String(n.recipient) === String(f.users.fares._id) && /rejected/i.test(n.title)), "students are not told about rejected drafts");
        });

        await t.test("114: advising student sees only an accepted plan", async () => {
            await fixture();
            const p = f.plans;
            for (const who of ["coordinator", "ahmed", "normal"]) assert.equal((await api(who, "GET", "/my")).status, 403);
            const before = await api("fares", "GET", "/my");
            assert.equal(before.status, 200);
            assert.equal(before.body.graduationPlan, null, "submitted but not accepted is hidden");
            assert.equal((await api("fares", "GET", `/${p.submitted._id}`)).status, 404);

            const hana = await api("hana", "GET", "/my");
            assert.equal(String(hana.body.graduationPlan._id), String(p.hanaAccepted._id));
            assert.deepEqual(hana.body.graduationPlan.decisionHistory.map(d => d.decision), ["Accepted"], "earlier rejections are not shown");
            assert.equal((await api("fares", "GET", `/${p.hanaAccepted._id}`)).status, 404, "other students cannot view it");

            await api("coordinator", "PATCH", `/${p.submitted._id}/decision`, { decision: "Accepted", responseNote: "OK", confirmOneYear: true });
            const after = await api("fares", "GET", "/my");
            assert.equal(String(after.body.graduationPlan._id), String(p.submitted._id));
            assert.equal(after.body.graduationPlan.plannedTerms.length, 2);
            assert.equal((await api("fares", "GET", `/${p.submitted._id}`)).status, 200);
        });
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect();
        await mongo.stop();
        process.env.JWT_SECRET = previousSecret;
    }
});
