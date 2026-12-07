// Explicit QA launch. No .env changes, setup, seed, migrations or general jobs.
const path = require('node:path');
const fs = require('node:fs');
const mongoose = require('mongoose');
const configFile = path.resolve(__dirname, '../../output/summer-qa-runtime.json');
async function main() {
    const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    const env = require('dotenv').parse(fs.readFileSync(path.resolve(__dirname, '../.env')));
    if (process.env.MONGO_URI && process.env.MONGO_URI !== env.MONGO_URI) throw new Error('Conflicting runtime database setting; refusing QA startup.');
    mongoose.set('autoCreate', false); mongoose.set('autoIndex', false);
    await mongoose.connect(env.MONGO_URI, { autoCreate: false, autoIndex: false });
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    if (config.mode !== 'approved-development-qa' || mongoose.connection.name !== config.database || hello.setName !== config.replicaSet) throw new Error('QA target verification failed.');
    require('../services/summerQaRuntimeGuard').install(mongoose, config);
    process.env.SUMMER_QA_CONFIG_FILE = configFile;
    process.env.SUMMER_QA_CLOCK_ENABLED = 'true';
    process.env.SUMMER_REQUESTS_ENABLED = 'true';
    process.env.SCHEDULED_JOBS_DISABLED = 'true';
    process.env.SUMMER_APPROVED_POLICIES_FILE = path.resolve(__dirname, '../../output/summer-qa-runtime-policies.json');
    process.env.PORT = process.env.PORT || '5001';
    // Fail closed if any unrelated route attempts to send external email.
    const email = require.resolve('../utils/sendEmail');
    require.cache[email] = { id: email, filename: email, loaded: true, exports: async () => { throw new Error('External email is disabled in Summer QA.'); } };
    require('../server');
    console.log('Summer QA: protected writes blocked; automatic indexes, general jobs and external emails disabled.');
}
main().catch(async error => { console.error(`QA launch stopped (${error.name}); credentials omitted.`); await mongoose.disconnect(); process.exitCode = 1; });
