// Offline regression checks: no MongoDB connection or real account is used.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
function load(models) {
  const module = {exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../controllers/offeringManagementController.js'),'utf8'), {
    module, exports:module.exports, console,
    require(name) {
      if (name.endsWith('/teachingPeriods')) return require('../services/teachingPeriods');
      if (name.endsWith('/offeringConflicts')) {
        const service = {exports:{}};
        vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../services/offeringConflicts.js'),'utf8'), {module:service,require:()=>models.CourseOffering});
        return service.exports;
      }
      return models[name.split('/').pop()];
    }
  });
  return module.exports;
}
const response = () => ({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
function fixture({selected=true,parallel=true,adjoining=false}={}) {
  const slot={_id:'slot',type:'lecture',groupNumber:'1',day:'Sunday',startTime:'08:15',endTime:'09:45',room:'C1',maximumCapacity:40,assignedStudentCount:0,toObject(){return {...this};}};
  const other={_id:'other',room:'C3',type:'tutorial',groupNumber:parallel?'2':'1',day:'Sunday',startTime:adjoining?'10:00':'08:15',endTime:adjoining?'11:30':'09:45'};
  const slots=[slot,other];slots.id=()=>slot;
  let saves=0;const offering={_id:'offering',term:'term',eligibleMajors:['CSEN'],eligibleSemesters:[1],slots,async save(){saves++;}};
  let query;
  const models={CourseOffering:{findById:async()=>offering,find:()=>({populate(){return this;},lean:async()=>[]})},Schedule:{countDocuments:async()=>0,find(q){query=q;return {populate:async()=>selected?[{courses:[{offering,selectedSlots:['slot','other']}]}]:[]};}},ScheduleTemplate:{exists:async()=>false}};
  return {controller:load(models),get saves(){return saves;},get query(){return query;}};
}
test('adjoining unassigned groups can be edited without a false conflict', async()=>{
  const f=fixture({selected:false,adjoining:true});const res=response();
  await f.controller.updateSlot({params:{id:'offering',slotId:'slot'},body:{room:'C2'}},res);
  assert.equal(res.code,200);assert.equal(f.saves,1);
  assert.equal(f.query.courses.$elemMatch.selectedSlots,'slot');
});
test('parallel unassigned groups in different rooms are allowed', async()=>{
  const f=fixture({selected:false});const res=response();
  await f.controller.updateSlot({params:{id:'offering',slotId:'slot'},body:{room:'C2'}},res);
  assert.equal(res.code,200);assert.equal(f.saves,1);
});
test('parallel groups in the same room are blocked', async()=>{
  const f=fixture({selected:false});const res=response();
  await f.controller.updateSlot({params:{id:'offering',slotId:'slot'},body:{room:'C3'}},res);
  assert.equal(res.code,409);assert.equal(f.saves,0);
});
test('same-group conflicts are still blocked', async()=>{
  const f=fixture({selected:false,parallel:false});const res=response();
  await f.controller.updateSlot({params:{id:'offering',slotId:'slot'},body:{room:'C2'}},res);
  assert.equal(res.code,409);assert.equal(f.saves,0);
});
test('an assigned student selecting overlapping alternative slots is blocked', async()=>{
  const f=fixture();const res=response();
  await f.controller.updateSlot({params:{id:'offering',slotId:'slot'},body:{room:'C2'}},res);
  assert.equal(res.code,409);assert.equal(f.saves,0);
});
test('unpublishing preserves published template dependencies',async()=>{
  let saves=0;const controller=load({CourseOffering:{findById:async()=>({_id:'offering',save:async()=>saves++})},Schedule:{findOne:async()=>null},ScheduleTemplate:{exists:async()=>true}});
  const res=response();await controller.updatePublicationStatus({params:{id:'offering'},body:{isPublished:false}},res);
  assert.equal(res.code,409);assert.equal(saves,0);
});
