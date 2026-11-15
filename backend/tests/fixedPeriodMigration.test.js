const test = require('node:test');
const assert = require('node:assert/strict');
const { validateFixedPeriodMigration } = require('../services/fixedPeriodMigration');

test('migration preserves slot references and selections, maps legacy periods once, and is idempotent', () => {
  const offerings = [{ _id: 'o', term: 't', eligibleMajors: ['CSEN'], eligibleSemesters: [6], slots: [
    { _id: 'one', type: 'lecture', groupNumber: '3', day: 'Monday', startTime: '08:00', endTime: '09:30', room: 'R', maximumCapacity: 30, assignedStudentCount: 1 },
    { _id: 'two', type: 'tutorial', groupNumber: '3', day: 'Monday', startTime: '09:45', endTime: '11:15', room: 'R', maximumCapacity: 30, assignedStudentCount: 1 },
  ] }];
  const original = JSON.stringify(offerings);
  const schedules = [{ _id: 's', courses: [{ offering: 'o', selectedSlots: ['one','two'] }] }];
  const plan = validateFixedPeriodMigration(offerings, schedules);
  assert.equal(plan.changes.length, 2); assert.equal(plan.newClashes, 0);
  assert.equal(plan.proposed[0].slots[0]._id, 'one');
  assert.equal(plan.proposed[0].slots[0].startTime, '08:15');
  assert.equal(plan.proposed[0].slots[1].endTime, '11:30');
  assert.equal(JSON.stringify(offerings), original);
  assert.equal(validateFixedPeriodMigration(plan.proposed, schedules).changes.length, 0);
});

test('an unfamiliar session time stops migration instead of guessing a new period', () => {
  assert.throws(() => validateFixedPeriodMigration([{ _id: 'o', slots: [{ _id: 'x', startTime: '08:30', endTime: '10:30' }] }]), /Review unknown session time/);
});
