// Student jobs (Junior TA and event usher): validation, permissions and controller behaviour.
// Runs the real model validation and controllers against in-memory stubs, without MongoDB.
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const JobPosting = require("../models/JobPosting");
const Course = require("../models/Course");
const JobApplication = require("../models/JobApplication");
const router = require("../routes/jobRoutes");
const { listJobs, createJob, updateJob, setJobStatus, buildJobFields } = require("../controllers/jobController");

const id = () => new mongoose.Types.ObjectId();
const days = (n) => new Date(Date.now() + n * 86400000);
const admin = { _id: id(), role: "administrator" };
const coordinator = { _id: id(), role: "coordinator" };
const student = { _id: id(), role: "normal_student" };
const courseId = id();

const taJob = (extra = {}) => ({
    type: "junior_ta", title: "Junior TA – Intro to CS", description: "Run two tutorials a week.",
    course: String(courseId), deadline: days(7), ...extra
});
const usherJob = (extra = {}) => ({
    type: "event_usher", title: "Ushers for Open Day", description: "Guide visitors around campus.",
    eventName: "Open Day", eventDate: days(14), eventLocation: "Main hall",
    deadline: days(7), ...extra
});

// In-memory store behind the real model, so mongoose validation still runs.
const store = new Map();
function query(value) {
    const q = { populate() { return q; }, select() { return q; }, sort() { return q; },
        then: (resolve, reject) => Promise.resolve(value()).then(resolve, reject) };
    return q;
}
function installStubs() {
    store.clear();
    JobPosting.create = async (fields) => {
        const doc = new JobPosting(fields);
        await doc.validate();
        store.set(String(doc._id), doc);
        return doc;
    };
    // Like MongoDB, every lookup returns a fresh copy, so unsaved changes never leak.
    JobPosting.findById = (jobId) => query(() => {
        const saved = store.get(String(jobId));
        return saved ? JobPosting.hydrate(saved.toObject()) : null;
    });
    JobPosting.find = (filter) => query(() => [...store.values()].filter((job) =>
        Object.entries(filter).every(([key, cond]) => key === "deadline"
            ? job.deadline >= cond.$gte
            : job[key] === cond)));
    JobPosting.prototype.save = async function () { await this.validate(); store.set(String(this._id), this); return this; };
    JobApplication.find = () => query(() => []);
    Course.exists = async ({ _id }) => (String(_id) === String(courseId) ? { _id } : null);
}

async function call(handler, req) {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ params: {}, query: {}, body: {}, ...req }, res);
    return res;
}

const errorsOf = (fields) => new JobPosting(fields).validate().then(() => undefined, (error) => error.errors);

test("model: each job type requires its own details", async () => {
    const base = { title: "t", description: "d", deadline: days(1), createdBy: id() };
    assert.match((await errorsOf({ ...base, type: "junior_ta" })).course.message, /course/);
    const usher = await errorsOf({ ...base, type: "event_usher" });
    assert.ok(usher.eventName && usher.eventDate && usher.eventLocation);
    assert.ok((await errorsOf({ ...base, type: "other" })).type);
    const late = await errorsOf({ ...base, type: "event_usher", eventName: "e", eventLocation: "l",
        eventDate: days(2), deadline: days(5) });
    assert.match(late.deadline.message, /on or before the event date/);
    assert.equal(await errorsOf({ ...base, type: "junior_ta", course: courseId }), undefined);
});

test("buildJobFields keeps only the fields of the chosen type", () => {
    const ta = buildJobFields({ ...taJob(), eventName: "x", eventLocation: "y", createdBy: "hacker", status: "Closed" });
    assert.equal(ta.eventName, "");
    assert.equal(ta.eventDate, null);
    assert.equal(ta.createdBy, undefined);
    assert.equal(ta.status, undefined);
    const usher = buildJobFields({ ...usherJob(), course: String(courseId) });
    assert.equal(usher.course, null);
    assert.throws(() => buildJobFields({ type: "cleaner" }), /Junior TA or Event usher/);
    assert.throws(() => buildJobFields({ ...taJob(), course: "nope" }), /valid course/);
});

