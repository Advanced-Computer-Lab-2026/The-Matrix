import test from 'node:test';
import assert from 'node:assert/strict';
import { submitSummerPlan, savedOrder } from './summerPlan.js';
const snapshot = () => ({ courses: [
  { _id: 'a', course: { creditHours: 3 }, request: { status: 'Requested', preference: 1 } },
  { _id: 'b', course: { creditHours: 2 }, request: null }
], creditHours: { limit: 5, used: 3, remaining: 2 } });
test('withdrawing the last selected course persists an empty plan', async () => {
  const calls = [];
  const result = await submitSummerPlan(async (path, options) => {
    calls.push([path, options]);
    if (!options) return { ...snapshot(), courses: snapshot().courses.map(c => ({ ...c, request: c.request && { status: 'Withdrawn' } })) };
    return {};
  }, 'period', snapshot(), []);
  assert.equal(result.complete, true);
  assert.deepEqual(savedOrder(result.data), []);
  assert.deepEqual(calls[1][1].body.order, []);
  assert.match(calls[0][0], /\/a\/withdraw$/);
});
test('a failed withdrawal and successful addition retain actual saved statuses and errors', async () => {
  const actual = snapshot(); actual.courses[1].request = { status: 'Requested', preference: 1 };
  let preferences;
  const result = await submitSummerPlan(async (path, options) => {
    if (path.endsWith('/withdraw')) throw new Error('Deadline reached');
    if (path.endsWith('/preferences')) preferences = options.body.order;
    if (!options) return actual;
    return {};
  }, 'period', snapshot(), ['b']);
  assert.equal(result.complete, false);
  assert.deepEqual(preferences, ['b', 'a']);
  assert.deepEqual(result.errors, [{ id: 'a', message: 'Deadline reached' }]);
  assert.equal(result.data, actual);
});
test('refresh failure reports uncertainty while retaining successful changes for retry', async () => {
  const result = await submitSummerPlan(async (path, options) => {
    if (!options) throw new Error('Offline');
    return {};
  }, 'period', snapshot(), ['b']);
  assert.equal(result.complete, false);
  assert.deepEqual(savedOrder(result.data), ['b']);
  assert.equal(result.data.creditHours.used, 2);
  assert.match(result.errors[0].message, /refreshing the saved requests failed/);
});
