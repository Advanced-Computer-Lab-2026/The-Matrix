// Job application questions and applications: question editing, applying, withdrawing,
// and staff decisions (interview invitation or rejection) with student notifications.
// Runs the real models' validation and controllers against in-memory stubs, without MongoDB.
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const JobPosting = require("../models/JobPosting");
const JobApplication = require("../models/JobApplication");
const JobQuestionSet = require("../models/JobQuestionSet");
const Student = require("../models/Student");
const User = require("../models/User");
const Course = require("../models/Course");
const AcademicRecord = require("../models/AcademicRecord");
const Notification = require("../models/Notification");
const router = require("../routes/jobRoutes");
const { defaultQuestions, normalizeQuestions, validateAnswers } = require("../services/jobQuestions");
const c = require("../controllers/jobApplicationController");

const id = () => new mongoose.Types.ObjectId();
const days = (n) => new Date(Date.now() + n * 86400000);
const admin = { _id: id(), role: "administrator" };
const coordinator = { _id: id(), role: "coordinator" };

// ---- In-memory stand-ins for the models -------------------------------------------------
const stores = new Map();
const storeOf = (Model) => { if (!stores.has(Model)) stores.set(Model, new Map()); return stores.get(Model); };
const same = (a, b) => String(a?._id ?? a) === String(b?._id ?? b);
function matches(doc, filter = {}) {
    return Object.entries(filter).every(([key, cond]) => {
        const value = doc[key];
        if (cond && typeof cond === "object" && !(cond instanceof mongoose.Types.ObjectId) && !(cond instanceof Date)) {
            if ("$in" in cond) return cond.$in.some((v) => same(value, v));
            if ("$ne" in cond) return !same(value, cond.$ne);
        }
        return same(value, cond);
    });
}
const POPULATE = { student: Student, user: User, job: JobPosting, course: Course, decidedBy: User };
// Shallow copy keeps ObjectIds intact (structuredClone would strip their methods).
function plain(doc) { return doc?.toObject ? doc.toObject() : { ...doc }; }
function query(load, single = false) {
    const pops = [];
    const q = {
        select() { return q; }, sort() { return q; },
        populate(arg) { pops.push(typeof arg === "string" ? { path: arg } : arg); return q; },
        then(resolve, reject) {
            return Promise.resolve().then(() => {
                let rows = load();
                if (pops.length) {
                    const populate = (doc, { path, populate: nested }) => {
                        const target = storeOf(POPULATE[path]).get(String(doc[path]?._id ?? doc[path]));
                        doc[path] = target ? plain(target) : doc[path];
                        if (target && nested) populate(doc[path], nested);
                    };
                    rows = rows.map(plain);
                    for (const doc of rows) for (const pop of pops) populate(doc, pop);
                }
                return single ? rows[0] ?? null : rows;
            }).then(resolve, reject);
        },
    };
    return q;
}
function stub(Model, { validate = true } = {}) {
    const store = storeOf(Model);
    store.clear();
    const fresh = (doc) => (validate ? Model.hydrate(doc.toObject()) : doc);
    Model.find = (filter) => query(() => [...store.values()].filter((d) => matches(d, filter)).map(fresh));
    Model.findOne = (filter) => query(() => [...store.values()].filter((d) => matches(d, filter)).map(fresh), true);
    Model.findById = (docId) => query(() => (store.has(String(docId)) ? [fresh(store.get(String(docId)))] : []), true);
    Model.deleteOne = async (filter) => {
        for (const [key, doc] of store) if (matches(doc, filter)) { store.delete(key); return { deletedCount: 1 }; }
        return { deletedCount: 0 };
    };
    if (validate) {
        Model.create = async (fields) => { const doc = new Model(fields); await doc.validate(); store.set(String(doc._id), doc); return doc; };
        Model.prototype.save = async function () { await this.validate(); store.set(String(this._id), this); return this; };
        Model.findOneAndUpdate = (filter, update) => query(() => {
            let doc = [...store.values()].find((d) => matches(d, filter));
            if (!doc) doc = new Model(filter);
            doc.set(update.$set);
            store.set(String(doc._id), doc);
            return [doc];
        }, true);
    }
    return (doc) => { const saved = validate ? new Model(doc) : { _id: id(), ...doc }; store.set(String(saved._id), saved); return saved; };
}

