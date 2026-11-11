const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const mongoose = require("mongoose");
const { prepareExtraHours } = require("../services/extraHoursPolicy");
const { academicPolicy, assertSettledCreditHours } = require("../services/advisingDraft");
const { assertCanAdvise } = require("../services/advisingAccess");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const ids = Object.fromEntries(["student", "owner", "advisor", "foreign", "coordinator", "term", "course", "repeat", "base", "request"].map((key, i) => [key, (i + 1).toString(16).padStart(24, "0")]));
const advisor = { _id: ids.advisor, role: "advisor", isInAdvisingSystem: true };
const coordinator = { _id: ids.coordinator, role: "coordinator" };
function fixture() {
    return { student: { _id: ids.student, user: ids.owner, studentId: "99-00001", studentType: "advising", assignedAdvisor: ids.advisor,
        currentSemester: 5, major: "CSEN", gpa: 2, academicStanding: "Good Academic Standing" },
        catalogue: [{ _id: ids.course, code: "NEW", creditHours: 3, majors: ["CSEN"] },
            { _id: ids.repeat, code: "REPEAT", creditHours: 2, majors: ["CSEN"] },
            { _id: ids.base, creditHours: 30, majors: ["CSEN"] }],
        records: [{ course: ids.repeat, status: "failed" }], schedule: { courses: [{ course: ids.base }] }, reservations: [],
        inputCourses: [{ course: ids.course, hours: 3 }] };
}
test("83: non-graduating students may add exactly three hours above their standard allowance", () => {
    const f = fixture();
    const result = prepareExtraHours(f);
    assert.equal(result.eligibilityChecks.maximumAllowedHours, 33);
    assert.equal(result.eligibilityChecks.currentSelectedHours, 30);
    assert.equal(result.requestedHours, 3);
    f.catalogue[0].creditHours = 4; f.inputCourses[0].hours = 4;
    assert.throws(() => prepareExtraHours(f), /three above/);
});
test("83: graduating students may reach 34, never 35, total hours", () => {
    const f = { ...fixture(), graduatingWithinOneYear: true };
    f.catalogue[0].creditHours = 4; f.inputCourses[0].hours = 4;
    assert.equal(prepareExtraHours(f).eligibilityChecks.maximumAllowedHours, 34);
    f.catalogue[0].creditHours = 5; f.inputCourses[0].hours = 5;
    assert.throws(() => prepareExtraHours(f), /34 total/);
});
test("83: semester 7 and 8 limits use the existing standard allowance", () => {
    for (const [semester, standard] of [[7, 28], [8, 24]]) {
        const f = fixture(); f.student.currentSemester = semester; f.catalogue[2].creditHours = standard;
        assert.equal(prepareExtraHours(f).eligibilityChecks.maximumAllowedHours, standard + 3);
    }
});
test("83: probation cannot be bypassed by graduation or forged eligibility data", () => {
    for (const change of [{ academicStanding: "Probation", gpa: 3.7 }, { gpa: 3.7 }]) {
        const f = fixture(); Object.assign(f.student, change);
        assert.throws(() => prepareExtraHours({ ...f, graduatingWithinOneYear: true, eligibilityChecks: { eligible: true } }), /Probation/);
    }
});
test("83 and 88: EGP 800 new and EGP 1000 repeated rates and totals are computed on the server", () => {
    const f = fixture(); f.schedule = null; f.student.currentSemester = 8; f.graduatingWithinOneYear = true;
    f.inputCourses = [{ course: ids.course, pricePerHour: 0, subtotal: 0 }, { course: ids.repeat, pricePerHour: 1 }];
    const result = prepareExtraHours(f);
    assert.equal(result.courses[0].pricePerHour, 800); assert.equal(result.courses[0].subtotal, 2400);
    assert.equal(result.courses[1].courseCategory, "repeated"); assert.equal(result.courses[1].pricePerHour, 1000);
    assert.equal(result.courses[1].subtotal, 2000); assert.equal(result.totalCost, 4400); assert.equal(result.requestedHours, 5);
});
test("83: categories and requested hours must agree with the catalogue and academic record", () => {
    for (const courses of [[{ course: ids.repeat, courseCategory: "new" }], [{ course: ids.course, hours: 4 }], [{ course: ids.course, hours: 1.5 }],
        [{ course: ids.course }, { course: ids.course }], [{ course: ids.foreign }], []]) {
        assert.throws(() => prepareExtraHours({ ...fixture(), inputCourses: courses }));
    }
    const f = fixture(); f.records.push({ course: ids.course, status: "completed" });
    assert.throws(() => prepareExtraHours(f), /Completed/);
});
test("83: pending and approved requests reserve hours and block duplicate-course requests", () => {
    const f = fixture(); f.reservations = [{ courses: [{ course: ids.repeat, hours: 2 }] }];
    assert.throws(() => prepareExtraHours(f), /33 total/);
    f.reservations = [{ courses: [{ course: ids.course }] }];
    assert.throws(() => prepareExtraHours(f), /already includes/);
});
test("83: the advisor may request only the extra portion of a course, priced by the requested hours", () => {
    const f = fixture(); f.catalogue[2].creditHours = 27; f.catalogue[0].creditHours = 6;
    const result = prepareExtraHours(f);
    assert.equal(result.requestedHours, 3); assert.equal(result.totalCost, 2400);
    f.inputCourses[0].hours = 4;
    assert.throws(() => prepareExtraHours(f), /at most 3 hours above/);
});
test("83: a requested course already selected in the draft counts only once", () => {
    const f = fixture(); f.schedule.courses.push({ course: ids.course });
    assert.equal(prepareExtraHours(f).eligibilityChecks.currentSelectedHours, 33);
});
test("87: approval alone, failed, cancelled and refunded settlements never increase the usable allowance", () => {
    const f = fixture();
    const approved = { requestStatus: "Approved", eligibilityChecks: { maximumAllowedHours: 33 }, courses: [{ course: ids.course, hours: 3 }] };
    for (const settlementStatus of [undefined, "Pending", "Awaiting Payment Choice", "Failed", "Cancelled", "Refunded"]) {
        const policy = academicPolicy(f.student, [], [], [{ ...approved, settlementStatus }]);
        assert.equal(policy.extraByCourse.size, 0); assert.equal(policy.maximumApprovedTotal, 30);
    }
    for (const settlementStatus of ["Paid", "Deferred to Next Installment"]) {
        assert.equal(academicPolicy(f.student, [], [], [{ ...approved, settlementStatus }]).extraByCourse.get(ids.course), 3);
    }
});
test("87: final schedule validation rejects approved unpaid hours and accepts a settled partial-course allowance", async () => {
    const f = fixture(); f.catalogue[2].creditHours = 27; f.catalogue[0].creditHours = 6;
    const approval = { ...prepareExtraHours(f), requestStatus: "Approved", settlementStatus: "Awaiting Payment Choice" };
    const schedule = { courses: [{ course: f.catalogue[2] }, { course: f.catalogue[0] }] };
    const original = ExtraHoursRequest.find;
    ExtraHoursRequest.find = () => ({ session: async () => [approval] });
    try {
        await assert.rejects(() => assertSettledCreditHours(schedule, f.student, { _id: ids.term }, null), /settled extra hours/);
        approval.settlementStatus = "Paid";
        assert.equal((await assertSettledCreditHours(schedule, f.student, { _id: ids.term }, null)).allowedCreditHours, 33);
        approval.settlementStatus = "Refunded";
        await assert.rejects(() => assertSettledCreditHours(schedule, f.student, { _id: ids.term }, null), /settled extra hours/);
    } finally { ExtraHoursRequest.find = original; }
});

