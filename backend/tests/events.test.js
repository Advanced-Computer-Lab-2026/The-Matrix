const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { Types } = mongoose;
const CampusEvent = require("../models/CampusEvent");
const EventFavorite = require("../models/EventFavorite");
const JobPosting = require("../models/JobPosting");
const JobApplication = require("../models/JobApplication");
const router = require("../routes/eventRoutes");
const { listJobs } = require("../controllers/jobController");
const { listEvents, getEvent, getPoster, saveEvent, postUsherJob, setEventStatus, setFavorite } = require("../controllers/eventController");

const admin = { _id: new Types.ObjectId(), role: "administrator" };
const advisor = { _id: new Types.ObjectId(), role: "advisor" };
const student = { _id: new Types.ObjectId(), role: "normal_student" };
const advisingStudent = { ...student, role: "advising_student" };
const usherJob = {
    _id: new Types.ObjectId(), type: "event_usher", title: "Orientation ushers", status: "Open",
    deadline: new Date(Date.now() + 86400000),
};
const taJob = { ...usherJob, _id: new Types.ObjectId(), type: "junior_ta" };
const body = {
    title: "Orientation", description: "Meet your cohort.", organizer: "Student Affairs",
    startsAtLocal: "2090-01-07T10:00", endsAtLocal: "2090-01-07T12:00",
    location: "Main hall", audience: "students", usherJob: String(usherJob._id),
};

function memoryDatabase(t) {
    const events = new Map();
    const jobs = [{ ...usherJob }, { ...taJob }];
    const favorites = new Map();
    function matches(doc, filter) {
        return Object.entries(filter).every(([key, condition]) => {
            if (condition.$in) return condition.$in.some((value) => String(value) === String(doc[key]));
            if (condition.$lt) return doc[key] < condition.$lt;
            if (condition.$gte) return doc[key] >= condition.$gte;
            return String(condition) === String(doc[key]);
        });
    }
    function query(resolve) {
        return {
            sort: () => query(resolve), select: () => query(resolve), populate: () => query(resolve), lean: async () => resolve(),
            then: (done, fail) => Promise.resolve(resolve()).then(done, fail),
        };
    }
    const put = async (doc) => {
        await doc.validate();
        events.set(String(doc._id), doc.toObject());
        return doc;
    };
    t.mock.method(EventFavorite, "find", (filter) => query(() => [...favorites.values()].filter((row) => matches(row, filter))));
    t.mock.method(EventFavorite, "updateOne", async (filter) => {
        favorites.set(`${filter.student}:${filter.event}`, { ...filter });
    });
    t.mock.method(EventFavorite, "deleteOne", async (filter) => {
        favorites.delete(`${filter.student}:${filter.event}`);
    });
    t.mock.method(CampusEvent, "exists", async (filter) => [...events.values()].find((event) => matches(event, filter)));
    t.mock.method(CampusEvent, "create", (data) => put(new CampusEvent(data)));
    t.mock.method(CampusEvent, "findById", (id) => {
        const result = query(() => {
            const record = events.get(String(id));
            return record ? CampusEvent.hydrate(record) : null;
        });
        return Object.assign(result, { session: () => result });
    });
    t.mock.method(CampusEvent, "find", (filter) => query(() => [...events.values()].filter((event) => matches(event, filter))));
    t.mock.method(CampusEvent, "findOne", (filter) => query(() => [...events.values()].find((event) => matches(event, filter))));
    t.mock.method(CampusEvent.prototype, "save", function () { return put(this); });
    t.mock.method(JobPosting, "exists", async (filter) => jobs.find((job) => matches(job, filter)));
    t.mock.method(JobPosting, "find", (filter) => query(() => jobs.filter((job) => matches(job, filter))));
    return { events, jobs, favorites };
}

