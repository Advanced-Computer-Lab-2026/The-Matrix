// OFFLINE ONLY: reads the inspection JSON and writes review artifacts; no database driver.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve(__dirname, '../backend/package.json'));
const bcrypt = req('bcryptjs');
const P = require('../backend/services/summerRequestPolicy');
const snapshot = JSON.parse(fs.readFileSync(path.join(__dirname, 'summer-database-inspection.json')));
const existing = name => snapshot.collections[name].records;
const batch = 'SUMMERQA-20261207-v1';
const id = (collection, key) => crypto.createHash('sha256').update(`${batch}:${collection}:${key}`).digest('hex').slice(0, 24);
const inserts = {};
const put = (collection, key, fields) => { const record = { _id: id(collection, key), ...fields }; (inserts[collection] ||= []).push(record); return record; };
const originalCourses = existing('courses');
const findCourse = code => originalCourses.find(c => c.code === code);
const originalTerms = existing('academicterms');
const cleanTerm = originalTerms.find(t => t.academicYear === '2026/2027' && t.season === 'Summer');
const winter = originalTerms.find(t => t.academicYear === '2025/2026' && t.season === 'Winter');
const spring = originalTerms.find(t => t.academicYear === '2025/2026' && t.season === 'Spring');
const summer = originalTerms.find(t => t.academicYear === '2025/2026' && t.season === 'Summer');
const current = originalTerms.find(t => t.academicYear === '2026/2027' && t.season === 'Winter');
const password = `SummerQA!${crypto.randomBytes(9).toString('base64url')}`;
const hash = bcrypt.hashSync(password, 10);
const users = {};
for (const role of ['coordinator', 'administrator', 'advisor']) users[role] = put('users', role, {
    fullName: `[SUMMER QA] ${role}`, email: `summer.qa.${role}@guc.edu.eg`, password: hash, role,
    enrollmentStatus: 'active', isInAdvisingSystem: role === 'advisor'
});
const descriptions = [
    ['Amina', 'CSEN', 'advising', 'Good Academic Standing', 'Passed foundation; failed CSEN202; multiple requests and exact load'],
    ['Basil', 'CSEN', 'advising', 'Good Academic Standing', 'Confirmation and decline; shared demand'],
    ['Dalia', 'DMET', 'advising', 'Good Academic Standing', 'DMET personalization; CSEN-only courses excluded'],
    ['Fadi', 'CSEN', 'normal', 'Good Academic Standing', 'Normal student: blocked in advising-only clean period, allowed in showcase'],
    ['Hana', 'CSEN', 'advising', 'Good Academic Standing', 'Failed MATH103; missing prerequisite; low-demand course'],
    ['Kareem', 'CSEN', 'advising', 'Good Academic Standing', 'MATH103 currently in progress; conditional interest'],
    ['Laila', 'CSEN', 'advising', 'Good Academic Standing', 'COMM401 already passed; overlapping proposed electives'],
    ['Mira', 'CSEN', 'advising', 'Good Academic Standing', 'Near graduation: all existing CSEN non-electives except COMM401 and one elective slot outstanding'],
    ['Nader', 'CSEN', 'advising', 'Good Academic Standing', 'Failed COMM401; declined request'],
    ['Ola', 'CSEN', 'advising', 'Probation', 'Five-hour synthetic test limit; exact 2+3 and excessive 6-hour course'],
    ['Rami', 'DMET', 'advising', 'Good Academic Standing', 'Deliberately seeded stale CSEN-only confirmation; invalid-demand exclusion'],
    ['Salma', 'CSEN', 'advising', 'Good Academic Standing', 'Current prerequisite; controlled later synthetic result change to failed']
];
const students = [], accounts = [];
for (let i = 0; i < descriptions.length; i++) {
    const [name, major, type, standing, situation] = descriptions[i], key = `s${String(i + 1).padStart(2, '0')}`;
    const user = put('users', key, { fullName: `[SUMMER QA] ${name}`, email: `summer.qa.${key}@student.guc.edu.eg`, password: hash,
        role: `${type === 'normal' ? 'normal' : 'advising'}_student`, enrollmentStatus: 'active', isInAdvisingSystem: type === 'advising' });
    users[key] = user;
    const student = put('students', key, { user: user._id, studentId: `98-${73001 + i}`, studentType: type, faculty: 'MET', major,
        currentSemester: i === 7 ? 10 : 6, studyGroup: 1, gpa: standing === 'Probation' ? 3.8 : 2.4, academicStanding: standing,
        assignedAdvisor: type === 'advising' ? users.advisor._id : null, advisorHistory: [], advisingReasons: [], completedCreditHours: 0,
        walletBalance: 0, workflowStatus: type === 'advising' ? 'Not Started' : 'Awaiting Schedule Assignment', blockingStep: null,
        advisingRevision: 0, makeupSelectionRevision: 0 });
    students.push(student); accounts.push({ key, name: user.fullName, email: user.email, studentId: student.studentId, role: user.role, major, situation, password });
}
const testCourses = {};
for (const [code, hours, majors, prerequisite, name] of [
    ['SUMQA201', 2, ['CSEN', 'DMET'], null, 'Summer QA — shared elective'],
    ['SUMQA301', 3, ['CSEN'], null, 'Summer QA — CSEN elective'],
    ['SUMQA401', 4, ['DMET'], null, 'Summer QA — DMET elective'],
    ['SUMQA402', 4, ['CSEN'], 'MATH103', 'Summer QA — prerequisite and schedule-conflict elective'],
    ['SUMQA403', 3, ['CSEN', 'DMET'], 'CSEN102', 'Summer QA — foundation elective'],
    ['SUMQA499', 1, ['CSEN', 'DMET'], null, 'Summer QA — excluded catalog candidate'],
    ['SUMQA405', 2, ['CSEN', 'DMET'], null, 'Summer QA — zero-demand elective']
]) testCourses[code] = put('courses', code, { code, name, creditHours: hours, courseType: 'elective', faculty: 'engineering', majors,
    recommendedSemester: 6, offeringSeasons: ['Summer'], prerequisites: prerequisite ? [findCourse(prerequisite)._id] : [] });
