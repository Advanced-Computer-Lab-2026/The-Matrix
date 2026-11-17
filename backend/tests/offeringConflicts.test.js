// Offline regression tests; no database connection is created.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const slot = (extra = {}) => ({_id:'slot',type:'lecture',groupNumber:'1',day:'Sunday',startTime:'10:00',endTime:'11:30',room:'C1',maximumCapacity:40,...extra});
const offering = (extra = {}) => ({_id:'offering',course:'course',term:'term',instructors:[{name:'Teacher',email:'teacher@example.test'}],eligibleMajors:['CSEN'],eligibleSemesters:[3],slots:[slot()],...extra});
function fixture(existing = []) {
  let writes = 0, query;
  let current = offering();
  const model = {
    find(q) { query=q; return {populate(){return this;},lean:async()=>existing}; },
    findById:async()=>current,
    findOne:async()=>null,
    create:async body=>{writes++;return body;},
  };
  const models = {
    CourseOffering:model,Course:{findById:async()=>({_id:'course'})},AcademicTerm:{findById:async()=>({_id:'term'})},
    Schedule:{countDocuments:async()=>0,find:()=>({populate:async()=>[]})},ScheduleTemplate:{},
  };
  function load(file) {
    const module={exports:{}};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{
      module,require(name){
        if (name.endsWith('/teachingPeriods')) return require('../services/teachingPeriods');
        if (name === 'mongoose') return require('mongoose');
        if (name.includes('/models/')) return models[name.split('/').pop()];
        if (name.endsWith('/offeringDuplication')) return require('../services/offeringDuplication');
        if (name.endsWith('/offeringConflicts')) return load('services/offeringConflicts.js');
        if (name.endsWith('/offeringDetails')) return {};
        throw new Error(`Unmocked dependency ${name}`);
      },
    });
    return module.exports;
  }
  return {
    service:load('services/offeringConflicts.js'),create:load('controllers/courseOfferingController.js').createCourseOffering,
    management:load('controllers/offeringManagementController.js'),
    get writes(){return writes;},get query(){return query;},
    setCurrent(value) {current=value; current.save=async()=>{writes++;};},
  };
}
const response=()=>({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
const other=(extra={})=>offering({_id:'other',course:{_id:'other-course',code:'CSEN102'},slots:[slot({room:'C2',groupNumber:'2',type:'lab'})],...extra});

test('lecture/tutorial/lab overlaps within the same group are blocked in different rooms',async()=>{
  for(const type of ['lecture','tutorial','lab']) {
    const f=fixture();
    await assert.rejects(f.service.assertOfferingHasNoConflicts(offering({slots:[slot(),slot({_id:'second',type,room:'C2'})]})),/same course group/);
  }
});
test('different groups may overlap in different rooms, but not in the same normalized room',async()=>{
  const f=fixture();
  await f.service.assertOfferingHasNoConflicts(offering({slots:[slot(),slot({_id:'second',groupNumber:'2',room:'C2'})]}));
  await assert.rejects(f.service.assertOfferingHasNoConflicts(offering({slots:[slot(),slot({_id:'second',groupNumber:'2',room:' c1 '})]})),/shared room/);
});
test('different courses sharing any major AND semester are blocked, including drafts',async()=>{
  const f=fixture([other({isPublished:false,eligibleMajors:['DMET','CSEN'],eligibleSemesters:[1,3]})]);
  await assert.rejects(f.service.assertOfferingHasNoConflicts(offering()),/same major and semester.*CSEN102/);
  assert.equal(f.query.term,'term');assert.equal(f.query._id.$ne,'offering');
  assert.equal('isPublished' in f.query,false);
});
test('unrelated cohorts may overlap in different rooms, but a shared room is blocked',async()=>{
  for(const eligibility of [{eligibleMajors:['DMET']},{eligibleSemesters:[5]}]) {
    await fixture([other(eligibility)]).service.assertOfferingHasNoConflicts(offering());
    await assert.rejects(fixture([other({...eligibility,slots:[slot({room:' c1 '})]})]).service.assertOfferingHasNoConflicts(offering()),/shared room/);
  }
});
test('different terms, different days and adjoining sessions are allowed',async()=>{
  for(const extra of [{term:'other-term'},{slots:[slot({day:'Monday'})]},{slots:[slot({startTime:'11:45',endTime:'13:15'})]}])
    await fixture([other(extra)]).service.assertOfferingHasNoConflicts(offering());
});
test('creation blocks cross-course conflicts before insertion and permits valid alternatives',async()=>{
  let f=fixture([other()]),res=response();
  await f.create({body:offering()},res);
  assert.equal(res.code,409);assert.match(res.body.error,/CSEN102/);assert.equal(f.writes,0);
  f=fixture();res=response();
  await f.create({body:offering({slots:[slot(),slot({_id:'second',groupNumber:'2',room:'C2'})]})},res);
  assert.equal(res.code,201);assert.equal(f.writes,1);
});
test('eligibility changes cannot introduce a cross-course conflict',async()=>{
  const f=fixture([other()]);f.setCurrent(offering({eligibleSemesters:[5]}));
  const res=response();
  await f.management.updateCourseOffering({params:{id:'offering'},body:{eligibleSemesters:[3]}},res);
  assert.equal(res.code,409);assert.equal(f.writes,0);
});
test('slot update checks other courses before saving, including room-only changes',async()=>{
  for(const change of [{startTime:'10:00',endTime:'11:30'},{room:'C2'}]) {
    const existing=other({eligibleMajors:['DMET'],slots:[slot({room:'C2',startTime:'10:00',endTime:'11:30'})]});
    const f=fixture([existing]);
    const current=offering({slots:[slot({startTime:change.startTime?'11:45':'10:00',endTime:change.startTime?'13:15':'11:30'})]});
    current.slots.id=()=>current.slots[0];current.slots[0].toObject=()=>({...current.slots[0]});
    // The time-change case uses the same cohort; the room-only case uses a different cohort.
    if(change.startTime) existing.eligibleMajors=['CSEN'];
    f.setCurrent(current);const res=response();
    await f.management.updateSlot({params:{id:'offering',slotId:'slot'},body:change},res);
    assert.equal(res.code,409);assert.equal(f.writes,0);
  }
});
