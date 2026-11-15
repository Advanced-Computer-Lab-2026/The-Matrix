const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const valid = extra => ({type:'lecture',groupNumber:'2',day:'Monday',startTime:'10:00',endTime:'11:30',room:'C2',maximumCapacity:30,...extra});
function fixture({occupied=false,existingOfferings=[]}={}) {
  let saves=0;
  const original={...valid({groupNumber:'1',day:'Sunday',room:'C1'}),_id:'original',assignedStudentCount:5};
  const offering={_id:'offering',course:'course',term:'term',eligibleMajors:['CSEN'],eligibleSemesters:[3],slots:[original],save:async()=>{saves++;}};
  // Model ID generation is simulated; the controller cannot take a client-provided ID.
  offering.slots.push=function(value){return Array.prototype.push.call(this,{...value,_id:'generated'});};
  const models={CourseOffering:{findById:async id=>id==='missing'?null:offering,find:()=>({populate(){return this;},lean:async()=>existingOfferings})},Schedule:{exists:async()=>occupied},ScheduleTemplate:{exists:async()=>occupied}};
  function load(file) {
    const module={exports:{}};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{module,require(name){
      if(name.endsWith('/teachingPeriods'))return require('../services/teachingPeriods');
      if(name.endsWith('/offeringConflicts'))return load('services/offeringConflicts.js');
      return models[name.split('/').pop()];
    }});
    return module.exports;
  }
  return {controller:load('controllers/offeringManagementController.js'),offering,original,get saves(){return saves;}};
}
const response=()=>({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
test('add lecture, tutorial and lab slots preserves existing IDs and occupancy, and ignores forged counts',async()=>{
  for(const type of ['lecture','tutorial','lab']) {
    const f=fixture(),res=response();
    await f.controller.addSlot({params:{id:'offering'},body:valid({type,_id:'forged',assignedStudentCount:20,remainingCapacity:10})},res);
    assert.equal(res.code,201);assert.equal(f.saves,1);assert.equal(f.offering.slots.length,2);
    assert.equal(f.offering.slots[0],f.original);assert.equal(f.original.assignedStudentCount,5);
    assert.equal(res.body.slot._id,'generated');assert.equal(res.body.slot.assignedStudentCount,0);
    assert.equal('remainingCapacity' in res.body.slot,false);
  }
});
test('bad types, days, rooms, times and capacities do not mutate the offering',async()=>{
  for(const change of [{type:'exam'},{day:'Funday'},{room:''},{groupNumber:''},{endTime:'09:00'},{maximumCapacity:1.5},{maximumCapacity:0}]) {
    const f=fixture(),res=response();await f.controller.addSlot({params:{id:'offering'},body:valid(change)},res);
    assert.equal(res.code,400);assert.equal(f.saves,0);assert.equal(f.offering.slots.length,1);
  }
});
test('same-room, same-group and cross-course conflicts block additions before saving',async()=>{
  for(const change of [{day:'Sunday',room:'C1'},{day:'Sunday',groupNumber:'1'}]) {
    const f=fixture(),res=response();await f.controller.addSlot({params:{id:'offering'},body:valid(change)},res);
    assert.equal(res.code,409);assert.equal(f.saves,0);assert.equal(f.offering.slots.length,1);
  }
  const f=fixture({existingOfferings:[{_id:'other',course:{_id:'course-b',code:'CSEN102'},term:'term',eligibleMajors:['CSEN'],eligibleSemesters:[3],slots:[valid({room:'C3'})]}]}),res=response();
  await f.controller.addSlot({params:{id:'offering'},body:valid()},res);
  assert.equal(res.code,409);assert.equal(f.saves,0);
});
test('new types and extra meetings in selected groups cannot invalidate existing schedules',async()=>{
  for(const change of [{type:'lab'},{groupNumber:'1'}]) {
    const f=fixture({occupied:true}),res=response();await f.controller.addSlot({params:{id:'offering'},body:valid(change)},res);
    assert.equal(res.code,409);assert.match(res.body.message,/incomplete/);assert.equal(f.saves,0);
  }
  const f=fixture({occupied:true}),res=response();await f.controller.addSlot({params:{id:'offering'},body:valid()},res);
  assert.equal(res.code,201);assert.equal(f.saves,1);
});
test('missing offering returns 404',async()=>{
  const f=fixture(),res=response();await f.controller.addSlot({params:{id:'missing'},body:valid()},res);
  assert.equal(res.code,404);assert.equal(f.saves,0);
});
test('the slot creation route requires authentication and administrator role',async()=>{
  const middleware=[],routes=[];
  const router={use(...handlers){middleware.push(...handlers);}};
  for(const method of ['put','post','delete','patch'])router[method]=(url,handler)=>routes.push({method,url,handler});
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../routes/offeringManagementRoutes.js'),'utf8'),{module,require(name){
    if(name==='express')return {Router:()=>router};
    if(name.endsWith('/auth'))return {
      protect:(req,res,next)=>req.user?next():res.status(401).json({}),
      authorize:role=>(req,res,next)=>req.user.role===role?next():res.status(403).json({}),
    };
    return {addSlot:(_req,res)=>res.status(201).json({})};
  }});
  const entry=routes.find(r=>r.method==='post'&&r.url==='/:id/slots');assert.ok(entry);
  for(const role of [null,'administrator','coordinator','advisor','normal_student','advising_student']){
    const req={user:role?{role}:null},res=response(),handlers=[...middleware,entry.handler];let i=0;
    const next=()=>handlers[i++]?.(req,res,next);next();
    assert.equal(res.code,role===null?401:role==='administrator'?201:403);
  }
});