const courses = [...originalCourses, ...Object.values(testCourses)];
const record = (s, code, status = 'completed') => {
    const course = courses.find(c => c.code === code);
    const term = status === 'current' ? current : course.offeringSeasons.includes('Winter') ? winter : course.offeringSeasons.includes('Spring') ? spring : summer;
    return put('academicrecords', `${s.studentId}:${code}`, { student: s._id, course: course._id, term: term._id,
        assessmentPeriod: 'Regular', status, grade: status === 'completed' ? 'C' : status === 'failed' ? 'F' : null,
        attemptNumber: 1, creditHoursEarned: status === 'completed' ? course.creditHours : 0 });
};
for (let i = 0; i < students.length; i++) {
    const s = students[i];
    if (i === 7) {
        for (const c of originalCourses.filter(c => c.majors.includes('CSEN') && c.courseType !== 'elective' && c.code !== 'COMM401')) record(s, c.code);
        for (const code of ['ELCT901', 'ELCT902', 'ELCT1001']) record(s, code);
    } else {
        record(s, 'CSEN102');
        record(s, 'MATH103', [5, 11].includes(i) ? 'current' : i === 4 ? 'failed' : 'completed');
        if (i === 0) record(s, 'CSEN202', 'failed');
        if (i === 6) record(s, 'COMM401');
        if (i === 8) record(s, 'COMM401', 'failed');
    }
    s.completedCreditHours = inserts.academicrecords.filter(r => r.student === s._id).reduce((sum, r) => sum + r.creditHoursEarned, 0);
}
const showcaseTerm = put('academicterms', 'showcase-summer', { academicYear: '2027/2028', season: 'Summer',
    termStart: '2028-07-01T00:00:00.000Z', termEnd: '2028-08-31T23:59:59.000Z', teachingStart: '2028-07-03T00:00:00.000Z', teachingEnd: '2028-08-20T23:59:59.000Z',
    advisingDeadline: '2028-06-25T00:00:00.000Z', swapDeadline: '2028-07-08T00:00:00.000Z', isActive: false });
const profiles = ['both_student_types', 'advising_only'].map(participation => ({ id: `summer-qa-${participation}`, reference: `${batch}: SYNTHETIC TEST ONLY — not university regulations`,
    goodStandingHours: 8, probationHours: 5, participation, curriculum: 'major_requirements', prerequisites: 'conditional_current' }));
const policy = index => Object.fromEntries(Object.entries(profiles[index]).filter(([key]) => key !== 'id'));
const clean = put('summerrequestperiods', 'clean', { term: cleanTerm._id, status: 'DRAFT', policy: policy(1), createdBy: users.coordinator._id, revision: 0,
    requestsOpen: '2026-12-07T08:05:00.000Z', requestsClose: '2026-12-07T09:00:00.000Z', confirmationOpen: '2026-12-07T09:05:00.000Z', confirmationClose: '2026-12-07T10:30:00.000Z' });
