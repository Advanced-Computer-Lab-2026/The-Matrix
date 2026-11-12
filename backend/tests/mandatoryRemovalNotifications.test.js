const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const policy = require("../services/mandatoryRemovalPolicy");

// All persistence and notifications are in-memory doubles. No MongoDB connection.
const course = "a".repeat(24), partner = "b".repeat(24);
const term = { _id: "c".repeat(24), academicYear: "2026/2027", season: "Winter" };
function query(value) {
    return { populate() { return this; }, session() { return this; },
        then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } };
}
function harness(removalCase, options = {}) {
    const events = [], committed = [], notifications = [], errors = [];
    const student = { _id: "student", studentId: "64-12345", studentType: "advising",
        assignedAdvisor: "advisor", completedCreditHours: removalCase === "deferral_hours" ? 158 : 40 };
    const record = { student: student._id, course, term, attemptNumber: 1,
        assessmentPeriod: removalCase === "second_makeup" ? "First Makeup" : "Regular", status: "failed" };
    const records = options.records || [record];
    let staged = [], reads = 0, creates = 0;
    const session = {
        async withTransaction(work) {
            events.push("transaction-start");
            await work();
            if (options.retry) { staged = []; events.push("retry"); await work(); }
            if (options.abort) { staged = []; throw new Error("commit failed"); }
            committed.push(...staged); events.push("committed");
        },
        async endSession() { events.push("session-ended"); }
    };
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../controllers/mandatoryRemovalController.js"), "utf8"), {
        module, exports: module.exports, Date, RegExp,
        console: { error(...args) { errors.push(args); } },
        require(name) {
            if (name === "mongoose") return { isValidObjectId: value => /^[a-f0-9]{24}$/.test(value), startSession: async () => session };
            if (name.endsWith("/models/Student")) return { async findOneAndUpdate() { return student; } };
            if (name.endsWith("/models/Course")) return { exists: async () => true };
            if (name.endsWith("/models/AcademicTerm")) return { findById: () => query(term) };
            if (name.endsWith("/models/AcademicRecord")) return {
                find() { reads++; return query(reads > 1 && options.currentRecords ? options.currentRecords : records); }
            };
            if (name.endsWith("/models/MandatoryRemovalRequest")) return {
                exists: async () => options.duplicate || false,
                find: () => query([]),
                async create(values, settings) {
                    creates++;
                    if (options.saveFailure) throw new Error("save failed");
                    const doc = { ...(Array.isArray(values) ? values[0] : values), _id: "saved-request" };
                    if (settings?.session) staged.push(doc);
                    else { committed.push(doc); events.push("saved"); }
                    return Array.isArray(values) ? [doc] : doc;
                }
            };
            if (name.endsWith("/services/mandatoryRemovalPolicy")) return policy;
            if (name.endsWith("/services/advisingAccess")) return require("../services/advisingAccess");
            if (name.endsWith("/services/advisingDraft")) return { idOf: value => String(value?._id || value), loadDraftContext: async () => ({}) };
            if (name.endsWith("/services/restrictedCoursePairs")) return { restrictedPairCourses() { events.push("pair-validated"); return [{ _id: partner }]; } };
            if (name.endsWith("/services/coordinatorNotifications")) return {
                mandatoryRemovalRequested(payload) {
                    assert.equal(committed.length, 1, "notification must follow successful persistence");
                    notifications.push(payload); events.push("notified");
                    if (options.notificationFailure === "sync") throw new Error("notification failed");
                    if (options.notificationFailure === "async") return Promise.reject(new Error("notification failed"));
                    return Promise.resolve(1);
                }
            };
            return {};
        }
    });
    return { events, committed, notifications, errors, get creates() { return creates; }, async submit() {
        const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
        await module.exports.createMandatoryRemovalRequest({ student, user: { _id: "advisor", role: "advisor", isInAdvisingSystem: true },
            body: { term: term._id, course, removalCase, reason: "Test removal", pairedCourse: partner } }, response);
        return response;
    } };
}

for (const reason of ["first_makeup", "second_makeup", "deferral_hours", "restricted_pair"]) {
    test(`${reason}: creates one request, then notifies once with its saved ID`, async () => {
        const h = harness(reason), response = await h.submit();
        assert.equal(response.statusCode, 201);
        assert.equal(h.creates, 1); assert.equal(h.committed.length, 1); assert.equal(h.notifications.length, 1);
        assert.equal(h.notifications[0]._id, response.body.request._id);
        assert.equal(h.notifications[0].course, course);
        if (reason === "second_makeup") assert.ok(h.events.indexOf("committed") < h.events.indexOf("notified"));
        if (reason === "restricted_pair") {
            assert.ok(h.events.includes("pair-validated"));
            assert.equal(response.body.request.pairedCourse, partner);
        }
    });
}

