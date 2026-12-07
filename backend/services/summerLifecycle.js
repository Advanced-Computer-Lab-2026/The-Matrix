const mongoose = require('mongoose');
const Period = require('../models/SummerRequestPeriod');
const qa = require('./summerQa');
async function closeExpiredPeriods({ user, clock = () => new Date() } = {}) {
    if (mongoose.connection.readyState !== 1) return 0;
    const config = qa.config();
    const periods = await Period.find({ status: 'REQUESTS_OPEN', ...(config ? { _id: config.periodId } : {}) }).lean();
    let closed = 0;
    for (const period of periods) {
        if (user && !qa.mayAccess(period, user)) continue;
        const now = qa.clock(period, clock)();
        if (!(new Date(period.requestsClose) <= now)) continue;
        const result = await Period.updateOne({ _id: period._id, status: 'REQUESTS_OPEN', revision: period.revision, requestsClose: period.requestsClose }, { $set: { status: 'REQUESTS_CLOSED' }, $inc: { revision: 1 } });
        closed += result.modifiedCount;
    }
    return closed;
}
let timer;
function startSummerLifecycle() {
    if (timer || process.env.SUMMER_REQUESTS_ENABLED !== 'true') return;
    let running = false;
    const run = async () => {
        if (running) return;
        running = true;
        try { await closeExpiredPeriods(); } catch (error) { console.error('Summer automatic closure failed:', error.message); }
        finally { running = false; }
    };
    // Separate from unrelated reminder/jobs so protected test sessions also close.
    timer = setInterval(run, 30000); timer.unref(); run();
}
module.exports = { closeExpiredPeriods, startSummerLifecycle };