test("87: sending for review, student confirmation and processing all reject unpaid extra hours before saving", async () => {
    for (const action of ["Ready for Student Review", "confirm", "Processed"]) {
        let checked = 0, saved = 0, locked = 0;
        const f = fixture(); const schedule = { status: action === "confirm" ? "Ready for Student Review" : action === "Processed" ? "Ready to Process" : "Draft",
            courses: [], save: async () => { saved++; } };
        const query = value => ({ session() { return this; }, populate() { return this; }, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });
        const module = { exports: {} };
        vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../controllers/advisingScheduleWorkflowController.js"), "utf8"), {
            module, exports: module.exports, Date,
            require(name) {
                if (name === "mongoose") return { startSession: async () => ({ withTransaction: async work => work(), endSession: async () => {} }) };
                if (name.endsWith("/Student")) return { findOne: () => query(f.student), updateOne: async () => { locked++; } };
                if (name.endsWith("/AcademicTerm")) return { findOne: () => query({ _id: ids.term }) };
                if (name.endsWith("/Schedule")) return { findOne: () => query(schedule) };
                if (name.endsWith("/ScheduleActivity")) return {};
                if (name.endsWith("scheduleValidation")) return { validateScheduleItems: () => ({ selectedCreditHours: 33 }) };
                if (name.endsWith("advisingValidation")) return {
                    validateAdvisingSchedule: async () => ({ valid: true, selectedCreditHours: 33 }),
                    validateProcessing: async () => ({ valid: true, selectedCreditHours: 33 })
                };
                if (name.endsWith("termDeadlines")) return { assertBeforeDeadline() {} };
                if (name.endsWith("advisingDraft")) return { assertSettledCreditHours: async () => { checked++; throw Object.assign(new Error("Unpaid extra hours"), { status: 409 }); } };
                if (name.endsWith("advisingValidation")) {
                    const valid = async () => ({ valid: true, issues: [], selectedCreditHours: 33, allowedCreditHours: 34, approvedExtraCreditHours: 0 });
                    return { validateAdvisingSchedule: valid, validateProcessing: valid };
                }
                if (name.endsWith("termDeadlines")) return { assertBeforeDeadline: () => {} };
                if (name.endsWith("/notify")) return { TYPES: {}, notifyStudents: async () => 0 };
                throw new Error(`Unexpected dependency ${name}`);
            }
        });
        const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
        const req = { user: action === "confirm" ? { _id: ids.owner, role: "advising_student" } : coordinator, params: { studentId: f.student.studentId }, body: { status: action } };
        await module.exports[action === "confirm" ? "confirmAdvisingSchedule" : "updateAdvisingScheduleStatus"](req, res);
        assert.equal(res.statusCode, 409); assert.equal(checked, 1); assert.equal(saved, 0); assert.equal(locked, 1);
    }
});

