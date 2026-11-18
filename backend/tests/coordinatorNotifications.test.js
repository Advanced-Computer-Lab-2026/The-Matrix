// Requirement 120: coordinators are notified when work requires their action.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createFakeDb } = require("./helpers/fakeDb");

const db = createFakeDb();
const M = db.install();
const alerts = require("../services/coordinatorNotifications");

const coordinators = [
    M.User.seed({ fullName: "Coordinator One", role: "coordinator", enrollmentStatus: "active" }),
    M.User.seed({ fullName: "Coordinator Two", role: "coordinator", enrollmentStatus: "active" })
];
M.User.seed({ fullName: "Inactive Coordinator", role: "coordinator", enrollmentStatus: "inactive" });
const advisor = M.User.seed({ fullName: "Dr. Mona Advisor", role: "advisor", enrollmentStatus: "active" });
const studentUser = M.User.seed({ fullName: "Student", role: "advising_student", enrollmentStatus: "active" });
const student = M.Student.seed({ user: studentUser._id, studentId: "61-12345" });
const course = M.Course.seed({ code: "MATH 401", name: "Probability" });

const sent = type => M.Notification.rows.filter(n => n.type === type);
function recipients(type) { return sent(type).map(n => String(n.recipient)).sort(); }
const activeCoordinators = coordinators.map(c => String(c._id)).sort();

test('120: reconciliation alerts on cancelled paid/deferred charges and missing requests, without repeat alerts', async () => {
    const cancelled=M.ExtraHoursRequest.seed({requestStatus:'Cancelled',settlementStatus:'Cancelled'});
    const active=M.ExtraHoursRequest.seed({requestStatus:'Approved',settlementStatus:'Paid'});
    const records=[
        M.FinancialRecord.seed({student:student._id,extraHoursRequest:cancelled._id,status:'Paid',settlementOption:'wallet',amount:1200}),
        M.FinancialRecord.seed({student:student._id,extraHoursRequest:cancelled._id,status:'Deferred',settlementOption:'deferred',amount:800}),
        M.FinancialRecord.seed({student:student._id,extraHoursRequest:db.newId(),status:'Paid',settlementOption:'gateway',amount:100}),
    ];
    const valid=M.FinancialRecord.seed({student:student._id,extraHoursRequest:active._id,status:'Paid',settlementOption:'wallet',amount:500});
    await alerts.runFinancialReversalAlerts(); await alerts.runFinancialReversalAlerts();
    for(const record of records) assert.equal(sent('financial_reversal_requested').filter(n=>String(n.relatedEntityId)===String(record._id)).length,2);
    assert.equal(sent('financial_reversal_requested').filter(n=>String(n.relatedEntityId)===String(valid._id)).length,0);
    for(const record of records) record.status='Refunded';
    const recordIds = new Set(records.map(record => String(record._id)));
    for (let index = M.Notification.rows.length - 1; index >= 0; index--) {
        if (recordIds.has(String(M.Notification.rows[index].relatedEntityId))) M.Notification.rows.splice(index, 1);
    }
});

test("120: every active coordinator (and nobody else) is notified of a mandatory-course removal request", async () => {
    const created = await alerts.mandatoryRemovalRequested({ _id: db.newId(), student: student._id, advisor: advisor._id, course: course._id });
    assert.equal(created, 2);
    assert.deepEqual(recipients("mandatory_removal_requested"), activeCoordinators);
    const [n] = sent("mandatory_removal_requested");
    assert.match(n.message, /Dr\. Mona Advisor/); assert.match(n.message, /MATH 401/); assert.match(n.message, /61-12345/);
    assert.equal(n.relatedEntityType, "MandatoryRemovalRequest");
});

test("120: extra-hours, exit-exam and graduation-plan submissions notify coordinators once each", async () => {
    const extra = { _id: db.newId(), student, advisor, requestedHours: 3, totalCost: 2400 };
    await alerts.extraHoursRequested(extra);
    await alerts.extraHoursRequested(extra);
    assert.deepEqual(recipients("extra_hours_requested"), activeCoordinators, "duplicates are suppressed");
    assert.match(sent("extra_hours_requested")[0].message, /3 extra credit hours \(EGP 2,400\)/);

    await alerts.exitExamRequested({ _id: db.newId(), student: student._id, advisor: advisor._id, course: course._id });
    assert.deepEqual(recipients("exit_exam_requested"), activeCoordinators);

    const plan = { _id: db.newId(), student: student._id, advisor: advisor._id, submittedAt: new Date("2026-11-01T10:00:00Z") };
    await alerts.graduationPlanSubmitted(plan);
    await alerts.graduationPlanSubmitted(plan);
    assert.equal(sent("graduation_plan_submitted").length, 2);
    // A rejected plan that is corrected and resubmitted is a new event.
    await alerts.graduationPlanSubmitted({ ...plan, submittedAt: new Date("2026-11-05T10:00:00Z") });
    assert.equal(sent("graduation_plan_submitted").length, 4);
});

