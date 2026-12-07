// Strictly read-only inspection. No models, application startup, jobs or setup imports.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const backendRequire = createRequire(path.resolve(__dirname, '../backend/package.json'));
const { MongoClient } = backendRequire('mongodb');
const dotenv = backendRequire('dotenv');
async function main() {
    const config = dotenv.parse(fs.readFileSync(path.resolve(__dirname, '../backend/.env')));
    if (!config.MONGO_URI) throw new Error('No configured database URI; inspection stopped.');
    const client = new MongoClient(config.MONGO_URI, { retryWrites: false, serverSelectionTimeoutMS: 10000,
        appName: 'SummerFeatureReadOnlyInspection', monitorCommands: true });
    const commands = new Set();
    client.on('commandStarted', event => { commands.add(event.commandName); });
    try {
        await client.connect();
        const db = client.db();
        const hello = await db.admin().command({ hello: 1 });
        const collections = await db.listCollections({}, { nameOnly: true }).toArray();
        const existing = new Set(collections.map(c => c.name));
        const projections = {
            users: { fullName: 1, email: 1, role: 1, enrollmentStatus: 1, isInAdvisingSystem: 1 },
            students: { user: 1, studentId: 1, studentType: 1, faculty: 1, major: 1, currentSemester: 1, studyGroup: 1, gpa: 1, academicStanding: 1, completedCreditHours: 1, workflowStatus: 1, assignedAdvisor: 1 },
            courses: { code: 1, name: 1, creditHours: 1, courseType: 1, majors: 1, recommendedSemestersByMajor: 1, recommendedSemester: 1, offeringSeasons: 1, prerequisites: 1 },
            academicterms: {}, academicrecords: {}, courseofferings: {}, graduationplans: {}, schedules: {},
            summerrequestperiods: {}, summercourselistings: {}, summercourserequests: {},
            summerrequestaccounts: {}, summerrequestactivities: {}, summernotificationevents: {}
        };
        const result = { inspectedAt: new Date().toISOString(), target: { database: db.databaseName,
            topology: hello.msg === 'isdbgrid' ? 'sharded' : hello.setName ? 'replica_set' : 'standalone',
            replicaSet: hello.setName || null, transactionCapabilityAdvertised: Boolean((hello.setName || hello.msg === 'isdbgrid') && hello.logicalSessionTimeoutMinutes && hello.maxWireVersion >= 7),
            localTarget: /(?:localhost|127\.0\.0\.1)/.test(config.MONGO_URI), productionClassificationVerified: false },
            runtimeConfiguration: { summerEnabledInFile: config.SUMMER_REQUESTS_ENABLED === 'true', scheduledJobsDisabledInFile: config.SCHEDULED_JOBS_DISABLED === 'true', approvedPolicyFileConfigured: Boolean(config.SUMMER_APPROVED_POLICIES_FILE) },
            collectionNames: [...existing].sort(), collections: {} };
        for (const [name, projection] of Object.entries(projections)) {
            if (!existing.has(name)) { result.collections[name] = { exists: false, count: 0, records: [], indexes: [] }; continue; }
            result.collections[name] = { exists: true, count: await db.collection(name).countDocuments({}),
                indexes: await db.collection(name).listIndexes().toArray(),
                records: await db.collection(name).find({}, { projection }).toArray() };
        }
        result.commandsObserved = [...commands].sort();
        const allowed = new Set(['hello', 'find', 'getMore', 'killCursors', 'listCollections', 'listIndexes', 'aggregate', 'endSessions']);
        if ([...commands].some(command => !allowed.has(command))) throw new Error('Unexpected command observed; review the read-only inspection.');
        fs.writeFileSync(path.resolve(__dirname, 'summer-database-inspection.json'), JSON.stringify(result, null, 2));
        console.log(JSON.stringify({ target: result.target, runtimeConfiguration: result.runtimeConfiguration,
            collections: Object.fromEntries(Object.entries(result.collections).map(([name, value]) => [name, { exists: value.exists, count: value.count }])),
            commandsObserved: result.commandsObserved }, null, 2));
    } finally { await client.close(); }
}
main().catch(error => { console.error(`Read-only inspection failed (${error.name}). No URI or credentials printed.`); process.exitCode = 1; });