// Controller harness models database operations without opening any connection.
// Predicate matching is exercised, but real MongoDB transaction isolation is not.
function harness(overrides = {}) {
    const f = fixture();
    const state = { request: { _id: ids.request, student: ids.student, advisor: ids.advisor, term: ids.term,
        ...prepareExtraHours(f), requestStatus: "Pending", settlementStatus: "Pending", settlementOption: "None", statusHistory: [] },
        student: f.student, reservations: [], listFilter: null, calls: [], ...overrides };
    const query = get => {
        const q = { then(resolve, reject) { return Promise.resolve().then(get).then(resolve, reject); } };
        for (const method of ["session", "populate", "select", "sort", "skip", "limit", "lean"]) q[method] = () => q;
        return q;
    };
    const models = {
        Student: { find: filter => { state.studentFilter = filter; return query(() => [{ _id: ids.student }]); },
            findOne: () => query(() => state.student),
            findOneAndUpdate: () => query(() => { state.calls.push("lock"); return state.student; }) },
        User: { find: () => query(() => [advisor]) },
        Course: { find: () => query(() => state.catalogue || f.catalogue) },
        AcademicRecord: { find: () => query(() => state.records || f.records) },
        AcademicTerm: { findOne: () => query(() => ({ _id: ids.term })), findById: () => query(() => ({ _id: ids.term })) },
        Schedule: { findOne: () => query(() => state.schedule || f.schedule) },
        ExtraHoursRequest: {
            findById: () => query(() => state.request),
            find(filter) { state.listFilter = filter; return query(() => filter.requestStatus?.$in ? state.reservations : [state.request]); },
            countDocuments: async () => 1,
            async create(items) { state.created = items[0]; state.calls.push("create"); return items; },
            findOneAndUpdate(filter, update) { return query(() => {
                state.updateFilter = filter;
                if (state.conflict || state.request.requestStatus !== filter.requestStatus || state.request.settlementStatus !== filter.settlementStatus) return null;
                Object.assign(state.request, update.$set);
                if (update.$push?.statusHistory) state.request.statusHistory.push(...(update.$push.statusHistory.$each || [update.$push.statusHistory]));
                return state.request;
            }); }
        }
    };
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../controllers/extraHoursController.js"), "utf8"), {
        module, exports: module.exports, Date, RegExp,
        require(name) {
            if (name === "mongoose") return { isValidObjectId: mongoose.isValidObjectId,
                startSession: async () => ({ withTransaction: async work => work(), endSession: async () => { state.ended = true; } }) };
            if (name.includes("/models/")) return models[name.split("/").pop()];
            if (name.endsWith("advisingAccess")) return { assertCanAdvise };
            if (name.endsWith("extraHoursPolicy")) return { prepareExtraHours };
            if (name.endsWith("advisingDraft")) return require("../services/advisingDraft");
            if (name.endsWith("/notify")) return { TYPES: {}, notifyStudents: async () => { state.notified = (state.notified || 0) + 1; return 1; } };
            if (name.endsWith("/coordinatorNotifications")) return { extraHoursRequested: async request => { state.coordinatorAlerts = [...(state.coordinatorAlerts || []), request]; return 1; } };
            throw new Error(`Unexpected import ${name}`);
        }
    });
    async function call(method, args = {}) {
        const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
        await module.exports[method]({ user: advisor, params: { requestId: ids.request }, query: {}, body: {}, student: state.student, ...args }, res);
        return res;
    }
    return { state, call };
}
test("83: only the active assigned advisor may submit; students and other staff are denied", async () => {
    for (const user of [{ role: "advising_student" }, coordinator, { role: "administrator" }, { ...advisor, _id: ids.foreign }, { ...advisor, isInAdvisingSystem: false }]) {
        const h = harness(); const res = await h.call("createExtraHoursRequest", { user, body: { courses: fixture().inputCourses } });
        assert.equal(res.statusCode, 403); assert.equal(h.state.created, undefined);
    }
    const h = harness();
    const res = await h.call("createExtraHoursRequest", { body: { courses: [{ course: ids.course, hours: 3, pricePerHour: 0 }], eligibilityChecks: { maximumAllowedHours: 99 } } });
    assert.equal(res.statusCode, 201); assert.equal(res.body.request.totalCost, 2400);
    assert.equal(res.body.request.advisor, ids.advisor); assert.equal(res.body.request.statusHistory[0].status, "Pending");
    assert.equal(h.state.ended, true); assert.equal(h.state.calls.join(","), "lock,create");
});
test("84–86: coordinator search composes requester, decision, settlement option and settlement status filters", async () => {
    const h = harness();
    const res = await h.call("listExtraHoursRequests", { user: coordinator, query: { studentId: "99-.*", requester: ids.advisor, status: "Approved", settlementOption: "Next Installment", settlementStatus: "Deferred to Next Installment" } });
    assert.equal(res.statusCode, 200);
    assert.equal(h.state.studentFilter.studentId.source, "99-\\.\\*");
    assert.equal(h.state.listFilter.advisor, ids.advisor); assert.equal(h.state.listFilter.requestStatus, "Approved");
    assert.equal(h.state.listFilter.settlementOption, "Next Installment"); assert.equal(h.state.listFilter.settlementStatus, "Deferred to Next Installment");
    assert.equal(res.body.requesters[0]._id, ids.advisor);
});
test("84–86: malformed and operator-based filters are rejected", async () => {
    for (const query of [{ requester: "bad" }, { status: "bad" }, { settlementOption: "bad" }, { settlementStatus: "bad" }, { studentId: {} }, { page: "0" }, { page: "1.5" }]) {
        assert.equal((await harness().call("listExtraHoursRequests", { user: coordinator, query })).statusCode, 400);
    }
});
test("88 and 95: students and advisors cannot read someone else's request or widen list ownership", async () => {
    const h = harness(); h.state.request.student = { _id: ids.student, user: { _id: ids.owner } };
    for (const user of [{ _id: ids.foreign, role: "advising_student" }, { ...advisor, _id: ids.foreign }]) {
        assert.equal((await h.call("getExtraHoursRequest", { user })).statusCode, 403);
    }
    assert.equal((await h.call("getExtraHoursRequest", { user: { _id: ids.owner, role: "advising_student" } })).statusCode, 200);
    assert.equal((await h.call("getExtraHoursRequest", { user: coordinator })).statusCode, 200);
    await h.call("listExtraHoursRequests", { query: { requester: ids.foreign } });
    assert.equal(h.state.listFilter.$and[0].advisor, ids.advisor);
    await h.call("listExtraHoursRequests", { user: { _id: ids.owner, role: "advising_student" }, query: { studentId: "88-00000" } });
    assert.equal(h.state.listFilter.$and[0].student, ids.student);
});
test("87: coordinator approval records the response and awaiting-payment history without touching the schedule", async () => {
    const h = harness(); const res = await h.call("decideExtraHoursRequest", { user: coordinator, body: { status: "Approved", responseNote: "Eligibility and cost confirmed" } });
    assert.equal(res.statusCode, 200); assert.equal(res.body.request.decidedBy, ids.coordinator);
    assert.equal(res.body.request.settlementStatus, "Awaiting Payment Choice");
    assert.equal(res.body.request.totalCost, 2400); assert.equal(res.body.request.statusHistory.map(x => x.status).join(","), "Approved,Awaiting Payment Choice");
    assert.equal(h.state.calls.join(","), "lock"); assert.equal(h.state.ended, true);
});
test("87: approval rechecks probation, selected hours, course changes and historical itemized prices", async () => {
    for (const alter of [h => { h.state.student.academicStanding = "Probation"; h.state.student.gpa = 3.7; },
        h => { h.state.catalogue = fixture().catalogue; h.state.catalogue[2].creditHours = 32; },
        h => { h.state.request.courses[0].pricePerHour = 1; },
        h => { h.state.records = [{ course: ids.course, status: "failed" }]; }]) {
        const h = harness(); alter(h);
        const res = await h.call("decideExtraHoursRequest", { user: coordinator, body: { status: "Approved", responseNote: "Review" } });
        assert.equal(res.statusCode, 409); assert.equal(h.state.request.requestStatus, "Pending");
    }
});
test("87: advisors cannot decide, and coordinator responses must be nonblank", async () => {
    assert.equal((await harness().call("decideExtraHoursRequest", { body: { status: "Approved", responseNote: "Yes" } })).statusCode, 403);
    for (const responseNote of [undefined, "", "   ", "x".repeat(5001)]) {
        assert.equal((await harness().call("decideExtraHoursRequest", { user: coordinator, body: { status: "Rejected", responseNote } })).statusCode, 400);
    }
});
test("87: rejection is allowed when the student is ineligible and records a terminal decision", async () => {
    const h = harness(); h.state.student.academicStanding = "Probation";
    const res = await h.call("decideExtraHoursRequest", { user: coordinator, body: { status: "Rejected", responseNote: "Probation" } });
    assert.equal(res.statusCode, 200); assert.equal(res.body.request.settlementStatus, "Cancelled");
    assert.equal(res.body.request.statusHistory[0].status, "Rejected");
});
test("96: requesting advisor can withdraw pending requests and history is retained", async () => {
    const h = harness(); const res = await h.call("withdrawExtraHoursRequest");
    assert.equal(res.statusCode, 200); assert.equal(res.body.request.requestStatus, "Withdrawn");
    assert.equal(res.body.request.settlementStatus, "Cancelled"); assert.ok(res.body.request.withdrawnAt);
    assert.equal(res.body.request.statusHistory[0].status, "Withdrawn");
    assert.equal((await h.call("withdrawExtraHoursRequest")).statusCode, 409);
});
test("96: approved, rejected, withdrawn, paid and deferred requests cannot be withdrawn", async () => {
    for (const [requestStatus, settlementStatus] of [["Approved", "Awaiting Payment Choice"], ["Rejected", "Cancelled"], ["Withdrawn", "Cancelled"], ["Approved", "Paid"], ["Approved", "Deferred to Next Installment"], ["Pending", "Paid"]]) {
        const h = harness(); Object.assign(h.state.request, { requestStatus, settlementStatus });
        assert.equal((await h.call("withdrawExtraHoursRequest")).statusCode, 409);
        assert.equal(h.state.request.requestStatus, requestStatus);
    }
    for (const user of [coordinator, { ...advisor, _id: ids.foreign }, { _id: ids.owner, role: "advising_student" }]) {
        assert.equal((await harness().call("withdrawExtraHoursRequest", { user })).statusCode, 403);
    }
});
test("87 and 96: conditional writes reject a conflicting decision or withdrawal", async () => {
    for (const method of ["withdrawExtraHoursRequest", "decideExtraHoursRequest"]) {
        const h = harness({ conflict: true });
        const res = await h.call(method, method.startsWith("decide") ? { user: coordinator, body: { status: "Approved", responseNote: "Confirmed" } } : {});
        assert.equal(res.statusCode, 409); assert.equal(h.state.request.requestStatus, "Pending"); assert.equal(h.state.ended, true);
    }
});
// The settlement choice (Requirement 90) moved to controllers/extraHoursPaymentController.js;
// its owner-only and status-history behaviour is covered in tests/extraHoursPayments.test.js.
test("120: a submitted extra-hours request notifies coordinators after it is saved", async () => {
    const h = harness();
    const res = await h.call("createExtraHoursRequest", { body: { courses: fixture().inputCourses } });
    assert.equal(res.statusCode, 201);
    assert.equal(h.state.coordinatorAlerts.length, 1);
    assert.equal(h.state.coordinatorAlerts[0].requestedHours, 3);
    assert.equal(h.state.coordinatorAlerts[0].totalCost, 2400);
    const denied = harness();
    await denied.call("createExtraHoursRequest", { user: coordinator, body: { courses: fixture().inputCourses } });
    assert.equal(denied.state.coordinatorAlerts, undefined);
});
test("new request and populated history fields validate against the actual Mongoose schema", async () => {
    const f = fixture();
    const request = new ExtraHoursRequest({ student: ids.student, advisor: ids.advisor, term: ids.term, ...prepareExtraHours(f),
        statusHistory: [{ status: "Pending", changedBy: ids.advisor }] });
    await request.validate();
    assert.equal(request.courses[0].pricePerHour, 800); assert.equal(request.eligibilityChecks.maximumAllowedHours, 33);
});
