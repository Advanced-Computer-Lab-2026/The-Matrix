import test from 'node:test';
import assert from 'node:assert/strict';
import { PREPARED_TEST_PERIOD, TEST_COURSES, selectTestCourses, cairoInput, cairoInstant } from './summerCoordinator.js';
test('Cairo date inputs round-trip in winter and summer independently of browser timezone', () => {
  for (const value of ['2026-12-07T08:00:00.000Z','2027-06-01T08:00:00.000Z']) assert.equal(cairoInstant(cairoInput(value)), value);
  assert.equal(cairoInput('2026-12-07T08:00:00Z'), '2026-12-07T10:00');
  assert.equal(cairoInput('2027-06-01T08:00:00Z'), '2027-06-01T11:00');
  assert.throws(() => cairoInstant(''), /valid date/);
  assert.throws(() => cairoInstant('2027-02-30T10:00'));
});
test('the test shortcut selects existing courses using sequential server revisions and never publishes', async () => {
  const calls = [], listings = TEST_COURSES.map((code,i) => ({ _id: `listing-${i}`, course: { code }, included: i === 0 }));
  let revision = 4;
  const api = async (path, options) => {
    calls.push({ path, options });
    if (options?.method) { assert.equal(options.body.revision, revision); revision++; return { period: { revision } }; }
    return { period: { revision }, listings };
  };
  assert.equal(await selectTestCourses(api, PREPARED_TEST_PERIOD, 4), 6);
  assert.equal(calls.filter(c => c.options?.method === 'PATCH').length, 5);
  assert.ok(calls.every(c => !c.path.includes('transitions') && !c.path.includes('/courses')));
  assert.ok(calls.filter(c => c.options?.method === 'PATCH').every(c => c.options.body.included === true));
});
test('missing prepared courses stop selection without creating catalog records', async () => {
  const calls = [];
  await assert.rejects(selectTestCourses(async (path,options) => {
    calls.push({path,options}); return options ? { period: { revision: 1 } } : { period: { revision: 1 }, listings: [] };
  }, PREPARED_TEST_PERIOD, 0), /missing/);
  assert.equal(calls.filter(c => c.options?.method === 'PATCH').length, 0);
});
test('the prepared-account shortcut is unavailable for another period', async () => {
  await assert.rejects(selectTestCourses(() => { throw new Error('Must not call API'); }, 'other', 0), /only for the prepared test period/);
});
