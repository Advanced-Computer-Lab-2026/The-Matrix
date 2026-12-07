const test = require('node:test');
const assert = require('node:assert/strict');
const { dateWindow } = require('../services/summerDates');
const P = require('../services/summerRequestPolicy');
for (const [start, end] of [['2027-01-01', '2027-01-01'], ['2027-06-01', '2027-06-04'], ['2027-04-29', '2027-04-30'], ['2027-10-28', '2027-10-29']]) test('inclusive Cairo calendar dates: ' + start, () => {
    const w = dateWindow(start, end), fmt = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    assert.equal(fmt(w.requestsOpen), start); assert.equal(fmt(new Date(w.requestsClose - 1)), end);
    const period = { ...w, status: 'REQUESTS_OPEN' };
    assert.doesNotThrow(() => P.assertWindow(period, 'requests', w.requestsOpen));
    assert.doesNotThrow(() => P.assertWindow(period, 'requests', new Date(w.requestsClose - 1)));
    assert.throws(() => P.assertWindow(period, 'requests', w.requestsClose));
});
test('invalid or reversed dates are rejected', () => { for (const pair of [['2027-02-30', '2027-03-01'], ['', '2027-01-01'], ['2027-01-02', '2027-01-01']]) assert.throws(() => dateWindow(...pair)); });
