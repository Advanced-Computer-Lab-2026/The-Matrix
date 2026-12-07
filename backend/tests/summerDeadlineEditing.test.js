const test = require('node:test');
const assert = require('node:assert/strict');
const { deadlineUpdate } = require('../services/summerDeadlineEditing');
const policy = { reference: 'Test', goodStandingHours: 10, probationHours: 6, participation: 'both_student_types', curriculum: 'major_requirements', prerequisites: 'completed_only' };
const period = { status: 'REQUESTS_OPEN', policy, requestsOpen: '2026-12-01Z', requestsClose: '2026-12-10Z', confirmationOpen: '2026-12-15Z', confirmationClose: '2026-12-20Z' };
const now = new Date('2026-12-07Z');
test('current and future year petitions can change deadlines beyond unused confirmation dates', () => {
  for (const year of ['2026/2027', '2027/2028']) assert.deepEqual(deadlineUpdate(period, '2027-01-10Z', now, year), { requestsClose: '2027-01-10Z', status: 'REQUESTS_OPEN' });
  assert.equal(period.requestsClose, '2026-12-10Z');
});
test('extending closed or expired current-year petitions reopens submissions', () => {
  assert.equal(deadlineUpdate({ ...period, status: 'REQUESTS_CLOSED' }, '2026-12-20Z', now, '2026/2027').status, 'REQUESTS_OPEN');
  assert.equal(deadlineUpdate({ ...period, requestsClose: '2026-12-06Z' }, '2026-12-20Z', now, '2026/2027').status, 'REQUESTS_OPEN');
});
test('past years and invalid academic years cannot be edited', () => {
  for (const year of ['2025/2026', '2024/2025', '', null]) assert.throws(() => deadlineUpdate(period, '2026-12-20Z', now, year), /current or future/);
});
test('past dates and advanced lifecycle states are rejected', () => {
  assert.throws(() => deadlineUpdate(period, '2026-12-06Z', now, '2026/2027'), /future/);
  for (const status of ['DRAFT', 'CONFIRMATION_OPEN', 'UNDER_REVIEW', 'FINALIZED']) assert.throws(() => deadlineUpdate({ ...period, status }, '2026-12-20Z', now, '2026/2027'), /open or closed/);
});
test('academic year restriction follows Cairo new year', () => {
  assert.throws(() => deadlineUpdate(period, '2027-01-10Z', new Date('2026-12-31T22:30:00Z'), '2026/2027'), /current or future/);
});
