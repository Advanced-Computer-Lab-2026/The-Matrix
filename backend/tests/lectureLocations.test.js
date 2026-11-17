const test = require('node:test');
const assert = require('node:assert/strict');
const CourseOffering = require('../models/CourseOffering');

const make = (type, room) => new CourseOffering({ course:'111111111111111111111111', term:'222222222222222222222222',
  slots:[{ type, room, groupNumber:'1', day:'Monday', startTime:'08:15', endTime:'09:45', maximumCapacity:30 }] });

test('lecture saves require an H hall and normalize hall spacing and case', async () => {
  for (const room of ['H16','H18','H19','H15','H13','H12']) await assert.doesNotReject(make('lecture',room).validate());
  const spaced = make('lecture','h 19');
  await assert.doesNotReject(spaced.validate());
  assert.equal(spaced.slots[0].room,'H19');
  for (const room of ['C1','C1.01','C2.01','D4.01','TEST','HALL']) await assert.rejects(make('lecture',room).validate(),/Lecture locations must be H halls/);
});

test('lecture-only location rule does not change tutorial and lab locations', async () => {
  for (const [type, room] of [['tutorial','C2.201'], ['lab','D3.308']]) {
    const offering = make(type,room);
    await assert.doesNotReject(offering.validate());
    assert.equal(offering.slots[0].room,room);
  }
});
