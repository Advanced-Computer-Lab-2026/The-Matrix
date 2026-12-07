// Boots the actual server.js in a child process against an owned, isolated DB.
// Never runs setup/seed scripts or connects to the shared database.
const test = require('node:test');
const assert = require('node:assert/strict');
test('Normal server startup exposes Summer with real time and persisted audience protection', {
    skip: process.env.MATRIX_SUMMER_STARTUP_DB_TEST !== '1', timeout: 120000
}, async t => {
    const { MongoMemoryReplSet } = require('mongodb-memory-server');
    const mongoose = require('mongoose'), path = require('node:path'), net = require('node:net');
    const { spawn } = require('node:child_process'), { randomUUID } = require('node:crypto'), jwt = require('jsonwebtoken');
    const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { downloadDir: path.resolve(__dirname, '../../.cache/mongodb') } });
    const dbName = `standard_startup_${randomUUID().replaceAll('-','')}`, uri = repl.getUri(dbName);
    assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/); assert.ok(uri.includes(dbName));
    let child;
    try {
        await mongoose.connect(uri, { autoCreate: false, autoIndex: false });
        const models = {};
        for (const name of ['User','Student','Course','AcademicTerm','AcademicRecord','CourseOffering','Schedule','GraduationPlan','Notification','RevokedToken','SummerRequestPeriod','SummerCourseListing','SummerCourseRequest','SummerRequestAccount','SummerRequestActivity','SummerNotificationEvent']) {
            const M = require(`../models/${name}`); models[name] = M; await M.createCollection(); await M.createIndexes();
        }
        const user = async (label, role) => models.User.create({ fullName: label, email: `${label}@${role.includes('student')?'student.':''}guc.edu.eg`, password: 'unused-synthetic-hash', role, enrollmentStatus: 'active' });
        const coordinator = await user('startup-coordinator','coordinator'), selected = await user('startup-selected','advising_student'), outside = await user('startup-outside','normal_student');
        const student = await models.Student.create({ user: selected._id, studentId: '98-99901', studentType: 'advising', major: 'CSEN', currentSemester: 3, studyGroup: 1, gpa: 2, academicStanding: 'Good Academic Standing', workflowStatus: 'Not Started' });
        const term = await models.AcademicTerm.create({ season: 'Summer', academicYear: '2090/2091', termStart: '2091-07-01Z', termEnd: '2091-09-01Z', teachingStart: '2091-07-02Z', teachingEnd: '2091-08-31Z', advisingDeadline: '2091-06-25Z', swapDeadline: '2091-07-05Z' });
        const periodId = new mongoose.Types.ObjectId('55943345cace08ba17d9c028');
        await models.SummerRequestPeriod.create({ _id: periodId, term: term._id, createdBy: coordinator._id, status: 'DRAFT', qaAudience: {
            students: [selected._id, ...Array.from({ length: 4 }, () => new mongoose.Types.ObjectId())], coordinators: [coordinator._id]
        } });
        await models.Course.create({ code: 'STARTUP101', name: 'Isolated startup course', creditHours: 4, courseType: 'core', majors: ['CSEN'], recommendedSemester: 3, offeringSeasons: ['Summer'] });
        const beforeStudent = JSON.stringify(await models.Student.findById(student._id).lean());
        const port = await new Promise(resolve => { const socket = net.createServer(); socket.listen(0,'127.0.0.1', () => { const p = socket.address().port; socket.close(() => resolve(p)); }); });
        const secret = randomUUID();
        const env = { ...process.env, MONGO_URI: uri, PORT: String(port), JWT_SECRET: secret, APPLICATION_PROTECTED_TESTING: 'true', SCHEDULED_JOBS_DISABLED: 'true' };
        for (const key of ['SUMMER_REQUESTS_ENABLED','SUMMER_APPROVED_POLICIES_FILE','SUMMER_QA_CONFIG_FILE','SUMMER_QA_CLOCK_ENABLED']) delete env[key];
        child = spawn(process.execPath, ['server.js'], { cwd: path.resolve(__dirname, '..'), env, stdio: ['ignore','pipe','pipe'], windowsHide: true });
        let output = ''; child.stdout.on('data', c => { output += c; }); child.stderr.on('data', c => { output += c; });
        const base = `http://127.0.0.1:${port}`;
        let ready = false;
        for (let i=0;i<100;i++) {
            if (child.exitCode !== null) throw new Error(`Normal isolated startup exited: ${output}`);
            try { ready = (await fetch(base)).ok; } catch {}
            if (ready && output.includes('MongoDB connected successfully')) break;
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        assert.ok(ready, 'normal server did not become ready');
        async function api(actor, method, suffix, body) {
            const headers = { 'Content-Type':'application/json' };
            if (actor) headers.Authorization = `Bearer ${jwt.sign({ id: actor._id, jti: randomUUID() }, secret)}`;
            const r = await fetch(`${base}/api${suffix}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
            return { status: r.status, body: await r.json() };
        }
        const prefix = `/summer-requests/periods/${periodId}`;
        const view = async () => (await api(coordinator,'GET',prefix)).body;
        async function change(method, suffix, body = {}) { const current = await view(); const result = await api(coordinator,method,prefix+suffix,{ ...body, revision: current.period.revision }); assert.equal(result.status,200,JSON.stringify(result.body)); return result.body; }
        await t.test('normal backend started and Summer routes require authentication', async () => assert.equal((await api(null,'GET','/summer-requests/periods')).status,401));
        let profile;
        await t.test('coordinator selects the approved temporary 10/6 policy through normal routes', async () => {
            const response = await api(coordinator,'GET','/summer-requests/policies'); assert.equal(response.status,200);
            profile = response.body.policies[0]; assert.equal(profile.goodStandingHours,10); assert.equal(profile.probationHours,6); assert.match(profile.reference,/TEMPORARY QA ONLY/);
        });
        await t.test('coordinator reads the prepared Draft ID without clock controls', async () => { const data=await view(); assert.equal(data.period._id,String(periodId)); assert.equal(data.period.status,'DRAFT'); assert.equal(data.period.qaClock,undefined); });
        await t.test('normal operation rejects QA clock endpoints', async () => assert.equal((await api(coordinator,'POST',prefix+'/qa/clock',{target:'requestsOpen'})).status,404));
        await t.test('real-time configuration, candidate generation and publication work', async () => {
            const now=Date.now();
            await change('PATCH','',{policyId:profile.id,requestsOpen:new Date(now-60000).toISOString(),requestsClose:new Date(now+3600000).toISOString(),confirmationOpen:new Date(now+7200000).toISOString(),confirmationClose:new Date(now+10800000).toISOString()});
            await change('POST','/generate-candidates'); const listing=(await view()).listings[0];
            await change('PATCH',`/listings/${listing._id}`,{included:true}); await change('POST','/transitions',{status:'REQUESTS_OPEN'});
        });
        await t.test('only the selected student can view and request the published course', async () => {
            const own=await api(selected,'GET',prefix+'/me'); assert.equal(own.status,200); assert.equal(own.body.courses[0].eligibility.eligible,true);
            assert.equal((await api(outside,'GET',prefix+'/me')).status,403);
            assert.equal((await api(outside,'GET','/summer-requests/periods')).body.periods.length,0);
            const listing=own.body.courses[0]._id;
            for(let i=0;i<2;i++) assert.equal((await api(selected,'PUT',`${prefix}/requests/${listing}`,{enrollmentIntent:true})).status,200);
            assert.equal(await models.SummerCourseRequest.countDocuments({period:periodId}),1);
        });
        await t.test('existing profile authentication works and student records stay unchanged', async () => {
            assert.equal((await api(selected,'GET','/profile/me')).status,200);
            assert.equal(JSON.stringify(await models.Student.findById(student._id).lean()),beforeStudent);
        });
        await t.test('normal startup notifications retain the persisted five-student audience', async () => {
            const events=await models.SummerNotificationEvent.find({period:periodId}).lean();
            assert.equal(events.some(e=>String(e.recipient)===String(outside._id)),false);
            assert.ok(events.every(e=>[String(selected._id)].includes(String(e.recipient))));
        });
    } finally {
        if(child && child.exitCode===null) { const stopped=new Promise(resolve=>child.once('exit',resolve));child.kill();await stopped; }
        await mongoose.disconnect(); await repl.stop();
    }
});