let notifications;
function install() {
    const seedJob = stub(JobPosting);
    stub(JobApplication);
    stub(JobQuestionSet);
    const seedStudent = stub(Student, { validate: false });
    const seedUser = stub(User, { validate: false });
    const seedCourse = stub(Course, { validate: false });
    const seedRecord = stub(AcademicRecord, { validate: false });
    notifications = [];
    Notification.insertMany = async (docs) => { notifications.push(...docs); return docs; };

    const course = seedCourse({ code: "CSEN102", name: "Introduction to Computer Science" });
    const user = seedUser({ fullName: "Sara Student", email: "sara@student.guc.edu.eg", role: "normal_student" });
    const student = seedStudent({ user: user._id, studentId: "61-1234", major: "CSEN", currentSemester: 5, gpa: 1.9 });
    seedRecord({ student: student._id, course: course._id, status: "failed", grade: "4.7" });
    seedRecord({ student: student._id, course: course._id, status: "completed", grade: "1.7" });
    const base = { title: "", description: "Help", deadline: days(5), createdBy: admin._id };
    const ta = seedJob({ ...base, type: "junior_ta", title: "Junior TA – CS", course: course._id });
    const usher = seedJob({ ...base, type: "event_usher", title: "Ushers for Open Day", eventName: "Open Day",
        eventDate: days(9), eventLocation: "Main hall" });
    return { course, user: { ...user, role: "normal_student" }, student, ta, usher };
}

async function call(handler, req) {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ params: {}, query: {}, body: {}, ...req }, res);
    return res;
}

const taAnswers = (extra = {}) => ({
    full_name: "Sara Student", email: "sara@student.guc.edu.eg", phone: "+20 100 123 4567", student_id: "61-1234",
    gpa: "1.9", course_grade: "1.7", semester: "5", weekly_hours: "8", motivation: "I enjoyed the course.", ...extra
});
const usherAnswers = (extra = {}) => ({
    full_name: "Sara Student", email: "sara@student.guc.edu.eg", phone: "01001234567", student_id: "61-1234",
    full_event: "yes", tshirt_size: "M", ...extra
});

// ---- Questions ---------------------------------------------------------------------------
test("default questions: Junior TA asks academic questions, event ushers only relevant ones", () => {
    const ta = defaultQuestions("junior_ta").map((q) => q.id);
    const usher = defaultQuestions("event_usher").map((q) => q.id);
    for (const common of ["full_name", "email", "phone", "student_id"]) assert.ok(ta.includes(common) && usher.includes(common));
    assert.ok(ta.includes("gpa") && ta.includes("course_grade"));
    assert.ok(!usher.includes("gpa") && !usher.includes("course_grade"));
    assert.ok(usher.includes("full_event") && usher.includes("tshirt_size"));
});

test("question sets are validated; existing IDs are kept and new questions get one", () => {
    const list = normalizeQuestions([
        { id: "gpa", label: " Cumulative GPA ", type: "number", min: 0.7, max: 5 },
        { label: "Preferred lab day", type: "choice", options: ["Sunday", "Monday", "Sunday", " "] },
        { id: "gpa", label: "Duplicate ID", type: "text", required: false },
    ]);
    assert.equal(list[0].id, "gpa");
    assert.equal(list[0].label, "Cumulative GPA");
    assert.deepEqual(list[1].options, ["Sunday", "Monday"]);
    assert.match(list[1].id, /^q_/);
    assert.notEqual(list[2].id, "gpa");
    assert.equal(list[2].required, false);
    assert.throws(() => normalizeQuestions([]), /at least one question/);
    assert.throws(() => normalizeQuestions([{ label: "", type: "text" }]), /needs a question/);
    assert.throws(() => normalizeQuestions([{ label: "x", type: "file" }]), /unknown answer type/);
    assert.throws(() => normalizeQuestions([{ label: "x", type: "choice", options: ["one"] }]), /two choices/);
    assert.throws(() => normalizeQuestions([{ label: "x", type: "number", min: 5, max: 1 }]), /lowest value/);
});

test("answers are checked against the questions", () => {
    const questions = defaultQuestions("junior_ta");
    const answers = validateAnswers(questions, taAnswers());
    assert.equal(answers.find((a) => a.questionId === "gpa").value, 1.9);
    assert.equal(answers.find((a) => a.questionId === "gpa").label, "Cumulative GPA");
    assert.ok(!answers.some((a) => a.questionId === "experience"), "optional and blank is left out");
    assert.throws(() => validateAnswers(questions, taAnswers({ phone: "" })), /Answer "Phone number"/);
    assert.throws(() => validateAnswers(questions, taAnswers({ gpa: "0.1" })), /at least 0.7/);
    assert.throws(() => validateAnswers(questions, taAnswers({ email: "nope" })), /valid email/);
    assert.throws(() => validateAnswers(questions, taAnswers({ phone: "call me" })), /valid phone/);
    const usher = defaultQuestions("event_usher");
    assert.equal(validateAnswers(usher, usherAnswers()).find((a) => a.questionId === "full_event").value, true);
    assert.throws(() => validateAnswers(usher, usherAnswers({ tshirt_size: "XS" })), /Choose one of the options/);
    assert.throws(() => validateAnswers(usher, usherAnswers({ full_event: "maybe" })), /yes or no/);
});

