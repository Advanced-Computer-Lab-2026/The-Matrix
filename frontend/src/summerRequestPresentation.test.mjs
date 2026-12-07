import test from 'node:test';
import assert from 'node:assert/strict';
import { summerDate, windowOpen, movePreference } from './summerRequestPresentation.js';
import { notificationDestination } from './notificationNavigation.js';
test('summer dates use Cairo time', () => assert.equal(summerDate('2091-01-01T00:00:00Z'), new Date('2091-01-01T00:00:00Z').toLocaleString('en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' })));
test('unavailable dates are explicit', () => assert.equal(summerDate(null), 'Unavailable'));
test('preference movement preserves unique ordering without mutation', () => { const input = ['a', 'b', 'c']; assert.deepEqual(movePreference(input, 'b', -1), ['b', 'a', 'c']); assert.deepEqual(input, ['a', 'b', 'c']); assert.deepEqual(movePreference(input, 'a', -1), input); });
test('submission controls enforce status and exclusive deadline', () => { const p = { status: 'REQUESTS_OPEN', requestsOpen: '2091-06-01Z', requestsClose: '2091-06-02Z' }; assert.equal(windowOpen(p, 'requests', new Date(p.requestsOpen)), true); assert.equal(windowOpen(p, 'requests', new Date(p.requestsClose)), false); });
test('summer notifications route only students and coordinators', () => { for (const role of ['normal_student', 'advising_student', 'coordinator']) assert.equal(notificationDestination({ type: 'summer_request_event' }, role), 'summer-requests'); assert.equal(notificationDestination({ type: 'summer_request_event' }, 'administrator'), null); });
