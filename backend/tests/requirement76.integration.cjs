// Run with the frontend/backend running and member5.js fixture seeded.
// Refuses any database other than matrix_member5_test; restores temporary changes.
const {createRequire}=require('module');const pathModule=require('node:path');const backend=pathModule.resolve(__dirname,'..');const req=createRequire(pathModule.join(backend,'package.json'));req('dotenv').config({path:pathModule.join(backend,'.env'),quiet:true});const m=req('mongoose');const a=require('node:assert/strict');let passed=0;const pass=s=>{console.log('PASS '+s);passed++;};const base=process.env.MEMBER5_TEST_API || 'http://localhost:5173/api';
async function call(path,token,body){const r=await fetch(base+path,{method:body?'PUT':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});return {status:r.status,data:await r.json()};}
async function login(email){const r=await fetch(base+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:'Password123!'})});const d=await r.json();a.equal(r.status,200);return d.token;}
(async()=>{
 a.equal(process.env.MONGO_URI.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)(?:\?|$)/)?.[1],'matrix_member5_test');
 await m.connect(process.env.MONGO_URI,{serverSelectionTimeoutMS:10000});
 const db=m.connection;const schedules=db.collection('schedules'),offerings=db.collection('courseofferings'),terms=db.collection('academicterms');
 const term=await terms.findOne({isActive:true});const student=await db.collection('students').findOne({studentId:'64-10001'});const other=await db.collection('students').findOne({studentId:'64-10003'});
 const schedule=await schedules.findOne({student:student._id,term:term._id});a.ok(schedule);
 const offering=await offerings.findOne({_id:schedule.courses[0].offering});a.ok(offering);a.equal(await schedules.countDocuments({student:other._id,term:term._id}),0,'Second test student already has a schedule; refusing to overwrite');
 const advisor=await login('ahmed.hassan@guc.edu.eg'),coord=await login('mariam.abdelrahman@guc.edu.eg'),studentToken=await login('fares.abdelgawad@student.guc.edu.eg');
 const path='/student-schedules/64-10001/courses/MATH301/slots';const ids=offering.slots.filter(s=>s.groupNumber==='2').map(s=>String(s._id));const old=schedule.courses[0].selectedSlots.map(String);let tempId;
 try{
  // Let nodemon finish reloading before asserting the new route.
  const before=await call(path.replace('/slots','/available-slots'),advisor);a.ok(before.data.selectedSlots,'Restart backend to load the new controller');
  await terms.updateOne({_id:term._id},{$set:{advisingDeadline:new Date(Date.now()+86400000)}});
  a.equal((await call(path,studentToken,{selectedSlots:ids})).status,403);pass('Student cannot assign slots');
  a.equal((await call(path,null,{selectedSlots:ids})).status,401);pass('Unauthenticated assignment blocked');
  for(const selectedSlots of [[],['bad-id'],[ids[0],ids[0]]])a.equal((await call(path,advisor,{selectedSlots})).status,400);pass('Empty, invalid and duplicate selections rejected');
  a.equal((await call(path,advisor,{selectedSlots:[ids[0]]})).status,409);pass('Incomplete component selection rejected');
  const full=offering.slots.find(s=>s.groupNumber==='2'&&s.type==='lecture');
  await offerings.updateOne({_id:offering._id,'slots._id':full._id},{$set:{'slots.$.assignedStudentCount':1}});
  a.equal((await call(path,advisor,{selectedSlots:ids})).status,409);a.deepEqual((await schedules.findOne({_id:schedule._id})),schedule);pass('Full slot rejected without changing schedule');
  await offerings.replaceOne({_id:offering._id},offering);
  const lab=offering.slots.find(s=>s.groupNumber==='2'&&s.type==='lab');
  await offerings.updateOne({_id:offering._id,'slots._id':lab._id},{$set:{'slots.$.day':'Sunday'}});
  a.equal((await call(path,advisor,{selectedSlots:ids})).status,409);pass('Overlapping sessions rejected');
  await offerings.replaceOne({_id:offering._id},offering);
  a.equal((await call(path,coord,{selectedSlots:ids})).status,200);pass('Coordinator can assign complete groups');
  let updated=await offerings.findOne({_id:offering._id});for(const s of updated.slots)a.equal(s.assignedStudentCount,s.groupNumber==='2'?1:0);pass('Assignment reserves new seats and releases previous seats');
  a.equal((await call(path,advisor,{selectedSlots:ids})).status,200);a.deepEqual((await offerings.findOne({_id:offering._id})).slots,updated.slots);pass('Repeated assignment does not double count seats');
  await schedules.replaceOne({_id:schedule._id},schedule);await offerings.replaceOne({_id:offering._id},offering);
  await schedules.updateOne({_id:schedule._id},{$set:{status:'Processed'}});a.equal((await call(path,advisor,{selectedSlots:ids})).status,409);pass('Processed schedules cannot be edited');await schedules.replaceOne({_id:schedule._id},schedule);
  await terms.updateOne({_id:term._id},{$set:{advisingDeadline:new Date(Date.now()-1000)}});a.equal((await call(path,advisor,{selectedSlots:ids})).status,403);pass('Expired advising deadline blocks assignment');await terms.updateOne({_id:term._id},{$set:{advisingDeadline:new Date(Date.now()+86400000)}});
  await offerings.updateOne({_id:offering._id},{$set:{eligibleMajors:['CSEN','DMET'],eligibleSemesters:[student.currentSemester,other.currentSemester]}});
  const temp={...schedule,_id:new m.Types.ObjectId(),student:other._id,courses:schedule.courses.map(c=>({...c,selectedSlots:[]}))};tempId=temp._id;await schedules.insertOne(temp);
  const results=await Promise.all([call(path,advisor,{selectedSlots:ids}),call(path.replace('64-10001','64-10003'),coord,{selectedSlots:ids})]);a.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  updated=await offerings.findOne({_id:offering._id});for(const s of updated.slots.filter(s=>s.groupNumber==='2'))a.equal(s.assignedStudentCount,1);pass('Concurrent final-seat requests: exactly one succeeds and capacity stays within limit');
 }finally{
  if(tempId)await schedules.deleteOne({_id:tempId});
  await schedules.replaceOne({_id:schedule._id},schedule);await offerings.replaceOne({_id:offering._id},offering);await terms.replaceOne({_id:term._id},term);
  a.deepEqual(await schedules.findOne({_id:schedule._id}),schedule);a.deepEqual(await offerings.findOne({_id:offering._id}),offering);a.deepEqual(await terms.findOne({_id:term._id}),term);pass('Original schedule, seats and deadline restored');
 }
 console.log('TOTAL '+passed+' passed');
})().catch(e=>{console.error('FAIL '+e.message);process.exitCode=1;}).finally(()=>m.disconnect());
