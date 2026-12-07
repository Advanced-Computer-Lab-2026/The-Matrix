// The revised, specifically approved operation. Never imports server/models on a connection.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { MongoClient, ObjectId, BSON } = require('mongodb');
const root = path.resolve(__dirname, '../..');
const backupFile = path.join(root, 'output/summer-qa-approved-backup.json');
const resultFile = path.join(root, 'output/summer-qa-preparation-result.json');
const periodId = new ObjectId(crypto.createHash('sha256').update('approved-reused-summer-qa-20261207').digest('hex').slice(0, 24));
const courseIds = { CSEN202: '6ac0221da070c4df2c1c2e2f', MATH401: '6ac0221da070c4df2c1c2e37', CSEN403: '6ac0221da070c4df2c1c2e38', CSEN603: '6ac0221da070c4df2c1c2e48', DMET601: '6ac0221da070c4df2c1c2e4a' };
const termId = new ObjectId('6ac0221da070c4df2c1c2e89');
const models = ['SummerRequestPeriod','SummerCourseListing','SummerCourseRequest','SummerRequestAccount','SummerRequestActivity','SummerNotificationEvent'];
const serialize = value => BSON.EJSON.stringify(value, { relaxed: false });
const hash = value => crypto.createHash('sha256').update(serialize(value)).digest('hex');
async function inventory(db) {
    const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name);
    const result = {};
    for (const name of names.filter(n => n !== 'courses' && !n.startsWith('summer')).sort()) {
        const docs = await db.collection(name).find().sort({ _id: 1 }).toArray();
        const indexes = await db.collection(name).listIndexes().toArray();
        result[name] = { count: docs.length, sha256: hash(docs), indexes: hash(indexes) };
    }
    return result;
}
async function main() {
    const mode = process.argv[2];
    if (!['--inspect','--apply','--verify','--rollback-preparation'].includes(mode)) throw new Error('Use --inspect, --apply, --verify or --rollback-preparation.');
    const env = require('dotenv').parse(fs.readFileSync(path.join(root, 'backend/.env')));
    const client = new MongoClient(env.MONGO_URI, { retryWrites: false, serverSelectionTimeoutMS: 15000, appName: 'ExplicitlyApprovedReusedSummerQa' });
    try {
        await client.connect(); const db = client.db(); const hello = await db.admin().command({ hello: 1 });
        const reviewed = JSON.parse(fs.readFileSync(path.join(root, 'output/summer-database-inspection.json'))).target;
        if (db.databaseName !== 'test' || db.databaseName !== reviewed.database || hello.setName !== reviewed.replicaSet || !hello.logicalSessionTimeoutMinutes) throw new Error('STOP: target differs from the reviewed development/test database.');
        const students = await db.collection('students').find({ studentId: { $in: ['61-10001','61-10002','61-10003','61-10004','61-10005'] } }).sort({ studentId: 1 }).toArray();
        const expectedEmails = ['fares.abdelgawad','hana.abdelhalim','abdullah.reda','amr.obaia','eman.abdelbary'].map(s => `${s}@student.guc.edu.eg`);
        if (students.length !== 5) throw new Error('STOP: selected fixture students differ.');
        for (let i = 0; i < students.length; i++) if (!await db.collection('users').findOne({ _id: students[i].user, email: expectedEmails[i], role: 'advising_student', enrollmentStatus: 'active' }, { projection: { _id: 1 } })) throw new Error('STOP: fixture identity mismatch.');
        const coordinator = await db.collection('users').findOne({ email: 'mariam.abdelrahman@guc.edu.eg', role: 'coordinator', enrollmentStatus: 'active' }, { projection: { _id: 1 } });
        const administrator = await db.collection('users').findOne({ email: 'omar.elsherif@guc.edu.eg', role: 'administrator', enrollmentStatus: 'active' }, { projection: { _id: 1 } });
        const term = await db.collection('academicterms').findOne({ _id: termId, season: 'Summer', academicYear: '2026/2027', isActive: false });
        if (!coordinator || !administrator || !term) throw new Error('STOP: reviewed staff/term mismatch.');
        const originals = await db.collection('courses').find({ _id: { $in: Object.values(courseIds).map(s => new ObjectId(s)) } }).sort({ code: 1 }).toArray();
        const allCourses = await db.collection('courses').find().sort({ _id: 1 }).toArray();
        const existingPeriod = await db.collection('summerrequestperiods').findOne({ term: termId });
        console.log(JSON.stringify({ verifiedReviewedTarget: { database: db.databaseName, replicaSet: hello.setName }, mode, periodId: String(periodId), courses: originals.map(c => ({ code: c.code, offeringSeasons: c.offeringSeasons })), existingPeriod: existingPeriod ? { _id: existingPeriod._id, status: existingPeriod.status } : null }));
        if (mode === '--inspect') return;
        if (mode === '--verify') {
            const backup = BSON.EJSON.parse(fs.readFileSync(backupFile, 'utf8'));
            const after = await inventory(db);
            const differences = [...new Set([...Object.keys(after), ...Object.keys(backup.protectedInventory)])].filter(name => hash(after[name] || null) !== hash(backup.protectedInventory[name] || null)).map(name => ({ collection: name, before: backup.protectedInventory[name], after: after[name] }));
            if (differences.length) {
                fs.writeFileSync(path.join(root, 'output/summer-qa-protected-differences.json'), JSON.stringify(differences, null, 2));
                console.log(JSON.stringify({ protectedDifferences: differences }));
                if (differences.some(d => !['probationwarnings','studenttermstandings'].includes(d.collection) || d.before?.indexes !== d.after?.indexes)) throw new Error('Protected collection inventory differs from the preparation baseline.');
            }
            for (const before of backup.allCourses) {
                const current = allCourses.find(c => String(c._id) === String(before._id));
                const expected = courseIds[before.code] ? { ...before, offeringSeasons: ['Spring','Summer'] } : before;
                if (hash(current) !== hash(expected)) throw new Error(`Unexpected course change: ${before.code}`);
            }
            const counts = {};
            for (const model of models) { const M = require(`../models/${model}`); counts[M.collection.name] = await db.collection(M.collection.name).countDocuments(); }
            if (Object.entries(counts).some(([name, count]) => count !== (name === 'summerrequestperiods' ? 1 : 0)) || existingPeriod?.status !== 'DRAFT') throw new Error('Summer preparation is no longer a clean Draft; no further writes performed.');
            const notificationIndexes = await db.collection('notifications').listIndexes().toArray();
            if (!notificationIndexes.some(i => i.unique && JSON.stringify(i.key) === '{"dedupeKey":1}' && i.partialFilterExpression?.dedupeKey?.$type === 'string')) throw new Error('Existing notification dedupe index is missing; request approval before changing it.');
            const records = await db.collection('academicrecords').find({ student: { $in: students.map(s => s._id) } }).toArray();
            const terms = await db.collection('academicterms').find().toArray();
            const P = require('../services/summerRequestPolicy');
            const eligibility = students.map(student => {
                const own = records.filter(r => String(r.student) === String(student._id)).map(r => ({ ...r, course: allCourses.find(c => String(c._id) === String(r.course)), term: terms.find(t => String(t._id) === String(r.term)) }));
                return { studentId: student.studentId, major: student.major, limit: P.creditLimit(student, existingPeriod.policy), courses: [...Object.keys(courseIds), 'COMM401'].map(code => ({ code,
                    ...P.eligibility({ student, user: { enrollmentStatus: 'active', role: 'advising_student' }, course: allCourses.find(c => c.code === code), records: own, courses: allCourses, terms, term, policy: existingPeriod.policy }) })) };
            });
            const verification = { verifiedAt: new Date().toISOString(), protectedCollectionsUnchanged: differences.length === 0,
                concurrentExternalDifferences: differences, studentUserAndAcademicRecordCollectionsUnchanged: true, existingOfferingsSchedulesPlansAndIndexesUnchanged: true,
                allOtherCourseFieldsAndRecordsUnchanged: true, counts,
                existingNotificationDedupeIndexVerified: true, eligibility,
                period: existingPeriod ? { _id: existingPeriod._id, status: existingPeriod.status, policy: existingPeriod.policy, qaAudience: existingPeriod.qaAudience } : null };
            fs.writeFileSync(path.join(root, 'output/summer-qa-post-verification.json'), JSON.stringify(verification, null, 2)); console.log(JSON.stringify(verification)); return;
        }
        if (mode === '--rollback-preparation') {
            const backup = BSON.EJSON.parse(fs.readFileSync(backupFile, 'utf8'));
            const session = client.startSession();
            try { await session.withTransaction(async () => {
                const options = { session };
                if (existingPeriod && (String(existingPeriod._id) !== String(periodId) || existingPeriod.status !== 'DRAFT')) throw new Error('Rollback stopped: the period is no longer a clean owned Draft.');
                for (const model of models.slice(1)) { const M = require(`../models/${model}`); if (await db.collection(M.collection.name).findOne({ period: periodId }, options)) throw new Error('Rollback stopped: manual workflow data exists. Review its exact ownership ledger first.'); }
                for (const before of backup.courses) {
                    const current = await db.collection('courses').findOne({ _id: before._id }, options);
                    if (hash(current) !== hash({ ...before, offeringSeasons: ['Spring','Summer'] })) throw new Error('Rollback stopped: a course changed after preparation.');
                    await db.collection('courses').updateOne({ _id: before._id, offeringSeasons: ['Spring','Summer'] }, { $set: { offeringSeasons: before.offeringSeasons } }, options);
                }
                await db.collection('summerrequestperiods').deleteOne({ _id: periodId, status: 'DRAFT' }, options);
            }); } finally { await session.endSession(); }
            console.log('Preparation rolled back; new empty feature collections/indexes retained; existing records preserved.'); return;
        }
        if (fs.existsSync(resultFile)) throw new Error('Preparation result already exists. Use --verify; never reapply blindly.');
        if (existingPeriod || originals.length !== 5 || originals.some(c => courseIds[c.code] !== String(c._id) || JSON.stringify(c.offeringSeasons) !== '["Spring"]')) throw new Error('STOP: a period exists or course before-values differ from the approved plan.');
        const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name);
        const protectedInventory = await inventory(db);
        const backup = { createdAt: new Date(), target: { database: db.databaseName, replicaSet: hello.setName }, periodId, courses: originals, allCourses,
            protectedInventory, originalCollections: names };
        fs.writeFileSync(backupFile, serialize(backup), { flag: 'wx' });
        const profile = { id: 'approved-reused-summer-qa-20261207', reference: 'USER-APPROVED TEMPORARY QA ONLY — 7 December 2026; not university regulations', goodStandingHours: 10, probationHours: 6,
            participation: 'both_student_types', curriculum: 'major_requirements', prerequisites: 'conditional_current' };
        const comm = allCourses.find(c => c.code === 'COMM401');
        if (!comm || JSON.stringify(comm.offeringSeasons) !== '["Spring","Summer"]') throw new Error('STOP: COMM401 differs from the reviewed plan.');
        const runtime = { mode: 'approved-development-qa', database: db.databaseName, replicaSet: hello.setName, periodId: String(periodId), termId: String(termId),
            studentUsers: students.map(s => String(s.user)), coordinatorUser: String(coordinator._id), administratorUser: String(administrator._id),
            courseIds: [...Object.values(courseIds), String(comm._id)], originalOfferingIds: (await db.collection('courseofferings').find({}, { projection: { _id: 1 } }).toArray()).map(o => String(o._id)) };
        fs.writeFileSync(path.join(root, 'output/summer-qa-runtime.json'), JSON.stringify(runtime, null, 2));
        fs.writeFileSync(path.join(root, 'output/summer-qa-runtime-policies.json'), JSON.stringify({ policies: [profile] }, null, 2));
        const schemaChanges = [];
        for (const model of models) {
            const M = require(`../models/${model}`), name = M.collection.name;
            if (!names.includes(name)) { await db.createCollection(name); schemaChanges.push({ operation: 'createCollection', name }); }
            const indexes = await db.collection(name).listIndexes().toArray();
            for (const [keys, options] of M.schema.indexes()) {
                const same = indexes.find(i => JSON.stringify(i.key) === JSON.stringify(keys));
                if (same) { if (Boolean(same.unique) !== Boolean(options.unique) || JSON.stringify(same.partialFilterExpression || {}) !== JSON.stringify(options.partialFilterExpression || {})) throw new Error('STOP: existing feature index differs.'); continue; }
                const indexName = await db.collection(name).createIndex(keys, { ...(options.unique ? { unique: true } : {}), ...(options.partialFilterExpression ? { partialFilterExpression: options.partialFilterExpression } : {}) });
                schemaChanges.push({ operation: 'createIndex', collection: name, name: indexName, keys, unique: Boolean(options.unique), partialFilterExpression: options.partialFilterExpression });
            }
        }
        fs.writeFileSync(path.join(root, 'output/summer-qa-schema-created.json'), JSON.stringify(schemaChanges, null, 2));
        const session = client.startSession();
        const policy = Object.fromEntries(Object.entries(profile).filter(([key]) => key !== 'id'));
        const period = { _id: periodId, term: termId, status: 'DRAFT', policy, createdBy: coordinator._id, revision: 0,
            qaAudience: { students: students.map(s => s.user), coordinators: [coordinator._id] },
            requestsOpen: new Date('2027-06-01T08:00:00Z'), requestsClose: new Date('2027-06-02T08:00:00Z'), confirmationOpen: new Date('2027-06-03T08:00:00Z'), confirmationClose: new Date('2027-06-04T08:00:00Z'), createdAt: new Date(), updatedAt: new Date() };
        try { await session.withTransaction(async () => {
            if (hash(await inventory(db)) !== hash(protectedInventory)) throw new Error('STOP: protected data drifted during preparation.');
            for (const before of originals) {
                const change = await db.collection('courses').updateOne({ _id: before._id, code: before.code, offeringSeasons: before.offeringSeasons }, { $set: { offeringSeasons: ['Spring','Summer'] } }, { session });
                if (change.modifiedCount !== 1) throw new Error('STOP: course conditional update did not match.');
            }
            await db.collection('summerrequestperiods').insertOne(period, { session });
        }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } }); } finally { await session.endSession(); }
        const result = { appliedAt: new Date().toISOString(), target: backup.target, changes: originals.map(c => ({ _id: c._id, code: c.code, before: c.offeringSeasons, after: ['Spring','Summer'] })),
            schemaChanges, period: { _id: periodId, status: 'DRAFT' }, existingStudentOrAcademicRecordsChanged: 0, prepopulatedRequests: 0 };
        fs.writeFileSync(resultFile, JSON.stringify(result, null, 2)); console.log(JSON.stringify(result));
    } finally { await client.close(); }
}
main().catch(error => { const safe = ['STOP:','Rollback','Preparation','Protected collection','Unexpected course','Summer preparation','Existing notification'].some(prefix => error.message.startsWith(prefix)); console.error(safe ? error.message : `Preparation stopped (${error.name}); credentials omitted. Review backup/schema ledger before retrying.`); process.exitCode = 1; });
