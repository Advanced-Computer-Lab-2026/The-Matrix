// Offline only: database models are replaced by in-memory objects.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.MATRIX_TEST_ROOT || path.resolve(__dirname, '..');
function fixture({assigned = 0, used = false, template = false} = {}) {
  const slots = [{_id:'lecture',assignedStudentCount:assigned},{_id:'tutorial',assignedStudentCount:0},{_id:'lab',assignedStudentCount:0}];
  slots.id = id => slots.find(s => s._id === id);
  slots.pull = id => { const index = slots.findIndex(s => s._id === id); if (index >= 0) slots.splice(index,1); };
  let deleted = null, saves = 0;
  const offering = {_id:'offering',slots,save:async()=>{saves++;}};
  const models = {
    CourseOffering:{findById:async()=>offering,findByIdAndDelete:async id=>{deleted=id;}},
    Schedule:{exists:async()=>used},ScheduleTemplate:{exists:async()=>template}
  };
  const module = {exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(root,'controllers/offeringManagementController.js'),'utf8'),{
    module,console,require(name) {
      if (name.endsWith('/teachingPeriods')) return require('../services/teachingPeriods');
      if (name.endsWith('/offeringConflicts')) {
        const service = {exports:{}};
        vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../services/offeringConflicts.js'),'utf8'), {module:service,require:()=>models.CourseOffering});
        return service.exports;
      }
      return models[name.split('/').pop()];
    }
  });
  return {controller:module.exports,slots,get deleted(){return deleted;},get saves(){return saves;}};
}
const response=()=>({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
test('delete entire unassigned offering uses only the offering deletion operation',async()=>{
  const f=fixture(),res=response();await f.controller.deleteCourseOffering({params:{id:'offering'}},res);
  assert.equal(res.code,200);assert.equal(f.deleted,'offering');assert.equal(f.saves,0);
});
test('delete one lecture, tutorial or lab preserves the offering and other slots',async()=>{
  for(const slotId of ['lecture','tutorial','lab']) {
    const f=fixture(),res=response();await f.controller.deleteSlot({params:{id:'offering',slotId}},res);
    assert.equal(res.code,200);assert.equal(f.slots.length,2);assert.equal(f.slots.some(s=>s._id===slotId),false);
    assert.equal(f.deleted,null);assert.equal(f.saves,1);
  }
});
test('assigned students block deletion of an offering and its occupied slot',async()=>{
  for(const action of ['deleteCourseOffering','deleteSlot']) {
    const f=fixture({assigned:1}),res=response();await f.controller[action]({params:{id:'offering',slotId:'lecture'}},res);
    assert.equal(res.code,409);assert.equal(f.deleted,null);assert.equal(f.saves,0);
  }
});
test('schedule or template references block both deletion paths even with zero cached occupancy',async()=>{
  for(const flag of [{used:true},{template:true}]) for(const action of ['deleteCourseOffering','deleteSlot']) {
    const f=fixture(flag),res=response();await f.controller[action]({params:{id:'offering',slotId:'lecture'}},res);
    assert.equal(res.code,409);assert.equal(f.deleted,null);assert.equal(f.saves,0);
  }
});