async function call(handler, options) {
    const res = {
        code: 200,
        status(code) { this.code = code; return this; },
        json(data) { this.data = data; return this; },
        set(headers) { this.headers = headers; return this; },
        send(data) { this.data = data; return this; },
    };
    await handler({ user: admin, params: {}, query: {}, ...options }, res);
    return res;
}

test("event management writes are reserved for publishers and favorites for students", () => {
    for (const layer of router.stack.filter(({ route }) => !route.methods.get)) {
        const [auth, check] = layer.route.stack;
        assert.equal(auth.handle.name, "protect");
        for (const role of ["administrator", "coordinator", "advisor", "normal_student", "advising_student"]) {
            const allowed = layer.route.path.endsWith("/favorite")
                ? ["normal_student", "advising_student"].includes(role)
                : ["administrator", "coordinator"].includes(role);
            let passed = false;
            check.handle({ user: { role } }, { status(code) {
                assert.equal(code, 403);
                return { json() {} };
            } }, () => { passed = true; });
            assert.equal(passed, allowed);
        }
    }
});

test("favorites are idempotent, student-specific and reflected in lists and details", async (t) => {
    const { favorites } = memoryDatabase(t);
    const created = await call(saveEvent, { body });
    const params = { id: String(created.data.eventId) };
    await call(setEventStatus, { params, body: { status: "Published" } });
    const other = { _id: new Types.ObjectId(), role: "advising_student" };
    for (const user of [student, other]) {
        assert.equal((await call(getEvent, { params, user })).data.event.isFavorite, false);
        for (let i = 0; i < 2; i++) {
            const saved = await call(setFavorite, { params, user, method: "PUT", body: { student: admin._id } });
            assert.equal(saved.code, 200);
            assert.equal(saved.data.isFavorite, true);
        }
        assert.equal((await call(listEvents, { user, query: { view: "favorites" } })).data.events.length, 1);
        assert.equal((await call(getEvent, { params, user })).data.event.isFavorite, true);
    }
    assert.equal(favorites.size, 2);
    for (let i = 0; i < 2; i++) assert.equal((await call(setFavorite, { params, user: student, method: "DELETE" })).code, 200);
    assert.equal(favorites.size, 1);
    assert.equal((await call(listEvents, { user: student, query: { view: "favorites" } })).data.events.length, 0);
    assert.equal((await call(listEvents, { user: other, query: { view: "favorites" } })).data.events.length, 1);
    assert.equal((await call(getEvent, { params, user: student })).data.event.isFavorite, false);
});

test("favorites include past and cancelled events but never expose drafts or archived posts", async (t) => {
    memoryDatabase(t);
    const created = await call(saveEvent, { body: { ...body, startsAtLocal: "2000-01-07T10:00", endsAtLocal: "2000-01-07T12:00" } });
    const params = { id: String(created.data.eventId) };
    assert.equal((await call(setFavorite, { params, user: student, method: "PUT" })).code, 404);
    await call(setEventStatus, { params, body: { status: "Published" } });
    assert.equal((await call(setFavorite, { params, user: student, method: "PUT" })).code, 200);
    assert.equal((await call(listEvents, { user: student, query: { view: "favorites" } })).data.events.length, 1);
    assert.equal((await call(listEvents, { user: student })).data.events.length, 0);
    await call(setEventStatus, { params, body: { status: "Cancelled" } });
    assert.equal((await call(listEvents, { user: student, query: { view: "favorites" } })).data.events[0].status, "Cancelled");
    await call(setEventStatus, { params, body: { status: "Archived" } });
    assert.equal((await call(listEvents, { user: student, query: { view: "favorites" } })).data.events.length, 0);
    assert.equal((await call(setFavorite, { params, user: student, method: "PUT" })).code, 404);
    assert.equal((await call(setFavorite, { params, user: student, method: "DELETE" })).code, 200);
});