test("routes: only administrators and coordinators manage jobs; students may only read", () => {
    const allowed = (method, path) => {
        const layer = router.stack.find((l) => l.route?.path === path && l.route.methods[method]);
        const authorize = layer.route.stack[1].handle;
        return (role) => {
            let passed = false;
            authorize({ user: { role } }, { status() { return { json() {} }; } }, () => { passed = true; });
            return passed;
        };
    };
    for (const [method, path] of [["post", "/"], ["put", "/:id"], ["patch", "/:id/status"]]) {
        const can = allowed(method, path);
        assert.ok(can("administrator") && can("coordinator"), `${method} ${path} staff`);
        for (const role of ["advisor", "normal_student", "advising_student"]) assert.equal(can(role), false, `${method} ${path} ${role}`);
    }
    const canRead = allowed("get", "/");
    for (const role of ["administrator", "coordinator", "normal_student", "advising_student"]) assert.ok(canRead(role));
    assert.equal(canRead("advisor"), false);
});

test("staff post both job types; invalid jobs are rejected", async () => {
    installStubs();
    const ta = await call(createJob, { user: admin, body: taJob() });
    assert.equal(ta.code, 201);
    assert.equal(ta.body.job.status, "Open");
    assert.equal(String(ta.body.job.createdBy), String(admin._id));
    const usher = await call(createJob, { user: coordinator, body: usherJob() });
    assert.equal(usher.code, 201);

    assert.equal((await call(createJob, { user: admin, body: taJob({ deadline: days(-2) }) })).code, 400);
    assert.equal((await call(createJob, { user: admin, body: taJob({ course: String(id()) }) })).code, 404);
    const missing = await call(createJob, { user: admin, body: usherJob({ eventLocation: "" }) });
    assert.equal(missing.code, 400);
    assert.match(missing.body.message, /event location/);
    assert.equal(store.size, 2);
});

test("any staff member edits, closes and reopens a job", async () => {
    installStubs();
    const created = await call(createJob, { user: admin, body: taJob() });
    const jobId = String(created.body.job._id);

    const edited = await call(updateJob, { user: coordinator, params: { id: jobId }, body: { description: "Three tutorials a week.", title: " New title " } });
    assert.equal(edited.code, 200);
    assert.equal(edited.body.job.description, "Three tutorials a week.");
    assert.equal(edited.body.job.title, "New title");
    assert.equal(String(edited.body.job.updatedBy), String(coordinator._id));

    const switched = await call(updateJob, { user: admin, params: { id: jobId }, body: { type: "event_usher" } });
    assert.equal(switched.code, 400, "switching to usher needs the event details");

    const closed = await call(setJobStatus, { user: coordinator, params: { id: jobId }, body: { status: "Closed" } });
    assert.equal(closed.code, 200);
    assert.equal(closed.body.job.status, "Closed");
    assert.equal((await call(setJobStatus, { user: admin, params: { id: jobId }, body: { status: "Closed" } })).code, 409);
    assert.equal((await call(setJobStatus, { user: admin, params: { id: jobId }, body: { status: "Paused" } })).code, 400);
    const reopened = await call(setJobStatus, { user: admin, params: { id: jobId }, body: { status: "Open" } });
    assert.equal(reopened.body.job.status, "Open");

    assert.equal((await call(updateJob, { user: admin, params: { id: String(id()) }, body: {} })).code, 404);
    assert.equal((await call(updateJob, { user: admin, params: { id: "bad" }, body: {} })).code, 400);
});

test("a job past its deadline cannot be reopened", async () => {
    installStubs();
    const created = await call(createJob, { user: admin, body: taJob() });
    const job = store.get(String(created.body.job._id));
    job.status = "Closed";
    job.deadline = days(-3);
    const res = await call(setJobStatus, { user: admin, params: { id: String(job._id) }, body: { status: "Open" } });
    assert.equal(res.code, 400);
    assert.match(res.body.message, /deadline cannot be in the past/);
});

test("students see only open jobs before their deadline; staff see everything", async () => {
    installStubs();
    await call(createJob, { user: admin, body: taJob({ title: "Open TA" }) });
    const closed = await call(createJob, { user: admin, body: usherJob({ title: "Closed usher" }) });
    await call(setJobStatus, { user: admin, params: { id: String(closed.body.job._id) }, body: { status: "Closed" } });
    const expired = await call(createJob, { user: admin, body: taJob({ title: "Expired TA" }) });
    store.get(String(expired.body.job._id)).deadline = days(-1);

    const forStudent = await call(listJobs, { user: student });
    assert.deepEqual(forStudent.body.jobs.map((j) => j.title), ["Open TA"]);
    const forStaff = await call(listJobs, { user: coordinator });
    assert.equal(forStaff.body.count, 3);
    const onlyClosed = await call(listJobs, { user: admin, query: { status: "Closed" } });
    assert.deepEqual(onlyClosed.body.jobs.map((j) => j.title), ["Closed usher"]);
    assert.equal((await call(listJobs, { user: student, query: { type: "cleaner" } })).code, 400);
});
