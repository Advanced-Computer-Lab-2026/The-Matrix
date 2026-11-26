// Opt-in only (npm run test:payments:db). Starts its OWN temporary MongoDB
// replica set with mongodb-memory-server; it never reads .env or MONGO_URI and
// never touches the application's database.
// Covers Requirements 90-94, 97 and 120 over HTTP with real transactions.
const test = require("node:test");
const assert = require("node:assert/strict");

test("extra-hours settlement over HTTP on an isolated MongoDB replica set", { skip: process.env.MATRIX_PAYMENTS_DB_TEST !== "1", timeout: 900000 }, async t => {
    const { MongoMemoryReplSet } = require("mongodb-memory-server");
    const mongoose = require("mongoose");
    const express = require("express");
    const jwt = require("jsonwebtoken");
    const { randomUUID } = require("node:crypto");
    const User = require("../models/User");
    const Student = require("../models/Student");
    const Term = require("../models/AcademicTerm");
    const Course = require("../models/Course");
    const ExtraHoursRequest = require("../models/ExtraHoursRequest");
    const FinancialRecord = require("../models/FinancialRecord");
    const WalletTransaction = require("../models/WalletTransaction");
    const Notification = require("../models/Notification");
    const Standing = require("../models/StudentTermStanding");
    const Warning = require("../models/ProbationWarning");
    const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 60000 }], binary: { downloadDir: require("node:path").resolve(__dirname, "../../.cache/mongodb") } });
    let server;
    const saved = { JWT_SECRET: process.env.JWT_SECRET, STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY, PAYMENT_GATEWAY: process.env.PAYMENT_GATEWAY };
    process.env.JWT_SECRET = randomUUID();
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.PAYMENT_GATEWAY;
    try {
        await mongoose.connect(repl.getUri(), { dbName: `payments_test_${randomUUID().replaceAll("-", "")}` });
        const app = express(); app.use(express.json());
        app.use("/api/payments", require("../routes/paymentRoutes"));
        app.use("/api/sandbox-gateway", require("../routes/sandboxGatewayRoutes"));
        app.use("/api/workflow-requests", require("../routes/workflowRequestRoutes"));
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
        server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
        const origin = `http://127.0.0.1:${server.address().port}`;
        process.env.PUBLIC_API_URL = origin;
        let f;
        async function api(role, method, path, body) {
            const headers = { "Content-Type": "application/json" };
            if (role) headers.Authorization = `Bearer ${jwt.sign({ id: f.users[role]._id, jti: randomUUID() }, process.env.JWT_SECRET)}`;
            const response = await fetch(origin + "/api" + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
            const text = await response.text();
            let parsed; try { parsed = JSON.parse(text); } catch { parsed = text; }
            return { status: response.status, body: parsed };
        }
        async function fixture({ wallet = 5000 } = {}) {
            for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
            const users = {};
            for (const [key, role] of Object.entries({ advisor: "advisor", coordinator: "coordinator", student: "advising_student", other: "advising_student" })) {
                users[key] = await User.create({ fullName: `Test ${key}`, email: `${key}@${role.endsWith("student") ? "student." : ""}guc.edu.eg`, password: "unused", role, isInAdvisingSystem: role === "advisor" });
            }
            const student = await Student.create({ user: users.student._id, studentId: "99-00001", studentType: "advising", major: "CSEN", currentSemester: 7, studyGroup: 1, workflowStatus: "Not Started",
                gpa: 2, academicStanding: "Good Academic Standing", assignedAdvisor: users.advisor._id, walletBalance: wallet });
            await Student.create({ user: users.other._id, studentId: "99-00002", studentType: "advising", major: "CSEN", currentSemester: 7, studyGroup: 1, workflowStatus: "Not Started", gpa: 2, academicStanding: "Good Academic Standing" });
            if (wallet) await WalletTransaction.create({ student: student._id, type: "credit", reason: "refund", amount: wallet, balanceAfter: wallet });
            const term = await Term.create({ academicYear: "2090/2091", season: "Winter", isActive: true, termStart: "2090-01-01", termEnd: "2090-12-31", teachingStart: "2090-02-01", teachingEnd: "2090-12-01", advisingDeadline: "2090-12-01", swapDeadline: "2090-12-01" });
            const course = await Course.create({ code: "TEST701", name: "Extra", creditHours: 3, courseType: "core", majors: ["CSEN"], recommendedSemester: 7, offeringSeasons: ["Winter"] });
            const request = await ExtraHoursRequest.create({ student: student._id, advisor: users.advisor._id, term: term._id,
                courses: [{ course: course._id, courseCategory: "new", hours: 3, pricePerHour: 800, subtotal: 2400 }], requestedHours: 3, totalCost: 2400,
                eligibilityChecks: { isOnProbation: false, graduatingWithinOneYear: false, standardAllowance: 28, maximumAllowedHours: 31, currentSelectedHours: 28, eligible: true },
                requestStatus: "Approved", settlementStatus: "Awaiting Payment Choice", decidedBy: users.coordinator._id, decidedAt: new Date() });
            f = { users, student, term, course, request, id: String(request._id) };
            return f;
        }
        const choose = (option, role = "student") => api(role, "PATCH", `/payments/extra-hours/${f.id}/choice`, { settlementOption: option });
        async function sandbox(checkoutUrl, outcome) {
            const response = await fetch(checkoutUrl, { method: "POST", redirect: "manual",
                headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `outcome=${outcome}` });
            assert.equal(response.status, 303);
            const back = await fetch(response.headers.get("location"));
            return back.text();
        }

        await t.test("90/91: wallet payment is atomic, single and owner-only", async () => {
            await fixture();
            assert.equal((await choose("Pay Now", "other")).status, 403);
            assert.equal((await choose("Pay Now")).status, 200);
            const results = await Promise.all([1, 2, 3].map(() => api("student", "POST", `/payments/extra-hours/${f.id}/wallet`)));
            assert.deepEqual(results.map(r => r.status).sort(), [201, 409, 409]);
            assert.equal((await ExtraHoursRequest.findById(f.id)).settlementStatus, "Paid");
            assert.equal(await FinancialRecord.countDocuments({ extraHoursRequest: f.id }), 1);
            assert.equal(await WalletTransaction.countDocuments({ student: f.student._id, type: "debit" }), 1);
            assert.equal((await Student.findById(f.student._id)).walletBalance, 2600);
        });

        await t.test("91/93/94: sandbox gateway decline, retry and paid receipt", async () => {
            await fixture({ wallet: 0 });
            await choose("Pay Now");
            let start = await api("student", "POST", `/payments/extra-hours/${f.id}/gateway`);
            assert.equal(start.status, 201, JSON.stringify(start.body));
            assert.match(await sandbox(start.body.checkoutUrl, "decline"), /Payment failed/);
            assert.equal((await ExtraHoursRequest.findById(f.id)).settlementStatus, "Failed");
            start = await api("student", "POST", `/payments/extra-hours/${f.id}/gateway/retry`);
            assert.equal(start.status, 201);
            assert.match(await sandbox(start.body.checkoutUrl, "pay"), /Payment successful/);
            assert.equal((await ExtraHoursRequest.findById(f.id)).settlementStatus, "Paid");
            const paid = await FinancialRecord.findOne({ extraHoursRequest: f.id, status: "Paid" });
            const doc = await api("student", "GET", `/payments/records/${paid._id}/document`);
            assert.equal(doc.body.document.type, "receipt");
            assert.equal(doc.body.document.transactionReference, paid.transactionReference);
            assert.ok(await Notification.exists({ recipient: f.users.student._id, type: "payment_completed" }));
        });

        await t.test("92/94/97: deferral creates one deferred charge and a confirmation that is not a receipt", async () => {
            await fixture();
            await choose("Next Installment");
            assert.equal((await ExtraHoursRequest.findById(f.id)).settlementStatus, "Awaiting Payment Choice");
            const results = await Promise.all([1, 2].map(() => api("student", "POST", `/payments/extra-hours/${f.id}/defer`, { confirm: true })));
            assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
            const request = await ExtraHoursRequest.findById(f.id);
            assert.equal(request.settlementStatus, "Deferred to Next Installment");
            assert.equal((await Student.findById(f.student._id)).walletBalance, 5000);
            const history = await api("student", "GET", "/payments/extra-hours/history");
            assert.equal(history.body.records.length, 1);
            assert.equal(history.body.records[0].status, "Deferred");
            const doc = await api("student", "GET", `/payments/records/${history.body.records[0]._id}/document`);
            assert.equal(doc.body.document.label, "NOT A PAYMENT RECEIPT");
            assert.equal(doc.body.document.installment, "Spring 2090/2091 tuition installment");
        });

        await t.test("117: refund rolls back cleanly on failure, then commits one wallet credit and one owner notification", async () => {
            await fixture();
            await choose("Pay Now");
            await api("student", "POST", `/payments/extra-hours/${f.id}/wallet`);
            const record = await FinancialRecord.findOne({ extraHoursRequest: f.id });
            const path = `/payments/financial-records/${record._id}/reverse`;
            assert.equal((await api("other", "POST", path, { reason: "Unauthorized" })).status, 403);
            assert.equal((await api("coordinator", "POST", path, { reason: "Before cancellation" })).status, 409);
            const cancel = await api("coordinator", "POST", `/payments/financial-records/${record._id}/cancel-request`, { reason: "Course removed" });
            assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
            const save = FinancialRecord.prototype.save;
            try {
                FinancialRecord.prototype.save = async function (...args) {
                    if (this.status === "Refunded") throw new Error("Simulated persistence failure");
                    return save.apply(this, args);
                };
                assert.equal((await api("coordinator", "POST", path, { reason: "Rollback test" })).status, 500);
            } finally { FinancialRecord.prototype.save = save; }
            assert.equal((await Student.findById(f.student._id)).walletBalance, 2600);
            assert.equal((await ExtraHoursRequest.findById(f.id)).requestStatus, "Cancelled");
            assert.equal((await ExtraHoursRequest.findById(f.id)).settlementStatus, "Paid");
            assert.equal(await Notification.countDocuments({ type: "refund_issued" }), 0);
            const outcomes = await Promise.all([1, 2].map(() => api("coordinator", "POST", path, { reason: "Course removed" })));
            assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 400]);
            assert.equal((await Student.findById(f.student._id)).walletBalance, 5000);
            assert.equal((await ExtraHoursRequest.findById(f.id)).settlementStatus, "Refunded");
            assert.equal(await Notification.countDocuments({ recipient: f.users.student._id, type: "refund_issued" }), 1);
            assert.equal(await Notification.countDocuments({ recipient: f.users.other._id, type: "refund_issued" }), 0);
        });

        await t.test("117: cancelling a deferred charge notifies its owner without crediting the wallet", async () => {
            await fixture();
            await choose("Next Installment");
            await api("student", "POST", `/payments/extra-hours/${f.id}/defer`, { confirm: true });
            const record = await FinancialRecord.findOne({ extraHoursRequest: f.id });
            const cancel = await api("coordinator", "POST", `/payments/financial-records/${record._id}/cancel-request`, { reason: "Course removed" });
            assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
            const result = await api("coordinator", "POST", `/payments/financial-records/${record._id}/reverse`, { reason: "Course removed" });
            assert.equal(result.status, 200, JSON.stringify(result.body));
            assert.equal((await Student.findById(f.student._id)).walletBalance, 5000);
            assert.equal((await ExtraHoursRequest.findById(f.id)).requestStatus, "Cancelled");
            assert.ok(await Notification.exists({ recipient: f.users.student._id, type: "deferred_charge_cancelled" }));
        });

        await t.test("120: refunding an excess payment preserves the valid original settlement", async () => {
            await fixture();
            await choose("Pay Now");
            await api("student", "POST", `/payments/extra-hours/${f.id}/wallet`);
            const excess = await FinancialRecord.create({ student: f.student._id, extraHoursRequest: f.id, amount: 2400,
                status: "Paid", settlementOption: "gateway", reversalRequired: true, reversalReason: "Late duplicate gateway payment" });
            await require("../services/coordinatorNotifications").runFinancialReversalAlerts();
            assert.ok(await Notification.exists({ recipient: f.users.coordinator._id, type: "financial_reversal_requested", relatedEntityId: excess._id }));
            const result = await api("coordinator", "POST", `/payments/financial-records/${excess._id}/reverse`, { reason: "Excess charge" });
            assert.equal(result.status, 200, JSON.stringify(result.body));
            const request = await ExtraHoursRequest.findById(f.id);
            assert.equal(request.requestStatus, "Approved");
            assert.equal(request.settlementStatus, "Paid");
        });

        await t.test("120: reversal hooks ignore aborted cancellations and notify after a committed cancellation", async () => {
            await fixture();
            await choose("Next Installment");
            await api("student", "POST", `/payments/extra-hours/${f.id}/defer`, { confirm: true });
            const session = await mongoose.startSession();
            try {
                await assert.rejects(session.withTransaction(async () => {
                    await ExtraHoursRequest.findOneAndUpdate({ _id: f.id }, { $set: { requestStatus: "Cancelled" } }, { session });
                    throw new Error("Abort cancellation");
                }), /Abort cancellation/);
            } finally { await session.endSession(); }
            await new Promise(resolve => setTimeout(resolve, 50));
            assert.equal(await Notification.countDocuments({ type: "financial_reversal_requested" }), 0);
            const committed = await mongoose.startSession();
            try {
                await committed.withTransaction(async () => {
                    await ExtraHoursRequest.findOneAndUpdate({ _id: f.id }, { $set: { requestStatus: "Cancelled" } }, { session: committed });
                });
            } finally { await committed.endSession(); }
            await new Promise(resolve => setTimeout(resolve, 50));
            assert.equal(await Notification.countDocuments({ recipient: f.users.coordinator._id, type: "financial_reversal_requested" }), 1);
            await require("../services/coordinatorNotifications").runFinancialReversalAlerts();
            assert.equal(await Notification.countDocuments({ type: "financial_reversal_requested" }), 1);
        });

        await t.test("118: persisted history and delivery claims produce one warning during concurrent runs", async () => {
            await fixture();
            await Student.updateOne({ _id: f.student._id }, { $set: { gpa: 4, academicStanding: "Probation" } });
            const previous = await Term.create({ academicYear: "2089/2090", season: "Spring", isActive: false,
                termStart: "2089-01-01", termEnd: "2089-12-31", teachingStart: "2089-02-01", teachingEnd: "2089-12-01",
                advisingDeadline: "2089-12-01", swapDeadline: "2089-12-01" });
            await Standing.create({ student: f.student._id, term: previous._id, gpa: 4, academicStanding: "Probation", source: "historical_import" });
            const { checkAndSendProbationWarnings } = require("../services/probationService");
            const messages = [];
            const mailer = async message => { messages.push(message); await new Promise(resolve => setTimeout(resolve, 20)); };
            await Promise.all([1, 2].map(() => checkAndSendProbationWarnings({ mailer })));
            await checkAndSendProbationWarnings({ mailer });
            assert.equal(messages.length, 1);
            assert.equal(messages[0].to, f.users.student.email);
            assert.equal(await Warning.countDocuments({ student: f.student._id, status: "Sent" }), 1);
            assert.equal(await Standing.countDocuments({ student: f.student._id }), 2);
        });

        await t.test("120: coordinators are notified when an extra-hours request is submitted", async () => {
            await fixture();
            await new Promise(resolve => setTimeout(resolve, 50));
            const { notifyCoordinators } = require("../services/notify");
            assert.equal(typeof notifyCoordinators, "function");
            const alerts = require("../services/coordinatorNotifications");
            await alerts.extraHoursRequested({ _id: f.request._id, student: f.student, advisor: f.users.advisor, requestedHours: 3, totalCost: 2400 });
            assert.ok(await Notification.exists({ recipient: f.users.coordinator._id, type: "extra_hours_requested" }));
        });
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect();
        await repl.stop();
        for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
        delete process.env.PUBLIC_API_URL;
    }
});
