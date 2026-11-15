const test = require('node:test');
const assert = require('node:assert/strict');
const { TEACHING_PERIODS, assertTeachingPeriod } = require('../services/teachingPeriods');
const CourseOffering = require('../models/CourseOffering');
const { validateScheduleItems } = require('../services/scheduleValidation');

test('every fixed period is accepted, while shifted, partial and spanning sessions are rejected', () => {
  for (const period of TEACHING_PERIODS) assert.doesNotThrow(() => assertTeachingPeriod({ startTime: period.start, endTime: period.end }));
  for (const [startTime, endTime] of [['08:00','09:30'], ['08:15','09:30'], ['08:15','11:30'], ['09:45','10:00'], ['15:45','17:00']]) {
    assert.throws(() => assertTeachingPeriod({ startTime, endTime }), /fixed teaching period/);
  }
});

test('model saves and schedule assignments both reject custom teaching times', async () => {
  const offering = new CourseOffering({ course: '111111111111111111111111', term: '222222222222222222222222',
    instructors: [{ name: 'Instructor', email: 'test@example.invalid' }], eligibleMajors: ['CSEN'], eligibleSemesters: [6], isPublished: true,
    slots: [{ type: 'lecture', groupNumber: '3', day: 'Monday', startTime: '08:00', endTime: '09:30', room: 'H16', maximumCapacity: 30 }] });
  await assert.rejects(offering.validate(), /fixed teaching periods/);
  const items = [{ course: { _id: offering.course, creditHours: 4 }, offering, selectedSlots: [offering.slots[0]._id] }];
  assert.throws(() => validateScheduleItems(items), /fixed teaching period/);
  offering.slots[0].startTime = '08:15'; offering.slots[0].endTime = '09:45';
  await assert.doesNotReject(offering.validate());
  assert.equal(validateScheduleItems(items).selectedCreditHours, 4);
});