const showcase = put('summerrequestperiods', 'showcase', { term: showcaseTerm._id, status: 'CONFIRMATION_OPEN', policy: policy(0), createdBy: users.coordinator._id, revision: 0,
    requestsOpen: '2026-12-06T08:00:00.000Z', requestsClose: '2026-12-06T20:00:00.000Z', confirmationOpen: '2026-12-07T08:00:00.000Z', confirmationClose: '2026-12-07T10:30:00.000Z',
    publishedAt: '2026-12-06T08:00:00.000Z' });
const listings = {};
for (const c of [findCourse('COMM401'), ...Object.values(testCourses)]) {
    const proposal = ['SUMQA403', 'SUMQA405'].includes(c.code) ? { sessions: [] } : {
        start: '2028-07-03T00:00:00.000Z', end: '2028-08-20T00:00:00.000Z', fee: c.creditHours * 100, currency: 'EGP',
        sessions: [{ day: c.code === 'COMM401' ? 'Monday' : 'Sunday', startTime: c.code === 'SUMQA402' ? '09:00' : '08:15', endTime: c.code === 'SUMQA402' ? '10:00' : '09:45' }]
    };
    listings[c.code] = put('summercourselistings', c.code, { period: showcase._id, course: c._id, included: c.code !== 'SUMQA499', proposal, decision: 'Pending', offering: null });
}
const requestSpecs = [
    [1,'COMM401','Confirmed',1],[1,'SUMQA201','Requested',2],
    [2,'COMM401','Confirmed',1],[2,'SUMQA201','Declined',null],
    [3,'COMM401','Confirmed',1],[3,'SUMQA201','Withdrawn',null],
    [4,'COMM401','Confirmed',1],[4,'SUMQA201','Requested',2],
    [5,'SUMQA201','Confirmed',1],[5,'SUMQA403','Confirmed',2],
    [6,'COMM401','Requested',1],[6,'SUMQA201','Confirmed',2],
    [7,'SUMQA201','Confirmed',1],[7,'SUMQA402','Requested',2],
    [8,'COMM401','Confirmed',1],[8,'SUMQA201','Requested',2],
    [9,'COMM401','Declined',null],[9,'SUMQA301','Requested',1],
    [10,'SUMQA201','Confirmed',1],[10,'SUMQA301','Confirmed',2],
    [11,'SUMQA402','Confirmed',1],[11,'SUMQA401','Requested',2],
    [12,'COMM401','Requested',1]
];
for (const [n, code, status, preference] of requestSpecs) {
    const s = students[n - 1], l = listings[code];
    put('summercourserequests', `${n}:${code}`, { period: showcase._id, student: s._id, course: l.course, listing: l._id, status, preference,
        intentAt: '2026-12-06T10:00:00.000Z', firstSubmittedAt: '2026-12-06T10:00:00.000Z',
        ...(status === 'Confirmed' ? { confirmedAt: '2026-12-07T08:00:00.000Z' } : {}), eligibility: { syntheticFixture: true } });
    put('summerrequestactivities', `${n}:${code}`, { period: showcase._id, actor: users.coordinator._id, student: s._id, listing: l._id,
        action: 'qa_fixture_request', details: { batch, synthetic: true, seededStatus: status, scenario: n === 11 ? 'Deliberately stale confirmation for a now-ineligible major; not a claim of an actual performed academic edit.' : 'Prepared test state; not a real student action.' }, at: '2026-12-07T08:00:00.000Z' });
}
for (const s of students) {
    put('summerrequestaccounts', s.studentId, { period: showcase._id, student: s._id, revision: 1 });
    put('summernotificationevents', s.studentId, { key: `${showcase._id}:qa-confirmation:${s.user}`, period: showcase._id, recipient: s.user,
        title: '[SUMMER QA] Confirm your test summer requests', message: 'Synthetic test fixture only. Review your existing requests and confirm or decline before the test deadline.', deliveredAt: null });
}
for (const p of [clean, showcase]) put('summerrequestactivities', p._id, { period: p._id, actor: users.coordinator._id, action: 'qa_fixture_period', details: { batch, synthetic: true, preparedStatus: p.status }, at: '2026-12-07T08:00:00.000Z' });
put('courseofferings', 'preserve-unpublished', { course: testCourses.SUMQA301._id, term: cleanTerm._id, instructors: [{ name: '[SUMMER QA] Preserve this instructor', email: 'summer.qa.instructor@guc.edu.eg' }], eligibleMajors: ['CSEN'], eligibleSemesters: [6, 10], isPublished: false, slots: [] });
put('graduationplans', 'near-graduate', { student: students[7]._id, advisor: users.advisor._id, status: 'Accepted', submittedAt: '2026-12-06T09:00:00.000Z', acceptedAt: '2026-12-06T09:10:00.000Z',
    plannedTerms: [{ _id: id('graduationplans', 'term'), season: 'Summer', academicYear: '2026/2027', courses: [findCourse('COMM401')._id, testCourses.SUMQA201._id] }], exitExamRequest: null,
    decisionHistory: [{ _id: id('graduationplans', 'decision'), decision: 'Accepted', coordinator: users.coordinator._id, responseNote: 'SYNTHETIC QA planning evidence, not a real graduation certification.', decidedAt: '2026-12-06T09:10:00.000Z' }] });
