const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('notification jobs run independently when reminders or reversal reconciliation fail', async () => {
    const calls = [];
    const terms = [{ _id: 'term', isActive: true, advisingDeadline: new Date(Date.now() + 3600000) }];
    const Term = { find: () => Object.assign(Promise.resolve(terms), { lean: async () => terms }) };
    const context = {
        module: { exports: {} }, process: { env: {} }, console: { error() {} },
        require(name) {
            if (name === '../models/AcademicTerm') return Term;
            if (name === '../models/Student') return { find() { throw new Error('Reminder database failure'); } };
            if (name === '../models/Schedule' || name === './notify') return {};
            if (name === '../controllers/swapController') return { expireOverdueSwaps: async () => { calls.push('swaps'); return 1; } };
            if (name === './coordinatorNotifications') return { runFinancialReversalAlerts: async () => { calls.push('reversals'); throw new Error('Temporary failure'); } };
            if (name === './probationService') return { checkAndSendProbationWarnings: async () => { calls.push('probation'); return { sent: 1 }; } };
            throw new Error(`Unexpected dependency: ${name}`);
        }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../services/scheduledJobs'), 'utf8'), context);
    const results = await context.module.exports.runAll();
    assert.deepEqual(calls, ['swaps', 'reversals', 'probation']);
    assert.equal(results.reminders.failed, true);
    assert.equal(results.financialReversals.failed, true);
    assert.equal(results.expiredSwaps, 1);
    assert.equal(results.probationWarnings.sent, 1);
});
