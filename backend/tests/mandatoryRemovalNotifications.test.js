const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const policy = require("../services/mandatoryRemovalPolicy");

// Persistence and transaction doubles only; never connects to MongoDB.
const course = "a".repeat(24), partner = "b".repeat(24);
const term = { _id: "c".repeat(24), academicYear: "2026/2027", season: "Winter" };
const query = value => ({ populate() { return this; }, session() { return this; },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });
function harness(reason, options = {}) {
    const student = { _id: "student", studentId: "61-12345", studentType: "advising", assignedAdvisor: "advisor",
        completedCreditHours: reason === "deferral_hours" ? 158 : 40 };
    const rows = Array.from({ length: options.failures || 1 }, (_, i) => ({ student: student._id,
        course: i ? `other${i}` : course, term, attemptNumber: 1, status: "failed",
        assessmentPeriod: reason === "second_makeup" ? "First Makeup" : "Regular" }));
    const state = { saved: [], alerts: [], errors: [], events: [], creates: 0 };
    let staged = [];
    const session = {
        async withTransaction(work) {
            await work();
            if (options.retry) { staged = []; await work(); }
            if (options.abort) throw new Error("commit failed");
            state.saved.push(...staged); state.events.push("committed");
        }, async endSession() {}
    };
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../controllers/mandatoryRemovalController.js"), "utf8"), {
        module, exports: module.exports, Date, RegExp, console: { error: (...args) => state.errors.push(args) },
        require(name) {
            if (name === "mongoose") return { isValidObjectId: value => /^[a-f0-9]{24}$/.test(value), startSession: async () => session };
            if (name.endsWith("/models/Student")) return { findOneAndUpdate: async () => student };
            if (name.endsWith("/models/Course")) return { exists: async () => true };
            if (name.endsWith("/models/AcademicTerm")) return { findById: () => query(term) };
            if (name.endsWith("/models/AcademicRecord")) return { find: () => query(rows) };
            if (name.endsWith("/models/MandatoryRemovalRequest")) return {
                exists: async () => Boolean(options.duplicate), find: () => query([]),
                async create(values, settings) {
                    state.creates++;
                    if (options.saveFailure) throw new Error("save failed");
                    const doc = { ...(Array.isArray(values) ? values[0] : values), _id: "saved-request" };
                    if (settings?.session) staged.push(doc); else state.saved.push(doc);
                    return Array.isArray(values) ? [doc] : doc;
                }
            };
            if (name.endsWith("/services/mandatoryRemovalPolicy")) return policy;
            if (name.endsWith("/services/advisingAccess")) return require("../services/advisingAccess");
            if (name.endsWith("/services/advisingDraft")) return { idOf: value => String(value?._id || value), loadDraftContext: async () => ({}) };
            if (name.endsWith("/services/restrictedCoursePairs")) return { restrictedPairCourses: () => [{ _id: partner }] };
            if (name.endsWith("/services/coordinatorNotifications")) return { mandatoryRemovalRequested(payload) {
                assert.equal(state.saved.length, 1, "notify only after a successful save/commit");
                state.alerts.push(payload); state.events.push("notified");
                if (options.notificationFailure === "sync") throw new Error("notification failed");
                return options.notificationFailure === "async" ? Promise.reject(new Error("notification failed")) : Promise.resolve(1);
            } };
            return {};
        }
    });
    state.submit = async () => {
        const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
        await module.exports.createMandatoryRemovalRequest({ student,
            user: { _id: "advisor", role: "advisor", isInAdvisingSystem: true },
            body: { course, term: term._id, removalCase: reason, reason: "Test removal", pairedCourse: partner } }, res);
        return res;
    };
    return state;
}

for (const reason of ["first_makeup", "second_makeup", "deferral_hours", "restricted_pair"]) {
    test(`${reason}: saves one request and sends one coordinator alert`, async () => {
        const h = harness(reason), res = await h.submit();
        assert.equal(res.statusCode, 201); assert.equal(h.creates, 1);
        assert.equal(h.saved.length, 1); assert.equal(h.alerts.length, 1);
        assert.equal(h.alerts[0]._id, res.body.request._id);
        if (reason === "restricted_pair") assert.equal(res.body.request.pairedCourse, partner);
        if (reason === "second_makeup") assert.ok(h.events.indexOf("committed") < h.events.indexOf("notified"));
    });
}
for (const reason of ["first_makeup", "second_makeup"]) for (const failure of ["sync", "async"]) {
    test(`${reason}: ${failure} notification failure preserves HTTP 201 and does not save twice`, async () => {
        const h = harness(reason, { notificationFailure: failure }), res = await h.submit();
        assert.equal(res.statusCode, 201); assert.equal(res.body.message, "Removal request submitted");
        assert.equal(h.saved.length, 1); assert.equal(h.creates, 1); assert.equal(h.alerts.length, 1); assert.equal(h.errors.length, 1);
    });
}
test("transaction retries send one alert only after final commit", async () => {
    const h = harness("second_makeup", { retry: true });
    assert.equal((await h.submit()).statusCode, 201);
    assert.equal(h.creates, 2); // The first write attempt was rolled back by the retry.
    assert.equal(h.saved.length, 1); assert.equal(h.alerts.length, 1);
});
for (const options of [{ abort: true }, { saveFailure: true }, { duplicate: true }, { failures: 4 }]) {
    test(`failed submission sends no alert: ${JSON.stringify(options)}`, async () => {
        const h = harness("second_makeup", options), res = await h.submit();
        assert.notEqual(res.statusCode, 201); assert.equal(h.saved.length, 0); assert.equal(h.alerts.length, 0);
        if (options.failures) { assert.equal(res.statusCode, 409); assert.match(res.body.message, /more than two courses/); }
    });
}
