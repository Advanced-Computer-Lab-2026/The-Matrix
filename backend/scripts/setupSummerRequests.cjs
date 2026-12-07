// WRITE OPERATION. Never invoked by startup or tests. Requires explicit operator approval.
// Uses a separate explicit URI argument environment variable, never MONGO_URI or .env.
const mongoose = require('mongoose');
async function main() {
    if (process.argv[2] !== '--apply' || !process.env.SUMMER_SETUP_URI || !process.env.SUMMER_SETUP_DATABASE) {
        throw new Error('Requires --apply, SUMMER_SETUP_URI and SUMMER_SETUP_DATABASE. Review documentation and obtain database-owner approval first.');
    }
    await mongoose.connect(process.env.SUMMER_SETUP_URI, { dbName: process.env.SUMMER_SETUP_DATABASE, autoCreate: false, autoIndex: false });
    try {
        await require('../services/summerRequests').assertTransactions();
        const names = ['SummerRequestPeriod', 'SummerCourseListing', 'SummerCourseRequest', 'SummerRequestAccount', 'SummerRequestActivity', 'SummerNotificationEvent'];
        for (const name of names) {
            const Model = require(`../models/${name}`);
            await Model.createCollection();
            await Model.createIndexes();
            console.log(`${name}: additive collection/index setup complete`);
        }
    } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