const used = new Set(Object.values(snapshot.collections).flatMap(c => c.records.map(r => r._id)));
for (const [name, rows] of Object.entries(inserts)) for (const row of rows) {
    if (used.has(row._id)) throw new Error(`ID collision in ${name}`); used.add(row._id);
}
for (const row of inserts.users) if (existing('users').some(u => u.email === row.email)) throw new Error('Email collision');
for (const row of students) if (existing('students').some(s => s.studentId === row.studentId)) throw new Error('Student ID collision');
for (const row of Object.values(testCourses)) if (originalCourses.some(c => c.code === row.code)) throw new Error('Course collision');
if (originalTerms.some(t => t.academicYear === showcaseTerm.academicYear && t.season === 'Summer')) throw new Error('Term collision');
const populatedRecords = student => inserts.academicrecords.filter(r => r.student === student._id).map(r => ({ ...r, course: courses.find(c => c._id === r.course), term: originalTerms.find(t => t._id === r.term) }));
const context = (student, term) => ({ student, user: inserts.users.find(u => u._id === student.user), records: populatedRecords(student), courses, terms: [...originalTerms, showcaseTerm], term });
for (const account of accounts) {
    const student = students.find(s => s.studentId === account.studentId);
    const outcomes = [findCourse('COMM401'), ...Object.values(testCourses)].map(course => ({ code: course.code, ...P.eligibility({ ...context(student, showcaseTerm), course, policy: showcase.policy }) }));
    account.eligible = outcomes.filter(o => o.eligible && o.code !== 'SUMQA499').map(o => `${o.code}${o.conditional ? ' (conditional)' : ''}`);
    account.ineligible = outcomes.filter(o => !o.eligible).map(o => `${o.code}: ${o.reasons.join(' ')}`);
    account.ineligible.push('SUMQA499: excluded by coordinator');
    account.limit = student.academicStanding === 'Probation' ? 5 : 8;
    account.cleanParticipation = student.studentType === 'normal' ? 'Blocked by synthetic advising-only profile' : 'Allowed';
}
const expectedDemand = Object.entries(listings).filter(([, l]) => l.included).map(([code, l]) => {
    const rows = inserts.summercourserequests.filter(r => r.listing === l._id);
    const counts = { initial: rows.length, confirmed: 0, withdrawn: 0, declined: 0, unconfirmed: 0, invalid: 0 };
    for (const r of rows) {
        const student = students.find(s => s._id === r.student);
        const e = P.eligibility({ ...context(student, showcaseTerm), course: courses.find(c => c._id === r.course), policy: showcase.policy, final: true });
        const bucket = r.status === 'Withdrawn' ? 'withdrawn' : r.status === 'Declined' ? 'declined' : !e.eligible ? 'invalid' : r.status === 'Confirmed' ? 'confirmed' : 'unconfirmed'; counts[bucket]++;
    }
    return { code, ...counts };
}).sort((a,b) => b.confirmed-a.confirmed || a.code.localeCompare(b.code));
const lossRecord = inserts.academicrecords.find(r => r.student === students[11]._id && r.course === findCourse('MATH103')._id);
const manifest = { batch, status: 'PROPOSED ONLY — NOT APPLIED', target: snapshot.target, inspectionAt: snapshot.inspectedAt,
    plannedSeedAt: '2026-12-07T08:00:00.000Z', existingRecordUpdates: [], inserts, counts: Object.fromEntries(Object.entries(inserts).map(([k,v]) => [k,v.length])),
    profiles, accounts, expectedDemand,
    futureUpdates: [{ collection: 'academicrecords', _id: lossRecord._id, when: 'Only after Salma submits a conditional clean-period request; separate approved step', before: { status: 'current', grade: null, creditHoursEarned: 0 }, after: { status: 'failed', grade: 'F', creditHoursEarned: 0 } }],
    reused: { cleanTerm: cleanTerm._id, prerequisiteCourses: [findCourse('MATH103')._id, findCourse('CSEN102')._id], historyTerms: [winter._id,spring._id,summer._id,current._id], publishedOffering: existing('courseofferings').find(o => o.course === findCourse('COMM401')._id && o.term === cleanTerm._id)?._id },
    requiredNewCollections: ['summerrequestperiods','summercourselistings','summercourserequests','summerrequestaccounts','summerrequestactivities','summernotificationevents'],
    runtimeAudience: { periods: [clean._id, showcase._id], users: inserts.users.map(u => u._id), students: students.map(s => s._id) } };
