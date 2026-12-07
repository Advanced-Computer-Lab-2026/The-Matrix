// PREPARED ONLY. Not executed. Default mode only reads the local proposed manifest.
// Intentionally refuses rollback after unrecorded frontend writes: extend the
// ownership manifest and review it first rather than deleting by a broad prefix.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve(__dirname, '../backend/package.json'));
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'summer-qa-proposed-manifest.json')));
async function main() {
    if (!process.argv.includes('--apply')) {
        console.log(JSON.stringify({ mode: 'LOCAL PLAN ONLY: no connection', batch: manifest.batch, seedRecords: manifest.counts,
            note: 'Rollback requires explicit approval, a verified development/test target, and a current ownership ledger.' }, null, 2));
        return;
    }
    if (process.env.SUMMER_QA_ROLLBACK_APPROVED !== manifest.batch || process.env.SUMMER_QA_ENVIRONMENT !== 'development-test') throw new Error('Separate rollback approval and target classification are required.');
    const { MongoClient, ObjectId } = req('mongodb');
    const config = req('dotenv').parse(fs.readFileSync(path.resolve(__dirname, '../backend/.env')));
    const client = new MongoClient(config.MONGO_URI, { retryWrites: false, appName: 'ApprovedSummerQaTargetedRollback' });
    const ids = rows => rows.map(r => new ObjectId(r._id));
    try {
        await client.connect(); const db = client.db(); const hello = await db.admin().command({ hello: 1 });
        if (db.databaseName !== manifest.target.database || hello.setName !== manifest.target.replicaSet) throw new Error('Target does not match the inspected database.');
        const session = client.startSession();
        try { await session.withTransaction(async () => {
            const options = { session };
            const studentIds = ids(manifest.inserts.students), userIds = ids(manifest.inserts.users), courseIds = ids(manifest.inserts.courses), periodIds = ids(manifest.inserts.summerrequestperiods);
            // Refuse to remove fixtures that teammates have referenced elsewhere.
            for (const [name, filter] of [
                ['academicrecords', { course: { $in: courseIds }, student: { $nin: studentIds } }],
                ['students', { _id: { $nin: studentIds }, $or: [{ assignedAdvisor: { $in: userIds } }, { 'advisorHistory.advisor': { $in: userIds } }] }],
                ['schedules', { $or: [{ student: { $in: studentIds } }, { 'courses.course': { $in: courseIds } }] }],
                ['graduationplans', { _id: { $nin: ids(manifest.inserts.graduationplans) }, $or: [{ student: { $in: studentIds } }, { 'plannedTerms.courses': { $in: courseIds } }] }],
                ['courseofferings', { _id: { $nin: ids(manifest.inserts.courseofferings) }, course: { $in: courseIds } }]
            ]) if (await db.collection(name).findOne(filter, options)) throw new Error(`Additional references in ${name}; refresh the ownership ledger before rollback.`);
            // A clean seeded record can change status during tests, but additional
            // records must be explicitly inventoried before this script can delete.
            for (const name of ['summercourselistings','summercourserequests','summerrequestaccounts','summerrequestactivities','summernotificationevents']) {
                if (await db.collection(name).findOne({ period: { $in: periodIds }, _id: { $nin: ids(manifest.inserts[name] || []) } }, options)) throw new Error(`Unrecorded runtime rows in ${name}; rollback stopped before any deletion.`);
            }
            if (await db.collection('notifications').findOne({ $or: [{ recipient: { $in: userIds } }, { relatedEntityId: { $in: periodIds } }] }, options)) throw new Error('Runtime notifications exist; add their exact IDs to the reviewed rollback ledger first.');
            for (const [name, rows] of Object.entries(manifest.inserts)) {
                const actual = await db.collection(name).find({ _id: { $in: ids(rows) } }, options).toArray();
                for (const doc of actual) {
                    const intended = rows.find(r => r._id === String(doc._id));
                    for (const field of ['email','studentId','code','student','user','course','term','period','listing','recipient','createdBy','advisor']) {
                        if (intended[field] !== undefined && String(doc[field]) !== String(intended[field])) throw new Error(`Ownership mismatch in ${name}; rollback aborted.`);
                    }
                }
            }
            const order = ['summernotificationevents','summerrequestactivities','summercourserequests','summerrequestaccounts','summercourselistings','summerrequestperiods','graduationplans','courseofferings','academicrecords','students','users','courses','academicterms'];
            for (const name of order) if (manifest.inserts[name]) await db.collection(name).deleteMany({ _id: { $in: ids(manifest.inserts[name]) } }, options);
        }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } }); }
        finally { await session.endSession(); }
        console.log('Approved seed-owned rows removed. No collections/indexes dropped; no pre-existing records restored or deleted.');
    } finally { await client.close(); }
}
main().catch(error => { console.error(error.message.includes('URI') ? 'Rollback failed; credentials not printed.' : error.message); process.exitCode = 1; });