test("favorites reject invalid IDs and non-student views", async (t) => {
    memoryDatabase(t);
    for (const method of ["PUT", "DELETE"]) {
        assert.equal((await call(setFavorite, { params: { id: "invalid" }, user: student, method })).code, 400);
    }
    assert.equal((await call(setFavorite, { params: { id: String(new Types.ObjectId()) }, user: student, method: "PUT" })).code, 404);
    for (const user of [admin, advisor]) assert.equal((await call(listEvents, { user, query: { view: "favorites" } })).code, 403);
});

test("drafts and archived events stay private, and both student roles see their published events", async (t) => {
    const { events } = memoryDatabase(t);
    assert.equal((await call(saveEvent, { body: { ...body, status: "Published", createdBy: student._id } })).code, 201);
    const [draft] = events.values();
    const params = { id: String(draft._id) };
    assert.equal(draft.status, "Draft");
    assert.deepEqual(draft.createdBy, admin._id);
    assert.equal((await call(getEvent, { params, user: student })).code, 404);
    assert.equal((await call(listEvents, { user: student, query: { view: "manage" } })).code, 403);

    assert.equal((await call(setEventStatus, { params, body: { status: "Published" } })).code, 200);
    assert.equal((await call(getEvent, { params, user: advisor })).code, 404);
    assert.deepEqual((await call(listEvents, { user: advisor })).data.events, []);
    for (const role of [student, advisingStudent]) {
        const { data } = await call(listEvents, { user: role });
        assert.equal(String(data.events[0].usherHiring.jobId), String(usherJob._id));
        assert.equal(data.events[0].usherHiring.open, true);
        assert.equal(data.events[0].createdBy, undefined);
        assert.equal(data.events[0].startsAt.toISOString(), "2090-01-07T08:00:00.000Z");
    }

    assert.equal((await call(saveEvent, { params, body: { audience: "everyone" } })).code, 200);
    assert.equal((await call(getEvent, { params, user: advisor })).data.event.usherHiring, null);
    assert.equal((await call(setEventStatus, { params, body: { status: "Cancelled" } })).code, 200);
    assert.equal((await call(getEvent, { params, user: student })).data.event.status, "Cancelled");
    assert.equal((await call(setEventStatus, { params, body: { status: "Archived" } })).code, 200);
    assert.equal((await call(getEvent, { params, user: student })).code, 404);
    assert.equal((await call(listEvents, { query: { view: "manage" } })).data.events[0].status, "Archived");
});

test("invalid links and event times are rejected, and job closure or expiry disables the student link", async (t) => {
    const { events, jobs } = memoryDatabase(t);
    for (const invalid of [
        { usherJob: String(taJob._id) },
        { registrationUrl: "javascript:alert(1)" },
        { startsAtLocal: "2090-02-31T10:00" },
        { endsAtLocal: "2090-01-07T09:00" },
        { location: "" },
    ]) {
        assert.equal((await call(saveEvent, { body: { ...body, ...invalid } })).code, 400);
    }
    assert.equal(events.size, 0);
    await call(saveEvent, { body });
    const params = { id: String([...events.keys()][0]) };
    await call(setEventStatus, { params, body: { status: "Published" } });
    for (const jobChange of [{ status: "Closed" }, { status: "Open", deadline: new Date(0) }]) {
        Object.assign(jobs[0], jobChange);
        assert.deepEqual((await call(getEvent, { params, user: student })).data.event.usherHiring,
            { open: false, jobId: null });
        assert.ok((await call(getEvent, { params })).data.event.usherHiring.jobId);
    }
});