fs.writeFileSync(path.join(__dirname,'summer-qa-proposed-manifest.json'),JSON.stringify(manifest,null,2));
fs.writeFileSync(path.join(__dirname,'summer-qa-proposed-policies.json'),JSON.stringify({policies:profiles},null,2));
const cell = x => `"${String(x ?? '').replaceAll('"','""')}"`;
const csv = [['Collection','Operation','Existing ID','Proposed ID','Previous values','Exact proposed fields','Reason','Coverage','Impact','Reversible'].map(cell).join(',')];
for (const [name,rows] of Object.entries(inserts)) for (const row of rows) csv.push([name,'insert','',row._id,'absent',JSON.stringify(row),`Dedicated ${batch} synthetic fixture`,name.startsWith('summer')?'US-01–29 as applicable':'Academic/identity/offering/plan dependencies','New records only; catalog and staff lists gain clearly labeled test entries','Yes: ownership-checked targeted rollback'].map(cell).join(','));
csv.push(['academicrecords','future conditional update',lossRecord._id,lossRecord._id,JSON.stringify(manifest.futureUpdates[0].before),JSON.stringify(manifest.futureUpdates[0].after),'Simulate loss of a current prerequisite for the new synthetic Salma account','US-11,15,22,23','Only a newly proposed synthetic record; never an existing student record','Yes: restore before values only if after values still match'].map(cell).join(','));
fs.writeFileSync(path.join(__dirname,'summer-qa-exact-operations.csv'),csv.join('\n'));
const lines = ['# Proposed summer QA accounts — NOT CREATED','',`All accounts below are newly proposed synthetic accounts. Shared test-only password: \`${password}\`. Never reuse outside the approved test target. No existing passwords were read or changed.`, '', '| Account | Login / student ID | Role / major | Situation | Eligible showcase courses | Ineligible / reasons | Credit limit | Clean-period behavior |', '|---|---|---|---|---|---|---|---|'];
for (const a of accounts) lines.push(`| ${a.name} | ${a.email}<br>${a.studentId} | ${a.role} / ${a.major} | ${a.situation} | ${a.eligible.join(', ')} | ${a.ineligible.join('<br>')} | ${a.limit} synthetic hours | ${a.cleanParticipation} |`);
for (const role of ['coordinator','administrator','advisor']) lines.push(`| ${users[role].fullName} | ${users[role].email} | ${role} | Dedicated synthetic staff account | N/A | No student actions | N/A | ${role === 'coordinator' ? 'Prepare, publish, review and decide' : role === 'administrator' ? 'Complete and publish offering drafts' : 'Own the synthetic accepted graduation plan'} |`);
lines.push('', 'SUMQA courses are synthetic catalog electives. Eligibility above is calculated offline with the existing feature policy helper, not verified through a live frontend. Conditional courses cannot contribute to final demand without recorded prerequisite completion. All limits/profiles are synthetic test values, not university regulations.');
fs.writeFileSync(path.join(__dirname,'summer-qa-account-matrix.md'),lines.join('\n'));
console.log(JSON.stringify({counts:manifest.counts,totalInserts:Object.values(manifest.counts).reduce((a,b)=>a+b,0),existingUpdates:0,expectedDemand,nearGraduateCompletedHours:students[7].completedCreditHours},null,2));
