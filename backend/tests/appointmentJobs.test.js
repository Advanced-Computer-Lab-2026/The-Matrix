const test = require('node:test');
const assert = require('node:assert/strict');
const Appointment = require('../models/AdvisingAppointment');
const Email = require('../models/AppointmentEmail');

test('the running worker completes meetings on the next minute without requests and preserves cancellations', async t => {
    const oldDisabled = process.env.SCHEDULED_JOBS_DISABLED;
    process.env.SCHEDULED_JOBS_DISABLED = 'false';
    t.after(() => {
        if (oldDisabled === undefined) delete process.env.SCHEDULED_JOBS_DISABLED;
        else process.env.SCHEDULED_JOBS_DISABLED = oldDisabled;
    });
    const now = new Date('2090-01-02T08:20:59Z');
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: +now });
    const rows = [
        { status: 'Confirmed', completeAt: new Date('2090-01-02T08:21:00Z') },
        { status: 'Cancelled', completeAt: new Date('2090-01-02T08:20:00Z') },
        { status: 'Confirmed', completeAt: new Date('2090-01-02T08:19:00Z') },
    ];
    t.mock.method(Appointment, 'updateMany', async (filter, update) => {
        assert.equal(filter.status, 'Confirmed');
        const due = rows.filter(row => row.status === filter.status && row.completeAt <= filter.completeAt.$lte);
        for (const row of due) Object.assign(row, update.$set);
        return { modifiedCount: due.length };
    });
    t.mock.method(Email, 'findOneAndUpdate', async () => null);
    const { startAppointmentJobs } = require('../services/appointmentJobs');
    startAppointmentJobs();
    await new Promise(setImmediate);
    assert.deepEqual(rows.map(row => row.status), ['Confirmed', 'Cancelled', 'Completed']);
    t.mock.timers.tick(1000);
    await new Promise(setImmediate);
    assert.deepEqual(rows.map(row => row.status), ['Completed', 'Cancelled', 'Completed']);
    assert.equal(rows[0].completedAt.toISOString(), '2090-01-02T08:21:00.000Z');
    t.mock.timers.tick(60000);
    await new Promise(setImmediate);
    assert.equal(rows[0].completedAt.toISOString(), '2090-01-02T08:21:00.000Z');
});