test("poster bytes follow event visibility and survive regular edits until explicitly removed", async (t) => {
    const { events } = memoryDatabase(t);
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+6IfoAAAAASUVORK5CYII=", "base64");
    const invalid = await call(saveEvent, { body, file: { buffer: Buffer.from("<svg></svg>") } });
    assert.equal(invalid.code, 400);
    assert.equal(events.size, 0);

    await call(saveEvent, { body, file: { buffer: png, mimetype: "image/jpeg" } });
    const params = { id: [...events.keys()][0] };
    assert.equal((await call(getPoster, { params, user: student })).code, 404);
    await call(setEventStatus, { params, body: { status: "Published" } });
    assert.equal((await call(getPoster, { params, user: advisor })).code, 404);

    await call(saveEvent, { params, body: { title: "Updated orientation" } });
    const detail = await call(getEvent, { params, user: student });
    assert.equal(detail.data.event.hasPoster, true);
    assert.equal(detail.data.event.poster, undefined);
    const poster = await call(getPoster, { params, user: student });
    assert.equal(poster.headers["Content-Type"], "image/png");
    assert.equal(poster.headers["Cache-Control"], "private, no-store");
    assert.deepEqual(Buffer.from(poster.data.buffer), png);

    await call(saveEvent, { params, body: { removePoster: true } });
    assert.equal((await call(getPoster, { params, user: student })).code, 404);
    assert.equal((await call(getEvent, { params, user: student })).data.event.hasPoster, false);
});

test("the editor can save either post layout and old events default to poster first", async (t) => {
    const { events } = memoryDatabase(t);
    assert.equal((await call(saveEvent, { body: { ...body, postLayout: "unsupported" } })).code, 400);
    assert.equal((await call(saveEvent, { body: { ...body, postLayout: "description_first" } })).code, 201);
    const params = { id: [...events.keys()][0] };
    assert.equal((await call(getEvent, { params })).data.event.postLayout, "description_first");

    assert.equal((await call(saveEvent, { params, body: { postLayout: "poster_first" } })).code, 200);
    assert.equal((await call(getEvent, { params })).data.event.postLayout, "poster_first");

    delete events.get(params.id).postLayout;
    assert.equal((await call(getEvent, { params })).data.event.postLayout, "poster_first");
});

test("posting an usher job from a draft links one regular Jobs posting", async (t) => {
    const { events, jobs } = memoryDatabase(t);
    const session = {};
    t.mock.method(mongoose.connection, "transaction", (work) => work(session));
    t.mock.method(JobApplication, "find", () => ({ select: async () => [] }));
    t.mock.method(JobPosting.prototype, "save", async function ({ session: jobSession }) {
        assert.equal(jobSession, session);
        await this.validate();
        jobs.push(this.toObject());
        return this;
    });
    t.mock.method(CampusEvent.prototype, "save", async function ({ session: eventSession } = {}) {
        if (this.isModified("usherJob")) assert.equal(eventSession, session);
        await this.validate();
        events.set(String(this._id), this.toObject());
        return this;
    });
    const draft = await call(saveEvent, { body: {
        ...body, startsAtLocal: "2090-01-07T00:30", usherJob: "",
    } });
    const params = { id: String(draft.data.eventId) };
    const details = { title: "Orientation ushers", description: "Help visitors find the main hall.", deadline: "2090-01-07" };
    assert.equal((await call(postUsherJob, { params, body: { ...details, deadline: "2090-01-08" } })).code, 400);

    const posted = await call(postUsherJob, { params, body: details });
    assert.equal(posted.code, 201);
    const id = posted.data.jobId;
    const postedJob = (await call(listJobs, { user: student })).data.jobs.find((job) => String(job._id) === String(id));
    assert.equal(postedJob.type, "event_usher");
    assert.equal(postedJob.eventName, body.title);
    assert.equal(postedJob.eventDate.toISOString(), "2090-01-07T00:00:00.000Z");
    assert.equal(postedJob.eventLocation, body.location);
    assert.equal((await call(getEvent, { params, user: student })).code, 404);

    assert.equal((await call(postUsherJob, { params, body: details })).code, 409);
    assert.equal(jobs.length, 3);
    assert.equal((await call(setEventStatus, { params, body: { status: "Published" } })).code, 200);
    const { event } = (await call(getEvent, { params, user: student })).data;
    assert.equal(String(event.usherHiring.jobId), String(id));
    assert.equal(event.usherHiring.open, true);
});
