import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('./offeringForm.js', import.meta.url), 'utf8');
const { offeringPayload, slotPayload, remainingCapacity } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const slot = () => ({type:'lecture',groupNumber:'1',day:'Sunday',startTime:'08:30',endTime:'10:00',room:'C1',maximumCapacity:40});
const offering = () => ({course:'course-id',term:'term-id',instructors:[{name:'Instructor',email:'instructor@example.test'}],eligibleMajors:['CSEN'],eligibleSemesters:[1],slots:[slot()]});
test('creation validates required instructors, sessions, course and term', () => {
  for (const change of [{instructors:[]},{slots:[]},{course:''},{term:''},{eligibleMajors:[]},{eligibleSemesters:[]}])
    assert.throws(() => offeringPayload({...offering(),...change}));
});
test('creation blocks same-group and shared-room overlaps but permits different groups in different rooms', () => {
  assert.throws(() => offeringPayload({...offering(),slots:[slot(),{...slot(),type:'tutorial'}]}), /overlap/);
  assert.throws(() => offeringPayload({...offering(),slots:[slot(),{...slot(),groupNumber:'2'}]}), /overlap/);
  assert.equal(offeringPayload({...offering(),slots:[slot(),{...slot(),groupNumber:'2',room:'C2'}]}).slots.length,2);
  assert.throws(() => offeringPayload({...offering(),slots:[slot(),{...slot(),type:'lab',startTime:'09:00',endTime:'11:00'}]}), /overlap/);
  assert.equal(offeringPayload({...offering(),slots:[slot(),{...slot(),day:'Monday'}]}).slots.length,2);
  assert.equal(offeringPayload({...offering(),slots:[slot(),{...slot(),startTime:'10:00',endTime:'11:00'}]}).slots.length,2);
});
test('metadata editing does not validate or resend unrelated slots and immutable identifiers', () => {
  const body=offeringPayload({...offering(),slots:[{...slot(),startTime:''}],_id:'id',isPublished:true},true);
  assert.deepEqual(Object.keys(body).sort(),['eligibleMajors','eligibleSemesters','instructors']);
});
test('slot updates cannot forge occupancy and reject invalid capacity or times', () => {
  const body=slotPayload({...slot(),assignedStudentCount:5,remainingCapacity:35,_id:'slot-id'});
  assert.equal('assignedStudentCount' in body,false);
  assert.equal('_id' in body,false);
  for (const change of [{maximumCapacity:1.5},{maximumCapacity:4,assignedStudentCount:5},{startTime:'9:00'},{endTime:'08:00'},{day:'Funday'}])
    assert.throws(() => slotPayload({...slot(),...change}));
});
test('remaining capacity uses the server value and never shows negative fallback values', () => {
  assert.equal(remainingCapacity({...slot(),assignedStudentCount:2,remainingCapacity:12}),12);
  assert.equal(remainingCapacity({...slot(),assignedStudentCount:50}),0);
});
