// Requires the running app and dedicated 99-99580 test student in matrix_member5_test.
// Restores the schedule, academic term and activity history when finished.
const path = require('node:path');
const { createRequire } = require('node:module');
const backend = path.resolve(__dirname, '..');
const req = createRequire(path.join(backend, 'package.json'));
req('dotenv').config({ path: path.join(backend, '.env'), quiet: true });
const mongoose = req('mongoose');
const assert = require('node:assert/strict');
const base = process.env.MEMBER5_TEST_API || 'http://localhost:5173/api';
let passed = 0;
const pass = message => { console.log('PASS ' + message); passed++; };
async function request(url, token, body, method) {
    const response = await fetch(base + url, {
        method: method || (body ? 'PATCH' : 'GET'),
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30000)
    });
    return { status: response.status, data: await response.json() };
}
async function login(email) {
    const response = await request('/auth/login', null, { email, password: 'Password123!' }, 'POST');
    assert.equal(response.status, 200); return response.data.token;
}
(async () => {
    assert.equal(process.env.MONGO_URI.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)(?:\?|$)/)?.[1], 'matrix_member5_test');
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
    const db = mongoose.connection;
    const students = db.collection('students'), schedules = db.collection('schedules'), terms = db.collection('academicterms'), activities = db.collection('scheduleactivities'), offerings = db.collection('courseofferings');
    const student = await students.findOne({ studentId: '99-99580' }); assert.ok(student);
    const term = await terms.findOne({ isActive: true });
    const original = await schedules.findOne({ student: student._id, term: term._id });
    assert.equal(original.status, 'Processed', 'Process the dedicated test schedule before running this test');
    const offering = await offerings.findOne({ _id: original.courses[0].offering });
    const history = await activities.find({ schedule: original._id }).toArray();
    const originalIds = new Set(history.map(record => String(record._id)));
    const advisor = await login('ahmed.hassan@guc.edu.eg'), coord = await login('mariam.abdelrahman@guc.edu.eg'), admin = await login('omar.elsherif@guc.edu.eg'), owner = await login('member5.review@student.guc.edu.eg');
    const prefix = '/student-schedules/99-99580';
    const reopen = (token = advisor, ...reasons) => request(prefix + '/status', token, { status: 'Reopened', reason: reasons.length ? reasons[0] : '  Correct lecture assignment.  ' });
    async function reset() {
        await schedules.replaceOne({ _id: original._id }, original);
        for (const record of await activities.find({ schedule: original._id }).toArray()) {
            if (!originalIds.has(String(record._id))) await activities.deleteOne({ _id: record._id });
        }
    }
    try {
        await terms.updateOne({ _id: term._id }, { $set: { advisingDeadline: new Date(Date.now() + 86400000) } });
        assert.equal((await reopen(null)).status, 401);
        assert.equal((await reopen(owner)).status, 403);
        assert.equal((await reopen(admin)).status, 403);
        pass('Only Advisor or Coordinator may reopen');
        for (const reason of [undefined, null, '', '   ', 42, 'x'.repeat(2001)]) assert.equal((await reopen(advisor, reason)).status, 400);
        assert.deepEqual(await schedules.findOne({ _id: original._id }), original);
        assert.deepEqual(await activities.find({ schedule: original._id }).toArray(), history);
        pass('Missing, whitespace, invalid and oversized reasons rejected without writes');
        await terms.updateOne({ _id: term._id }, { $set: { advisingDeadline: new Date(Date.now() - 1000) } });
        assert.equal((await reopen()).status, 403);
        await terms.updateOne({ _id: term._id }, { $set: { advisingDeadline: new Date(Date.now() + 86400000) } });
        pass('Advising deadline enforced');
        for (const status of ['Draft', 'Ready for Student Review', 'Ready to Process']) {
            await schedules.updateOne({ _id: original._id }, { $set: { status } }); assert.equal((await reopen()).status, 409);
        }
        await reset(); pass('Only Processed schedules can be reopened');
        assert.equal((await reopen()).status, 200);
        const draft = await schedules.findOne({ _id: original._id });
        assert.equal(draft.status, 'Draft'); assert.equal(draft.processedAt, null); assert.equal(draft.version, original.version + 1);
        assert.deepEqual(draft.courses, original.courses);
        assert.deepEqual(await offerings.findOne({ _id: offering._id }), offering);
        pass('Reopening returns Draft, clears finalization date, advances version and preserves courses/seats');
        const newHistory = (await activities.find({ schedule: original._id }).toArray()).filter(record => !originalIds.has(String(record._id)));
        assert.equal(newHistory.length, 1); assert.equal(newHistory[0].action, 'Reopened');
        assert.equal(newHistory[0].reopeningReason, 'Correct lecture assignment.'); assert.equal(newHistory[0].scheduleVersion, draft.version);
        assert.equal(String(newHistory[0].student), String(student._id)); assert.equal(newHistory[0].staffRole, 'advisor');
        pass('Activity records the trimmed reason, staff identity and schedule version');
        assert.equal((await request(prefix, owner)).status, 403);
        const download = await fetch(base + prefix + '/download', { headers: { Authorization: 'Bearer ' + owner } });
        assert.equal(download.status, 403); pass('Student schedule and PDF are hidden while reopened Draft');
        assert.equal((await request(prefix, advisor)).status, 200); pass('Staff can still view the reopened draft');
        assert.equal((await reopen()).status, 409); assert.equal(await activities.countDocuments({ schedule: original._id }), history.length + 1);
        pass('Repeated reopening cannot add a duplicate history entry');
        const slotIds = original.courses[0].selectedSlots.map(String);
        assert.equal((await request(prefix + '/courses/M5REVIEW80/slots', advisor, { selectedSlots: slotIds }, 'PUT')).status, 200);
        assert.deepEqual(await offerings.findOne({ _id: offering._id }), offering); pass('Draft becomes editable without reserving existing seats again');
        assert.equal((await request(prefix + '/status', advisor, { status: 'Ready for Student Review' })).status, 200);
        assert.equal((await request(prefix, owner)).status, 200); pass('Validated review-ready transition restores student visibility');
        const stillPrivate = await fetch(base + prefix + '/download', { headers: { Authorization: 'Bearer ' + owner } }); assert.equal(stillPrivate.status, 403);
        pass('PDF remains blocked until the schedule is processed again');
        await reset(); assert.equal((await reopen(coord, 'Coordinator correction')).status, 200); pass('Coordinator can reopen with a reason');
        await reset(); const race = await Promise.all([reopen(advisor), reopen(coord)]);
        assert.deepEqual(race.map(result => result.status).sort(), [200, 409]); assert.equal(await activities.countDocuments({ schedule: original._id }), history.length + 1);
        pass('Concurrent reopening succeeds exactly once');
    } finally {
        await reset(); await terms.replaceOne({ _id: term._id }, term);
        assert.deepEqual(await schedules.findOne({ _id: original._id }), original);
        assert.deepEqual(await activities.find({ schedule: original._id }).toArray(), history);
        assert.deepEqual(await offerings.findOne({ _id: offering._id }), offering);
        assert.deepEqual(await terms.findOne({ _id: term._id }), term);
        console.log('PASS Original schedule, seats, term and history restored');
    }
    console.log('TOTAL ' + passed + ' checks passed');
})().catch(error => { console.error('FAIL ' + error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
