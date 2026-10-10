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
    require(name) { return models[name.split('/').pop()]; }
  });
  return module.exports;
}
const response = () => ({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
function fixture({selected=true,parallel=true}={}) {
  const slot={_id:'slot',type:'lecture',groupNumber:'1',day:'Sunday',startTime:'08:30',endTime:'10:00',room:'C1',maximumCapacity:40,assignedStudentCount:0,toObject(){return {...this};}};
  const other={_id:'other',groupNumber:parallel?'2':'1',day:'Sunday',startTime:'08:30',endTime:'10:00'};
  const slots=[slot,other];slots.id=()=>slot;
  let saves=0;const offering={_id:'offering',slots,async save(){saves++;}};
  let query;
  const models={CourseOffering:{findById:async()=>offering},Schedule:{countDocuments:async()=>0,find(q){query=q;return {populate:async()=>selected?[{courses:[{offering,selectedSlots:['slot','other']}]}]:[]};}},ScheduleTemplate:{exists:async()=>false}};
  return {controller:load(models),get saves(){return saves;},get query(){return query;}};
}
test('parallel unassigned groups can be edited without a false conflict', async()=>{
  const f=fixture({selected:false});const res=response();
  await f.controller.updateSlot({params:{id:'offering',slotId:'slot'},body:{room:'C2'}},res);
  assert.equal(res.code,200);assert.equal(f.saves,1);
  assert.equal(f.query.courses.$elemMatch.selectedSlots,'slot');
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