test("staff edit and reset the questions of each job type", async () => {
    install();
    const before = await call(c.getQuestionSets, { user: coordinator });
    assert.equal(before.body.questions.junior_ta.length, defaultQuestions("junior_ta").length);

    const edited = [...before.body.questions.event_usher, { label: "Which languages do you speak?", type: "text" }];
    const saved = await call(c.updateQuestionSet, { user: coordinator, params: { type: "event_usher" }, body: { questions: edited } });
    assert.equal(saved.code, 200);
    const after = await call(c.getQuestionSets, { user: admin });
    assert.equal(after.body.questions.event_usher.at(-1).label, "Which languages do you speak?");
    assert.equal(after.body.questions.junior_ta.length, defaultQuestions("junior_ta").length, "other type unchanged");

    assert.equal((await call(c.updateQuestionSet, { user: admin, params: { type: "cleaner" }, body: { questions: edited } })).code, 400);
    assert.equal((await call(c.updateQuestionSet, { user: admin, params: { type: "junior_ta" }, body: { questions: [] } })).code, 400);

    await call(c.resetQuestionSet, { user: admin, params: { type: "event_usher" } });
    const reset = await call(c.getQuestionSets, { user: admin });
    assert.equal(reset.body.questions.event_usher.length, defaultQuestions("event_usher").length);
});

// ---- Applying ----------------------------------------------------------------------------
test("a student applies once, can withdraw and apply again", async () => {
    const { user, ta } = install();
    const first = await call(c.applyToJob, { user, params: { id: String(ta._id) }, body: { answers: taAnswers() } });
    assert.equal(first.code, 201);
    assert.equal(first.body.application.status, "Pending");
    assert.equal(first.body.application.answers.find((a) => a.questionId === "course_grade").value, 1.7);

    const again = await call(c.applyToJob, { user, params: { id: String(ta._id) }, body: { answers: taAnswers() } });
    assert.equal(again.code, 409);

    const appId = String(first.body.application._id);
    assert.equal((await call(c.withdrawApplication, { user: { _id: id() }, params: { id: appId } })).code, 404, "not someone else's");
    const withdrawn = await call(c.withdrawApplication, { user, params: { id: appId } });
    assert.equal(withdrawn.body.application.status, "Withdrawn");
    const reapplied = await call(c.applyToJob, { user, params: { id: String(ta._id) }, body: { answers: taAnswers({ weekly_hours: "10" }) } });
    assert.equal(reapplied.code, 201);
    assert.equal(String(reapplied.body.application._id), appId, "the withdrawn application is reused");
    assert.equal(reapplied.body.application.status, "Pending");

    const mine = await call(c.getMyApplications, { user });
    assert.equal(mine.body.count, 1);
    assert.equal(mine.body.applications[0].job.title, "Junior TA – CS");
});

test("applying needs an open job before its deadline and valid answers", async () => {
    const { user, ta, usher } = install();
    const missing = await call(c.applyToJob, { user, params: { id: String(usher._id) }, body: { answers: usherAnswers({ tshirt_size: "" }) } });
    assert.equal(missing.code, 400);
    assert.match(missing.body.message, /T-shirt size/);

    const job = storeOf(JobPosting).get(String(ta._id));
    job.deadline = days(-2);
    assert.equal((await call(c.applyToJob, { user, params: { id: String(ta._id) }, body: { answers: taAnswers() } })).code, 409);
    job.deadline = days(3);
    job.status = "Closed";
    assert.equal((await call(c.applyToJob, { user, params: { id: String(ta._id) }, body: { answers: taAnswers() } })).code, 404);
    assert.equal((await call(c.applyToJob, { user: { _id: id() }, params: { id: String(usher._id) }, body: { answers: usherAnswers() } })).code, 404,
        "needs a student record");
});

