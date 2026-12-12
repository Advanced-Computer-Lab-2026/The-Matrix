// Opt-in. Only connects to the URI returned by our own disposable replica set.
// No dotenv, application startup, setup script, or application connection config.
const test = require('node:test');
const assert = require('node:assert/strict');
test('Summer requests on a verified isolated replica set', { skip: process.env.MATRIX_SUMMER_DB_TEST !== '1', timeout: 240000 }, async t => {
    const { MongoMemoryReplSet } = require('mongodb-memory-server');
    const mongoose = require('mongoose');
    const { randomUUID } = require('node:crypto');
    const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { downloadDir: require('node:path').resolve(__dirname, '../../.cache/mongodb') } });
    const uri = repl.getUri(), dbName = `summer_test_${randomUUID().replaceAll('-', '')}`;
    assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/); assert.match(dbName, /^summer_test_/);
    let server;
    const previous = { secret: process.env.JWT_SECRET, summer: process.env.SUMMER_REQUESTS_ENABLED, policies: process.env.SUMMER_APPROVED_POLICIES_FILE };
    try {
        // Connection is constructed exclusively from the newly created local test process.
        await mongoose.connect(uri, { dbName, autoCreate: false, autoIndex: false });
        const models = {};
        for (const name of ['User', 'Student', 'AcademicTerm', 'Course', 'AcademicRecord', 'CourseOffering', 'Schedule', 'Notification', 'RevokedToken', 'GraduationPlan',
            'SummerRequestPeriod', 'SummerCourseListing', 'SummerCourseRequest', 'SummerRequestAccount', 'SummerRequestActivity', 'SummerNotificationEvent']) models[name] = require(`../models/${name}`);
        for (const model of Object.values(models)) { await model.createCollection(); await model.createIndexes(); }
        process.env.SUMMER_APPROVED_POLICIES_FILE = require('node:path').resolve(__dirname, 'fixtures/summerPolicies.json');
        const S = require('../services/summerRequests');
        const N = require('../services/summerNotifications');
        const express = require('express'), jwt = require('jsonwebtoken');
        process.env.JWT_SECRET = randomUUID(); process.env.SUMMER_REQUESTS_ENABLED = 'true';
        const app = express(); app.use(express.json()); app.use('/api/summer-requests', require('../routes/summerRequestRoutes'));
        server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
        const base = `http://127.0.0.1:${server.address().port}/api/summer-requests`;
        const now = new Date('2091-06-05T12:00:00Z'), confirm = new Date('2091-06-15T12:00:00Z'), review = new Date('2091-06-21T12:00:00Z');
        let f, serial = 10000;
        async function fixture() {
            assert.equal(mongoose.connection.name, dbName);
            // New synthetic records per fixture; no database cleanup commands needed.
            const coord = await models.User.create({ fullName: 'Coordinator', email: `${randomUUID()}@test.invalid`, password: 'unused', role: 'coordinator' });
            const users = [], students = [];
            for (let i = 0; i < 3; i++) {
                const user = await models.User.create({ fullName: `Student ${i}`, email: `${randomUUID()}@test.invalid`, password: 'unused', role: i === 2 ? 'advising_student' : 'normal_student' }); users.push(user);
                students.push(await models.Student.create({ user: user._id, studentId: `99-${serial++}`, studentType: i === 2 ? 'advising' : 'normal', major: 'CSEN', currentSemester: 3, studyGroup: 1, gpa: 2, academicStanding: 'Good Academic Standing', workflowStatus: i === 2 ? 'Not Started' : 'Awaiting Schedule Assignment' }));
            }
            const year = 2100 + serial;
            const term = await models.AcademicTerm.create({ academicYear: `${year}/${year + 1}`, season: 'Summer', termStart: new Date('2091-07-01Z'), termEnd: new Date('2091-09-01Z'), teachingStart: new Date('2091-07-02Z'), teachingEnd: new Date('2091-08-31Z'), advisingDeadline: new Date('2091-06-30Z'), swapDeadline: new Date('2091-07-05Z') });
            const courses = [];
            for (let i = 0; i < 3; i++) courses.push(await models.Course.create({ code: `T${serial}-${i}`, name: `Synthetic course ${i}`, creditHours: i === 2 ? 2 : 3, majors: ['CSEN'], courseType: 'core', recommendedSemester: 3, offeringSeasons: ['Summer'] }));
            const period = await models.SummerRequestPeriod.create({ term: term._id, createdBy: coord._id, status: 'REQUESTS_OPEN', requestsOpen: new Date('2091-06-01Z'), requestsClose: new Date('2091-06-10Z'), confirmationOpen: new Date('2091-06-11Z'), confirmationClose: new Date('2091-06-20Z'), policy: { reference: 'Synthetic test policy only', goodStandingHours: 5, probationHours: 3, participation: 'both_student_types', curriculum: 'major_requirements', prerequisites: 'completed_only' } });
            const listings = [];
            for (const course of courses) listings.push(await models.SummerCourseListing.create({ period: period._id, course: course._id, included: true }));
            f = { coord, users, students, term, courses, period, listings };
            return f;
        }
        const request = (i = 0, s = 0, body = { enrollmentIntent: true }, time = now) => S.studentAction(String(f.period._id), String(f.listings[i]._id), f.users[s], 'submit', body, () => time);
        const action = (name, i = 0, s = 0, body = {}, time = now) => S.studentAction(String(f.period._id), String(f.listings[i]._id), f.users[s], name, body, () => time);
        async function state(status) { f.period = await models.SummerRequestPeriod.findByIdAndUpdate(f.period._id, { status }, { returnDocument: 'after' }); }
        async function admin(name, body = {}, i = 0, time = review) { f.period = await models.SummerRequestPeriod.findById(f.period._id); return S.coordinatorAction(String(f.period._id), f.coord, name, { revision: f.period.revision, ...body }, String(f.listings[i]._id), () => time); }
        async function api(user, method, path, body) {
            const headers = { 'Content-Type': 'application/json' };
            if (user) headers.Authorization = `Bearer ${jwt.sign({ id: user._id, jti: randomUUID() }, process.env.JWT_SECRET)}`;
            const response = await fetch(base + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
            return { status: response.status, body: await response.json() };
        }
        const url = () => `/periods/${f.period._id}`;
        const count = () => models.SummerCourseRequest.countDocuments({ period: f.period._id });
        const confirmation = () => action('confirmation', 0, 0, { response: 'confirm', enrollmentIntent: true, acknowledgeProposal: true }, confirm);
        await t.test('database supports transactions', async () => { await S.assertTransactions(); });
        await t.test('unsupported topology fails before mutation without fallback', async () => {
            const original = mongoose.connection.db.admin;
            mongoose.connection.db.admin = () => ({ command: async () => ({ maxWireVersion: 25, logicalSessionTimeoutMinutes: 30 }) });
            try { await assert.rejects(S.assertTransactions(), /require MongoDB transactions/); }
            finally { mongoose.connection.db.admin = original; }
        });
        await t.test('missing uniqueness indexes fail before any feature writes', async () => {
            await fixture(); const original = models.SummerRequestAccount.collection.indexes;
            models.SummerRequestAccount.collection.indexes = async () => [];
            try { await assert.rejects(request(), /uniqueness indexes/); assert.equal(await count(), 0); }
            finally { models.SummerRequestAccount.collection.indexes = original; }
        });
        await t.test('eligible student submits and duplicate retries do not multiply records or activities', async () => {
            await fixture(); await request(); await request(); assert.equal(await count(), 1);
            assert.equal(await models.SummerRequestActivity.countDocuments({ period: f.period._id, action: 'submit' }), 1);
        });
        await t.test('concurrent duplicate submissions produce one authoritative request', async () => {
            await fixture(); const results = await Promise.allSettled(Array.from({ length: 5 }, () => request()));
            assert.ok(results.some(r => r.status === 'fulfilled')); assert.equal(await count(), 1);
        });
        await t.test('concurrent different courses cannot exceed a student credit limit', async () => {
            await fixture(); const results = await Promise.allSettled([request(0), request(1)]);
            assert.equal(results.filter(r => r.status === 'fulfilled').length, 1); assert.equal(await count(), 1);
        });
        await t.test('different students submit independently and contribute once each', async () => {
            await fixture(); await Promise.all([request(0, 0), request(0, 1), request(0, 2)]); assert.equal(await count(), 3);
            assert.equal(await models.SummerRequestAccount.countDocuments({ period: f.period._id }), 3);
            assert.equal((await models.SummerRequestPeriod.findById(f.period._id)).revision, 0);
        });
        await t.test('unauthorized listings are rejected', async () => { await fixture(); await models.SummerCourseListing.updateOne({ _id: f.listings[0]._id }, { included: false }); await assert.rejects(request(), /not authorized/); });
        await t.test('major restrictions are enforced', async () => { await fixture(); await models.Student.updateOne({ _id: f.students[0]._id }, { major: 'DMET' }); await assert.rejects(request(), /major curriculum/); });
        await t.test('completed courses are rejected without repetition authority', async () => {
            await fixture(); await models.AcademicRecord.create({ student: f.students[0]._id, course: f.courses[0]._id, term: f.term._id, status: 'completed' }); await assert.rejects(request(), /Completed courses/);
        });
        await t.test('missing prerequisites are rejected', async () => { await fixture(); await models.Course.updateOne({ _id: f.courses[0]._id }, { prerequisites: [f.courses[1]._id] }); await assert.rejects(request(), /prerequisite/); });
        await t.test('intent declaration is mandatory', async () => { await fixture(); await assert.rejects(request(0, 0, {}), /Declare/); });
        await t.test('credit limit is enforced sequentially', async () => { await fixture(); await request(); await assert.rejects(request(1), /credit-hour limit/); await request(2); assert.equal(await count(), 2); });
        await t.test('submission before opening is rejected', async () => { await fixture(); await assert.rejects(request(0, 0, { enrollmentIntent: true }, new Date('2091-05-01Z')), /not open/); });
        await t.test('submission at or after deadline is rejected', async () => { await fixture(); await assert.rejects(request(0, 0, { enrollmentIntent: true }, new Date('2091-06-10Z')), /not open/); });
        await t.test('a deadline reached during a transaction rolls back the request and audit', async () => {
            await fixture(); let calls = 0;
            await assert.rejects(S.studentAction(String(f.period._id), String(f.listings[0]._id), f.users[0], 'submit', { enrollmentIntent: true }, () => ++calls === 1 ? now : new Date('2091-06-10Z')), /not open/);
            assert.equal(await count(), 0); assert.equal(await models.SummerRequestActivity.countDocuments({ period: f.period._id }), 0);
        });
        await t.test('withdrawal frees credits and resubmission preserves history', async () => { await fixture(); await request(); await action('withdraw'); await request(1); assert.equal(await count(), 2); await action('withdraw', 1); await request(); assert.equal(await count(), 2); });
        await t.test('late withdrawal is rejected', async () => { await fixture(); await request(); await assert.rejects(action('withdraw', 0, 0, {}, confirm), /not open/); });
        await t.test('preferences reject duplicates and safely swap unique positions', async () => {
            await fixture(); await request(); await request(2);
            await assert.rejects(action('preferences', 0, 0, { order: [String(f.listings[0]._id), String(f.listings[0]._id)] }), /exactly once/);
            await action('preferences', 0, 0, { order: [String(f.listings[2]._id), String(f.listings[0]._id)] });
            const requests = await models.SummerCourseRequest.find({ period: f.period._id }).sort({ preference: 1 }); assert.equal(String(requests[0].listing), String(f.listings[2]._id));
        });
        await t.test('simultaneous preference updates retain unique positions', async () => {
            await fixture(); await request(); await request(2);
            const a = f.listings[0]._id.toString(), b = f.listings[2]._id.toString();
            await Promise.all([action('preferences', 0, 0, { order: [a, b] }), action('preferences', 0, 0, { order: [b, a] })]);
            const rows = await models.SummerCourseRequest.find({ period: f.period._id }).lean();
            assert.deepEqual(rows.map(r => r.preference).sort(), [1, 2]);
        });
        await t.test('confirmation before opening and after deadline fails', async () => { await fixture(); await request(); await state('CONFIRMATION_OPEN'); await assert.rejects(action('confirmation', 0, 0, { response: 'confirm' }, now), /not open/); await assert.rejects(action('confirmation', 0, 0, { response: 'confirm' }, review), /not open/); });
        await t.test('existing request confirms during confirmation and retries are idempotent', async () => { await fixture(); await request(); await state('CONFIRMATION_OPEN'); await confirmation(); await confirmation(); assert.equal((await models.SummerCourseRequest.findOne({ period: f.period._id })).status, 'Confirmed'); });
        await t.test('withdrawn requests cannot confirm', async () => { await fixture(); await request(); await action('withdraw'); await state('CONFIRMATION_OPEN'); await assert.rejects(confirmation(), /non-withdrawn/); });
        await t.test('new courses cannot be added in confirmation', async () => { await fixture(); await state('CONFIRMATION_OPEN'); await assert.rejects(request(0, 0, { enrollmentIntent: true }, confirm), /not open/); });
        await t.test('loss of eligibility is rejected at confirmation', async () => { await fixture(); await request(); await models.Student.updateOne({ _id: f.students[0]._id }, { major: 'DMET' }); await state('CONFIRMATION_OPEN'); await assert.rejects(confirmation(), /major curriculum/); });
        await t.test('another student cannot withdraw or confirm someone else’s request', async () => {
            await fixture(); await request(); await assert.rejects(action('withdraw', 0, 1), /not found/);
            await state('CONFIRMATION_OPEN'); await assert.rejects(action('confirmation', 0, 1, { response: 'decline' }, confirm), /existing/);
            assert.equal((await models.SummerCourseRequest.findOne({ period: f.period._id })).status, 'Requested');
        });
        await t.test('proposed overlapping schedules block second confirmation', async () => {
            await fixture(); await request(); await request(2);
            const proposal = { sessions: [{ day: 'Sunday', startTime: '08:15', endTime: '09:45' }] };
            await models.SummerCourseListing.updateMany({ period: f.period._id }, { proposal }); await state('CONFIRMATION_OPEN'); await confirmation();
            await assert.rejects(action('confirmation', 2, 0, { response: 'confirm', enrollmentIntent: true, acknowledgeProposal: true }, confirm), /overlaps/);
        });
        await t.test('confirmation also checks the existing assigned Summer timetable', async () => {
            await fixture(); await request();
            await models.SummerCourseListing.updateOne({ _id: f.listings[0]._id }, { proposal: { sessions: [{ day: 'Sunday', startTime: '08:15', endTime: '09:45' }] } });
            const offering = await models.CourseOffering.create({ course: f.courses[1]._id, term: f.term._id, slots: [{ type: 'lecture', groupNumber: '1', day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'H16', maximumCapacity: 10 }] });
            await models.Schedule.create({ student: f.students[0]._id, term: f.term._id, scheduleType: 'standard', createdBy: f.coord._id, courses: [{ course: f.courses[1]._id, offering: offering._id, selectedSlots: [offering.slots[0]._id] }] });
            await state('CONFIRMATION_OPEN'); await assert.rejects(confirmation(), /existing assigned Summer timetable/);
        });
        await t.test('demand excludes unconfirmed declined withdrawn and invalid students', async () => {
            await fixture(); await request(0, 0); await request(0, 1); await request(0, 2); await request(2, 0); await action('withdraw', 2);
            await state('CONFIRMATION_OPEN'); await confirmation(); await action('confirmation', 0, 1, { response: 'decline' }, confirm);
            let demand = await S.calculateDemand(f.period); let row = demand.courses.find(c => c.listingId === String(f.listings[0]._id));
            assert.equal(row.initial, 3); assert.equal(row.confirmed, 1); assert.equal(row.declined, 1); assert.equal(row.unconfirmed, 1); assert.deepEqual(row.preferenceDistribution, { 1: 1 });
            await models.Student.updateOne({ _id: f.students[0]._id }, { major: 'DMET' }); demand = await S.calculateDemand(f.period); row = demand.courses.find(c => c.listingId === String(f.listings[0]._id)); assert.equal(row.confirmed, 0); assert.equal(row.invalid, 1);
        });
        await t.test('demand ranks by confirmed students rather than initial submissions', async () => {
            await fixture(); await request(0, 0); await request(1, 1); await request(1, 2); await state('CONFIRMATION_OPEN');
            await action('confirmation', 1, 1, { response: 'confirm', enrollmentIntent: true, acknowledgeProposal: true }, confirm);
            const demand = await S.calculateDemand(f.period); assert.equal(demand.courses[0].listingId, String(f.listings[1]._id));
        });
        await t.test('student-facing API never exposes statistics or other identities', async () => {
            await fixture(); await request(0, 1); const res = await api(f.users[0], 'GET', `${url()}/me`); assert.equal(res.status, 200);
            const json = JSON.stringify(res.body); for (const key of ['preferenceDistribution', 'graduationEvidence', 'finalSnapshot', 'reviewSnapshot', 'initial', 'students']) assert.equal(json.includes(`"${key}"`), false);
            assert.equal(json.includes(String(f.students[1]._id)), false);
        });
        await t.test('foreign student identity fields are rejected', async () => { await fixture(); const res = await api(f.users[0], 'PUT', `${url()}/requests/${f.listings[0]._id}`, { studentId: String(f.students[1]._id), enrollmentIntent: true }); assert.equal(res.status, 400); assert.equal(await count(), 0); });
        await t.test('unauthenticated and unauthorized coordinator endpoints are blocked', async () => {
            await fixture(); assert.equal((await api(null, 'GET', '/periods')).status, 401);
            for (const path of [url(), `${url()}/demand`, `${url()}/activity`]) assert.equal((await api(f.users[0], 'GET', path)).status, 403);
            assert.equal((await api(f.users[0], 'POST', '/periods', { term: String(f.term._id) })).status, 403);
            assert.equal((await api(f.users[0], 'PATCH', `${url()}/listings/${f.listings[0]._id}`, { included: false })).status, 403);
        });
        await t.test('excessive authenticated mutation requests are rate limited', async () => {
            await fixture(); let response;
            for (let i = 0; i < 31; i++) response = await api(f.users[0], 'POST', `${url()}/requests/${f.listings[0]._id}/withdraw`, {});
            assert.equal(response.status, 429);
        });
        await t.test('draft view includes the entire catalog without writing candidates; selecting saves only the chosen row', async () => {
            await fixture(); await state('DRAFT');
            const extra = await models.Course.create({ code: 'WIN' + serial, name: 'Winter catalog course', creditHours: 3, majors: ['CSEN'], courseType: 'core', recommendedSemester: 3, offeringSeasons: ['Winter'] });
            const before = await models.SummerCourseListing.countDocuments({ period: f.period._id });
            const view = await S.coordinatorView(String(f.period._id), f.coord);
            assert.equal(view.listings.length, await models.Course.countDocuments());
            assert.equal(await models.SummerCourseListing.countDocuments({ period: f.period._id }), before);
            const row = view.listings.find(l => String(l.course._id) === String(extra._id)); assert.equal(row.included, false);
            const saved = await S.coordinatorAction(String(f.period._id), f.coord, 'listing', { revision: f.period.revision, included: true }, String(row._id), () => now);
            assert.equal(saved.listing.included, true); assert.equal(saved.period.revision, f.period.revision + 1);
            assert.equal(await models.SummerCourseListing.countDocuments({ period: f.period._id }), before + 1);
            await S.coordinatorAction(String(f.period._id), f.coord, 'listing', { revision: saved.period.revision, included: false }, String(saved.listing._id), () => now);
            assert.equal((await models.SummerCourseListing.findById(saved.listing._id)).included, false);
            assert.deepEqual((await models.Course.findById(extra._id)).offeringSeasons, ['Winter']);
            // Selecting this catalog course permits publication without altering catalog seasons.
            await S.coordinatorAction(String(f.period._id), f.coord, 'listing', { revision: saved.period.revision + 1, included: true }, String(saved.listing._id), () => now);
            await admin('transition', { status: 'REQUESTS_OPEN' }, 0, now);
            const student = await S.studentView(String(f.period._id), f.users[0]);
            assert.ok(student.courses.some(c => String(c.course._id) === String(extra._id) && c.eligibility.eligible));
        });
        await t.test('expired periods close automatically at the boundary, once, without closing future periods', async () => {
            await fixture();
            const lifecycle = require('../services/summerLifecycle');
            await lifecycle.closeExpiredPeriods({ clock: () => new Date('2091-06-09T23:59:59Z') });
            assert.equal((await models.SummerRequestPeriod.findById(f.period._id)).status, 'REQUESTS_OPEN');
            await Promise.all([lifecycle.closeExpiredPeriods({ clock: () => new Date('2091-06-10Z') }), lifecycle.closeExpiredPeriods({ clock: () => new Date('2091-06-10Z') })]);
            let p = await models.SummerRequestPeriod.findById(f.period._id); assert.equal(p.status, 'REQUESTS_CLOSED'); assert.equal(p.revision, 1);
            await lifecycle.closeExpiredPeriods({ clock: () => new Date('2091-06-11Z') });
            p = await models.SummerRequestPeriod.findById(f.period._id); assert.equal(p.revision, 1);
        });
        await t.test('date-only windows preserve separate selection and confirmation deadlines without a migration', async () => {
            await fixture(); await state('DRAFT');
            await admin('configure', { policyId: 'synthetic-only', requestStartDate: '2091-06-01', requestEndDate: '2091-06-10', confirmationStartDate: '2091-06-11', confirmationEndDate: '2091-06-20' });
            await admin('transition', { status: 'REQUESTS_OPEN' }, 0, now);
            await request(); let row = (await S.calculateDemand(f.period)).courses.find(c => c.listingId === String(f.listings[0]._id));
            assert.equal(row.confirmed, 0); assert.equal(row.unconfirmed, 1);
            await admin('transition', { status: 'REQUESTS_CLOSED' });
            await assert.rejects(admin('transition', { status: 'UNDER_REVIEW' }), /Invalid summer period transition/);
            await admin('transition', { status: 'CONFIRMATION_OPEN' }, 0, confirm); await confirmation();
            row = (await S.calculateDemand(f.period)).courses.find(c => c.listingId === String(f.listings[0]._id)); assert.equal(row.confirmed, 1);
            const view = await S.studentView(String(f.period._id), f.users[0]);
            assert.equal(view.student.major, 'CSEN'); assert.equal(view.student.studentId, f.students[0].studentId);
            assert.ok(view.period.confirmationClose); assert.equal(typeof view.courses[0].retake, 'boolean');
            const demand = await S.calculateDemand(f.period);
            assert.equal(demand.graduationUrgency, null);
            assert.match(demand.graduationUrgencyReason, /do not establish graduation delay/);
        });
        await t.test('coordinator generates catalog candidates and publishes authorized courses', async () => {
            await fixture(); await state('DRAFT'); await admin('generate'); await admin('transition', { status: 'REQUESTS_OPEN' }, 0, now);
            assert.equal((await models.SummerRequestPeriod.findById(f.period._id)).status, 'REQUESTS_OPEN');
        });
        await t.test('coordinator selects an approved profile but cannot override its academic rules', async () => {
            await fixture(); await state('DRAFT');
            await assert.rejects(admin('configure', { policy: { goodStandingHours: 999 } }), /approved policy selection/);
            await assert.rejects(admin('configure', { policyId: 'invented' }), /institution-approved/);
            await admin('configure', { policyId: 'synthetic-only', requestsOpen: '2091-06-01T00:00:00Z', requestsClose: '2091-06-10T00:00:00Z', confirmationOpen: '2091-06-11T00:00:00Z', confirmationClose: '2091-06-20T00:00:00Z' });
            assert.equal((await models.SummerRequestPeriod.findById(f.period._id)).policy.goodStandingHours, 5);
        });
        await t.test('empty institutional policy registry blocks publication', async () => {
            await fixture(); await state('DRAFT'); const previousFile = process.env.SUMMER_APPROVED_POLICIES_FILE;
            process.env.SUMMER_APPROVED_POLICIES_FILE = require('node:path').resolve(__dirname, '../config/summerPolicies.json');
            try { await assert.rejects(admin('transition', { status: 'REQUESTS_OPEN' }, 0, now), /institution-approved/); }
            finally { process.env.SUMMER_APPROVED_POLICIES_FILE = previousFile; }
        });
        await t.test('missing policy prevents publishing; invalid transitions and early closure fail', async () => {
            await fixture(); await assert.rejects(admin('transition', { status: 'FINALIZED' }), /Invalid/);
            await assert.rejects(admin('transition', { status: 'REQUESTS_CLOSED' }, 0, now), /cannot close/);
            await state('DRAFT'); await models.SummerRequestPeriod.updateOne({ _id: f.period._id }, { $unset: { 'policy.reference': 1 } }); await assert.rejects(admin('transition', { status: 'REQUESTS_OPEN' }, 0, now), /policy reference/);
        });
        await t.test('published policies listings and deadlines are locked', async () => {
            await fixture(); await assert.rejects(admin('configure', { requestsClose: new Date('2092-01-01Z') }), /locked/); await assert.rejects(admin('listing', { included: false }), /locked/);
            await state('CONFIRMATION_OPEN'); await assert.rejects(admin('listing', { proposal: {} }), /locked/);
        });
        await t.test('rejection requires a reason and finalization requires all decisions', async () => {
            await fixture(); await state('UNDER_REVIEW'); await assert.rejects(admin('decision', { decision: 'Rejected' }), /reason/);
            await admin('decision', { decision: 'Rejected', reason: 'Synthetic capacity constraint' });
            await assert.rejects(admin('transition', { status: 'FINALIZED' }), /Decide every/);
        });
        await t.test('final decisions preserve snapshots and transfer creates one unpublished draft', async () => {
            await fixture(); await request(); await state('CONFIRMATION_OPEN'); await confirmation(); await admin('transition', { status: 'UNDER_REVIEW' });
            for (let i = 0; i < 3; i++) await admin('decision', { decision: i ? 'Rejected' : 'Approved', reason: 'Synthetic resources' }, i);
            await admin('transition', { status: 'FINALIZED' }); await admin('transfer'); await admin('transfer');
            const offering = await models.CourseOffering.findOne({ course: f.courses[0]._id, term: f.term._id }); assert.equal(offering.isPublished, false);
            assert.equal(await models.CourseOffering.countDocuments({ course: f.courses[0]._id, term: f.term._id }), 1);
            const p = await models.SummerRequestPeriod.findById(f.period._id); assert.equal(p.finalSnapshot.decisions.length, 3); assert.equal(p.finalSnapshot.courses[0].confirmed, 1);
            await N.dispatch();
            const notes = await models.Notification.find({ recipient: f.users[0]._id, relatedEntityId: f.period._id }).lean();
            assert.ok(notes.some(n => /Approved/.test(n.message)));
            assert.equal(await models.Notification.countDocuments({ recipient: f.users[1]._id, relatedEntityId: f.period._id }), 0);
            await assert.rejects(admin('decision', { decision: 'Rejected', reason: 'Late change' }), /only available/);
        });
        await t.test('existing unpublished offering metadata is preserved and published offering is never overwritten', async () => {
            await fixture(); await state('FINALIZED'); await models.SummerCourseListing.updateOne({ _id: f.listings[0]._id }, { decision: 'Approved' });
            const offering = await models.CourseOffering.create({ course: f.courses[0]._id, term: f.term._id, instructors: [{ name: 'Existing teacher', email: 'teacher@test.invalid' }], eligibleMajors: ['CSEN'], eligibleSemesters: [3], isPublished: false, slots: [] });
            await admin('transfer'); assert.equal((await models.CourseOffering.findById(offering._id)).instructors[0].name, 'Existing teacher');
            await models.CourseOffering.updateOne({ _id: offering._id }, { isPublished: true }); await assert.rejects(admin('transfer'), /published offering/);
        });
        await t.test('notification delivery is idempotent across concurrent dispatch and reminders', async () => {
            await fixture(); await request(); await state('REQUESTS_CLOSED'); await admin('transition', { status: 'CONFIRMATION_OPEN' }, 0, confirm);
            await Promise.all([N.dispatch(), N.dispatch()]); await N.dispatch();
            assert.equal(await models.Notification.countDocuments({ recipient: f.users[0]._id, relatedEntityId: f.period._id }), 1);
            await Promise.all([N.runSummerNotifications({ now: new Date('2091-06-19T12:00Z') }), N.runSummerNotifications({ now: new Date('2091-06-19T12:00Z') })]);
            await N.dispatch(); assert.equal(await models.Notification.countDocuments({ recipient: f.users[0]._id, relatedEntityId: f.period._id }), 2);
            assert.equal(await models.Notification.countDocuments({ recipient: f.users[1]._id, relatedEntityId: f.period._id }), 0);
        });
        await t.test('persisted QA audience hides the period and blocks unrelated students without any runtime flag', async () => {
            await fixture();
            await models.SummerRequestPeriod.updateOne({ _id: f.period._id }, { qaAudience: { students: [f.users[0]._id, f.users[1]._id], coordinators: [f.coord._id] } });
            assert.equal((await api(f.users[2], 'GET', '/periods')).body.periods.some(p => String(p._id) === String(f.period._id)), false);
            assert.equal((await api(f.users[2], 'GET', `${url()}/me`)).status, 403);
            await assert.rejects(request(0, 2), /restricted/);
            await state('DRAFT'); await admin('transition', { status: 'REQUESTS_OPEN' }, 0, now);
            const events = await models.SummerNotificationEvent.find({ period: f.period._id }).lean();
            assert.equal(events.length, 2); assert.equal(events.some(e => String(e.recipient) === String(f.users[2]._id)), false);
            // Even a manually malformed outbox row cannot bypass dispatch scoping.
            await models.SummerNotificationEvent.create({ key: `bad:${f.period._id}`, period: f.period._id, recipient: f.users[2]._id, title: 'Must not send', message: 'Invalid recipient' });
            await N.dispatch(); assert.equal(await models.Notification.countDocuments({ recipient: f.users[2]._id, relatedEntityId: f.period._id }), 0);
        });
        await t.test('QA clock is coordinator-only and does not change production deadline validation', async () => {
            await fixture();
            await models.SummerRequestPeriod.updateOne({ _id: f.period._id }, { qaAudience: { students: f.users.map(u => u._id), coordinators: [f.coord._id] } });
            const fs = require('node:fs'), path = require('node:path');
            const file = path.resolve(__dirname, `../../.cache/summer-qa-${randomUUID()}.json`);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            const original = process.env.SUMMER_QA_CONFIG_FILE;
            const originalClock = process.env.SUMMER_QA_CLOCK_ENABLED;
            fs.writeFileSync(file, JSON.stringify({ mode: 'approved-development-qa', periodId: String(f.period._id), studentUsers: [...f.users.map(u => String(u._id)), String(new mongoose.Types.ObjectId()), String(new mongoose.Types.ObjectId())] }));
            try {
                assert.equal((await api(f.coord, 'POST', `${url()}/qa/clock`, { target: 'requestsOpen' })).status, 404);
                process.env.SUMMER_QA_CONFIG_FILE = file;
                process.env.SUMMER_QA_CLOCK_ENABLED = 'true';
                assert.equal((await api(f.users[0], 'POST', `${url()}/qa/clock`, { target: 'requestsClose' })).status, 403);
                const result = await api(f.coord, 'POST', `${url()}/qa/clock`, { target: 'requestsClose' }); assert.equal(result.status, 200);
                assert.equal((await models.SummerRequestPeriod.findById(f.period._id)).status, 'REQUESTS_OPEN');
                await assert.rejects(request(), /not open/);
                await admin('transition', { status: 'REQUESTS_CLOSED' });
                assert.equal((await models.SummerRequestPeriod.findById(f.period._id)).status, 'REQUESTS_CLOSED');
            } finally { if (original === undefined) delete process.env.SUMMER_QA_CONFIG_FILE; else process.env.SUMMER_QA_CONFIG_FILE = original;
                if (originalClock === undefined) delete process.env.SUMMER_QA_CLOCK_ENABLED; else process.env.SUMMER_QA_CLOCK_ENABLED = originalClock;
                fs.unlinkSync(file); }
        });
        await t.test('QA runtime guard blocks protected writes and unrelated notifications on an isolated connection', async () => {
            await fixture(); const isolated = new mongoose.Mongoose();
            await isolated.connect(uri, { dbName, autoCreate: false, autoIndex: false });
            try {
                require('../services/summerQaRuntimeGuard').install(isolated, { periodId: String(f.period._id), studentUsers: [String(f.users[0]._id)], termId: String(f.term._id), courseIds: f.courses.map(c => String(c._id)), originalOfferingIds: [] });
                const GuardUser = isolated.model('User', new isolated.Schema(models.User.schema.obj));
                const GuardCourse = isolated.model('Course', new isolated.Schema(models.Course.schema.obj));
                const GuardNotification = isolated.model('Notification', new isolated.Schema(models.Notification.schema.obj));
                const GuardListing = isolated.model('SummerCourseListing', new isolated.Schema(models.SummerCourseListing.schema.obj));
                await assert.rejects(GuardUser.updateOne({ _id: f.users[0]._id }, { fullName: 'Forbidden' }), /protected project records/);
                await assert.rejects(GuardCourse.updateOne({ _id: f.courses[0]._id }, { creditHours: 999 }), /protected project records/);
                await assert.rejects(GuardUser.insertMany([{ fullName: 'Forbidden' }]), /protected project records/);
                await assert.rejects(GuardNotification.insertMany([{ recipient: f.users[1]._id, type: 'summer_request_event', title: 'No', message: 'No', relatedEntityId: f.period._id }]), /protected project records/);
                await GuardNotification.insertMany([{ recipient: f.users[0]._id, type: 'summer_request_event', title: 'Allowed', message: 'Allowed', relatedEntityType: 'SummerRequestPeriod', relatedEntityId: f.period._id }]);
                assert.equal(await models.Notification.countDocuments({ recipient: f.users[0]._id, relatedEntityId: f.period._id }), 1);
                const listing = await GuardListing.findById(f.listings[0]._id);
                listing.proposal = { sessions: [{ day: 'Sunday', startTime: '08:15', endTime: '09:45' }] };
                await listing.save();
                assert.equal((await models.SummerCourseListing.findById(listing._id)).proposal.sessions.length, 1);
            } finally { await isolated.disconnect(); }
        });
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect(); await repl.stop();
        if (previous.secret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previous.secret;
        if (previous.summer === undefined) delete process.env.SUMMER_REQUESTS_ENABLED; else process.env.SUMMER_REQUESTS_ENABLED = previous.summer;
        if (previous.policies === undefined) delete process.env.SUMMER_APPROVED_POLICIES_FILE; else process.env.SUMMER_APPROVED_POLICIES_FILE = previous.policies;
    }
});
