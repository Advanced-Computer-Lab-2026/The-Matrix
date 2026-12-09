const test = require('node:test');
const assert = require('node:assert/strict');
const { hourFields, makeSlots, wallTime, startOfDate, completionTime, overlaps } = require('../services/appointmentTimes');
const base = { day: 1, startDate: '2090-01-02', endDate: '2090-01-15', startTime: '09:00', endTime: '10:00', duration: 20, location: 'C3.201' };
const now = new Date('2089-12-01Z');

test('weekly office hours generate full slots only on the selected weekday and within the date range', () => {
    const hour = { ...hourFields(base, now, 'Africa/Cairo'), _id: 'test' };
    const slots = makeSlots(hour, now);
    assert.equal(slots.length, 6);
    assert.ok(slots.every(slot => slot.duration === 20 && slot.endsAt - slot.startsAt === 1200000));
    assert.ok(slots.every(slot => slot.startsAt.getUTCDay() === 1));
    assert.equal(slots[0].startsAt.toISOString(), '2090-01-02T07:00:00.000Z');
});
test('invalid dates, hours, reasons and durations fail before any database writes', () => {
    for (const change of [{ startDate: '2090-02-30' }, { startTime: '24:00' }, { endTime: '08:00' },
        { duration: 0 }, { duration: 17 }, { duration: '20' }, { day: 7 }, { day: '' },
        { endDate: '2092-01-15' }, { endDate: '2090-01-01' }, { location: 'x'.repeat(201) },
        { startDate: '2090-01-03', endDate: '2090-01-03' }]) {
        assert.throws(() => hourFields({ ...base, ...change }, now, 'Africa/Cairo'), { status: 400 });
    }
    assert.throws(() => hourFields(base, new Date('2091-01-01Z')), { status: 400 });
});
test('slots before the current time are unavailable and abutting times do not overlap', () => {
    const hour = { ...hourFields(base, now, 'Africa/Cairo'), _id: 'test' };
    const slots = makeSlots(hour, new Date('2090-01-02T07:10Z'));
    assert.equal(slots.length, 5);
    assert.equal(overlaps(slots[0], slots[1]), false);
    assert.equal(overlaps(slots[0], { startsAt: slots[0].startsAt, endsAt: slots[1].endsAt }), true);
});
test('completion occurs on the first minute after the end, including a nonzero second', () => {
    assert.equal(completionTime('2090-01-02T08:20:00Z').toISOString(), '2090-01-02T08:21:00.000Z');
    assert.equal(completionTime('2090-01-02T08:20:59Z').toISOString(), '2090-01-02T08:21:00.000Z');
});
test('appointment times use the configured zone and reject nonexistent DST times', () => {
    assert.equal(wallTime('2027-01-11', '09:00', 'Africa/Cairo').toISOString(), '2027-01-11T07:00:00.000Z');
    assert.equal(wallTime('2027-07-12', '09:00', 'Africa/Cairo').toISOString(), '2027-07-12T06:00:00.000Z');
    assert.equal(wallTime('2027-01-11', '09:00', 'America/New_York').toISOString(), '2027-01-11T14:00:00.000Z');
    assert.throws(() => wallTime('2027-03-14', '02:30', 'America/New_York'), { status: 400 });
    // Cairo's spring-forward day starts at 01:00; date filters still work.
    const start = startOfDate('2027-04-30', 'Africa/Cairo');
    assert.equal(start.toISOString(), '2027-04-29T22:00:00.000Z');
});