// ---- Staff review ------------------------------------------------------------------------
test("staff see applicants with the system GPA and best course grade", async () => {
    const { user, ta } = install();
    await call(c.applyToJob, { user, params: { id: String(ta._id) }, body: { answers: taAnswers() } });
    const list = await call(c.listApplications, { user: admin, params: { id: String(ta._id) } });
    assert.equal(list.code, 200);
    assert.equal(list.body.count, 1);
    const [application] = list.body.applications;
    assert.equal(application.user.fullName, "Sara Student");
    assert.equal(application.student.studentId, "61-1234");
    assert.deepEqual(application.record, { gpa: 1.9, courseGrade: 1.7 });
});

test("staff invite to an interview at a set time and place, and the student is notified", async () => {
    const { user, ta } = install();
    const applied = await call(c.applyToJob, { user, params: { id: String(ta._id) }, body: { answers: taAnswers() } });
    const appId = String(applied.body.application._id);
    const decide = (body, who = coordinator) => call(c.decideApplication, { user: who, params: { id: appId }, body });

    assert.equal((await decide({ decision: "interview", location: "C7.201" })).code, 400, "needs a time");
    assert.equal((await decide({ decision: "interview", interviewAt: days(-1).toISOString(), location: "C7.201" })).code, 400, "not in the past");
    assert.equal((await decide({ decision: "interview", interviewAt: days(4).toISOString(), location: " " })).code, 400, "needs a place");
    assert.equal((await decide({ decision: "hire" })).code, 400);
    assert.equal(notifications.length, 0);

    const at = days(4);
    const invited = await decide({ decision: "interview", interviewAt: at.toISOString(), location: "Building C7, room 201", note: "Bring your transcript." });
    assert.equal(invited.code, 200);
    assert.equal(invited.body.application.status, "Interview scheduled");
    assert.equal(invited.body.application.interview.location, "Building C7, room 201");
    assert.equal(new Date(invited.body.application.interview.at).getTime(), at.getTime());
    assert.equal(notifications.length, 1);
    assert.equal(String(notifications[0].recipient), String(user._id));
    assert.equal(notifications[0].type, "job_interview_scheduled");
    assert.match(notifications[0].title, /Interview invitation: Junior TA – CS/);
    assert.match(notifications[0].message, /Building C7, room 201\. Bring your transcript\./);
    assert.equal(notifications[0].relatedEntityType, "JobApplication");

    const moved = await decide({ decision: "interview", interviewAt: days(6).toISOString(), location: "Building C7, room 305" }, admin);
    assert.equal(moved.code, 200);
    assert.match(notifications[1].title, /Interview rescheduled/);

    const rejected = await decide({ decision: "reject", note: "Thank you for applying." });
    assert.equal(rejected.body.application.status, "Rejected");
    assert.equal(notifications[2].type, "job_application_rejected");
    assert.match(notifications[2].message, /not selected\. Thank you for applying\./);
    assert.equal((await decide({ decision: "interview", interviewAt: days(4).toISOString(), location: "x" })).code, 409, "final");
    assert.equal((await call(c.withdrawApplication, { user, params: { id: appId } })).code, 409);
});

test("routes: staff manage questions and decisions; only students apply", () => {
    const can = (method, path) => (role) => {
        const layer = router.stack.find((l) => l.route?.path === path && l.route.methods[method]);
        let passed = false;
        layer.route.stack[1].handle({ user: { role } }, { status() { return { json() {} }; } }, () => { passed = true; });
        return passed;
    };
    const staffOnly = [["put", "/questions/:type"], ["delete", "/questions/:type"], ["get", "/:id/applications"], ["patch", "/applications/:id/decision"]];
    for (const [method, path] of staffOnly) {
        assert.ok(can(method, path)("administrator") && can(method, path)("coordinator"), path);
        for (const role of ["advisor", "normal_student", "advising_student"]) assert.equal(can(method, path)(role), false, `${path} ${role}`);
    }
    for (const [method, path] of [["post", "/:id/apply"], ["get", "/my-applications"], ["patch", "/applications/:id/withdraw"]]) {
        assert.ok(can(method, path)("normal_student") && can(method, path)("advising_student"), path);
        for (const role of ["advisor", "coordinator", "administrator"]) assert.equal(can(method, path)(role), false, `${path} ${role}`);
    }
    assert.ok(can("get", "/questions")("normal_student") && can("get", "/questions")("coordinator"));
    // Fixed paths must come before "/:id" routes so they are not read as job IDs.
    const paths = router.stack.map((l) => l.route?.path);
    assert.ok(paths.indexOf("/my-applications") < paths.indexOf("/:id"));
});