test("120: a required financial reversal notifies coordinators with the right action", async () => {
    await alerts.financialReversalRequested({ _id: db.newId(), student: student._id, amount: 2400, settlementOption: "wallet", status: "Paid" });
    await alerts.financialReversalRequested({ _id: db.newId(), student: student._id, amount: 800, settlementOption: "deferred", status: "Deferred" });
    const messages = sent("financial_reversal_requested").map(n => n.message);
    assert.equal(messages.length, 4);
    assert.ok(messages.some(m => /refunded to the wallet/.test(m) && /2,400/.test(m)));
    assert.ok(messages.some(m => /deferred charge must be cancelled/.test(m)));
});

test("120: model hooks notify when a graduation plan becomes Submitted or an exit exam is requested", async () => {
    function fakeSchema() {
        const hooks = { pre: {}, post: {} };
        return { hooks, pre(name, fn) { hooks.pre[name] = fn; }, post(name, fn) { hooks.post[name] = fn; } };
    }
    const flush = () => new Promise(resolve => setTimeout(resolve, 20));

    const planSchema = fakeSchema();
    alerts.attachGraduationPlanHooks(planSchema);
    const before = sent("graduation_plan_submitted").length;
    const draft = { _id: db.newId(), student: student._id, advisor: advisor._id, status: "Draft", $locals: {}, isModified: () => true, $session: () => null };
    planSchema.hooks.pre.save.call(draft); planSchema.hooks.post.save.call(draft, draft); await flush();
    assert.equal(sent("graduation_plan_submitted").length, before, "saving a draft notifies nobody");
    const submitted = { ...draft, status: "Submitted", submittedAt: new Date(), $locals: {} };
    planSchema.hooks.pre.save.call(submitted); planSchema.hooks.post.save.call(submitted, submitted); await flush();
    assert.equal(sent("graduation_plan_submitted").length, before + 2);

    const examSchema = fakeSchema();
    alerts.attachExitExamHooks(examSchema);
    const exams = sent("exit_exam_requested").length;
    const exam = { _id: db.newId(), student: student._id, advisor: advisor._id, course: course._id, status: "Pending", isNew: true, $locals: {}, $session: () => null };
    examSchema.hooks.pre.save.call(exam); examSchema.hooks.post.save.call(exam, exam); await flush();
    assert.equal(sent("exit_exam_requested").length, exams + 2);
    const decided = { ...exam, isNew: false, status: "Approved", $locals: {} };
    examSchema.hooks.pre.save.call(decided); examSchema.hooks.post.save.call(decided, decided); await flush();
    assert.equal(sent("exit_exam_requested").length, exams + 2, "decisions are not new requests");
});

test("120: inside a transaction the notification waits for the commit and is dropped on abort", async () => {
    const EventEmitter = require("node:events");
    let ran = 0;
    const committed = Object.assign(new EventEmitter(), { inTransaction: () => true, transaction: { isCommitted: false } });
    alerts.afterCommit(committed, () => { ran += 1; });
    assert.equal(ran, 0);
    committed.transaction.isCommitted = true; committed.emit("ended");
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(ran, 1);
    const aborted = Object.assign(new EventEmitter(), { inTransaction: () => true, transaction: { isCommitted: false } });
    alerts.afterCommit(aborted, () => { ran += 1; });
    aborted.emit("ended");
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(ran, 1);
});

test("120: the real models carry the coordinator hooks", () => {
    // Load the real Mongoose schemas (outside the fake layer).
    const path = require("node:path");
    for (const name of ["GraduationPlan", "ExitExamRequest"]) delete require.cache[path.resolve(__dirname, `../models/${name}.js`)];
    const mongoose = require("mongoose");
    const plan = require("../models/GraduationPlan");
    const exam = require("../models/ExitExamRequest");
    assert.ok(plan.schema instanceof mongoose.Schema);
    const names = schema => [...schema.s.hooks._pres.keys(), ...schema.s.hooks._posts.keys()];
    assert.ok(names(plan.schema).includes("save") && names(plan.schema).includes("findOneAndUpdate"));
    assert.ok(names(exam.schema).includes("save"));
});