for (const reason of ["first_makeup", "second_makeup"]) for (const failure of ["sync", "async"]) {
    test(`${reason}: ${failure} notification failure still returns 201 without a second save`, async () => {
        const h = harness(reason, { notificationFailure: failure }), response = await h.submit();
        assert.equal(response.statusCode, 201); assert.equal(response.body.message, "Removal request submitted");
        assert.equal(h.creates, 1); assert.equal(h.committed.length, 1); assert.equal(h.notifications.length, 1);
        assert.equal(h.errors.length, 1);
    });
}

test("Second Makeup transaction retries notify once after the final commit", async () => {
    const h = harness("second_makeup", { retry: true });
    assert.equal((await h.submit()).statusCode, 201);
    assert.equal(h.creates, 2, "one write attempt is rolled back by the simulated transaction retry");
    assert.equal(h.committed.length, 1); assert.equal(h.notifications.length, 1);
    assert.ok(h.events.indexOf("committed") < h.events.indexOf("notified"));
});

for (const options of [{ saveFailure: true }, { abort: true }, { duplicate: true }]) {
    test(`failed Second Makeup submission does not notify: ${JSON.stringify(options)}`, async () => {
        const h = harness("second_makeup", options);
        assert.notEqual((await h.submit()).statusCode, 201);
        assert.equal(h.committed.length, 0); assert.equal(h.notifications.length, 0);
    });
}

for (const revalidation of [false, true]) {
    test(`more than two First Makeup failures reject a one-course request${revalidation ? " during transaction revalidation" : ""}`, async () => {
        const failures = Array.from({ length: 4 }, (_, i) => ({ student: "student", course: i ? `other${i}` : course,
            term, assessmentPeriod: "First Makeup", attemptNumber: 1, status: "failed" }));
        const h = harness("second_makeup", revalidation ? { currentRecords: failures } : { records: failures });
        const response = await h.submit();
        assert.equal(response.statusCode, 409); assert.match(response.body.message, /more than two courses/);
        assert.equal(h.creates, 0); assert.equal(h.notifications.length, 0);
    });
}

test("incoming coordinator helper uses per-request deduplication and tolerates delivery failure", async () => {
    const payloads = [], errors = [], module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../services/coordinatorNotifications.js"), "utf8"), {
        module, exports: module.exports, Date, Promise,
        console: { error(...args) { errors.push(args); } },
        require(name) {
            assert.equal(name, "./notify");
            return { TYPES: { MANDATORY_REMOVAL_REQUESTED: "mandatory_removal_requested" }, async notifyCoordinators(payload) {
                payloads.push(payload); throw new Error("delivery failed");
            } };
        }
    });
    const count = await module.exports.mandatoryRemovalRequested({ _id: "saved-request", student: { studentId: "64-12345" },
        advisor: { fullName: "Advisor" }, course: { code: "TEST101" } });
    assert.equal(count, 0); assert.equal(errors.length, 1);
    assert.equal(payloads[0].dedupeKey, "mandatory-removal-requested:saved-request");
    assert.equal(payloads[0].type, "mandatory_removal_requested");
    assert.equal(payloads[0].relatedEntityId, "saved-request");
});

test("coordinator delivery targets active coordinators and suppresses duplicate request notifications", async () => {
    const saved = new Map(), notifyModule = { exports: {} }, alertsModule = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../services/notify.js"), "utf8"), {
        module: notifyModule, exports: notifyModule.exports, console,
        require(name) {
            if (name.endsWith("/models/User")) return { find(filter) {
                assert.equal(filter.enrollmentStatus, "active");
                assert.deepEqual(Array.from(filter.role.$in), ["coordinator"]);
                return { select() { return { lean: async () => [{ _id: "coordinator1" }, { _id: "coordinator2" }] }; } };
            } };
            if (name.endsWith("/models/Notification")) return { async insertMany(docs) {
                if (docs.every(doc => saved.has(doc.dedupeKey))) throw Object.assign(new Error("duplicate"), { code: 11000 });
                docs.forEach(doc => saved.set(doc.dedupeKey, doc)); return docs;
            } };
            return {};
        }
    });
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../services/coordinatorNotifications.js"), "utf8"), {
        module: alertsModule, exports: alertsModule.exports, console, Date, Promise,
        require(name) { assert.equal(name, "./notify"); return notifyModule.exports; }
    });
    const request = { _id: "saved-request", student: { studentId: "64-12345" },
        advisor: { fullName: "Advisor" }, course: { code: "TEST101" } };
    assert.equal(await alertsModule.exports.mandatoryRemovalRequested(request), 2);
    assert.equal(await alertsModule.exports.mandatoryRemovalRequested(request), 0);
    assert.equal(saved.size, 2);
    for (const doc of saved.values()) {
        assert.equal(doc.type, "mandatory_removal_requested");
        assert.equal(doc.relatedEntityId, request._id);
        assert.equal(doc.dedupeKey, `mandatory-removal-requested:saved-request:${doc.recipient}`);
    }
});
