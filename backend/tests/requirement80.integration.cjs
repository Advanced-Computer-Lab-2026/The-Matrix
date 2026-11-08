// Integration checks: requires the running app and member5 test database.
// Creates temporary fixtures and removes them in finally; never targets other databases.
const path=require('node:path');const {createRequire}=require('module');const backend=path.resolve(__dirname,'..');const req=createRequire(path.join(backend,'package.json'));req('dotenv').config({path:path.join(backend,'.env'),quiet:true});const m=req('mongoose'),a=require('node:assert/strict');const base=process.env.MEMBER5_TEST_API || 'http://localhost:5173/api';let passed=0;const pass=s=>{console.log('PASS '+s);passed++;};
async function request(url,token,body,method){const r=await fetch(base+url,{method:method||(body?'PATCH':'GET'),headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});return {status:r.status,data:await r.json()};}
async function login(email){const r=await request('/auth/login',null,{email,password:'Password123!'},'POST');a.equal(r.status,200);return r.data.token;}
(async()=>{
 a.equal(process.env.MONGO_URI.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)(?:\?|$)/)?.[1],'matrix_member5_test');await m.connect(process.env.MONGO_URI,{serverSelectionTimeoutMS:10000});const db=m.connection;
 const users=db.collection('users'),students=db.collection('students'),courses=db.collection('courses'),offerings=db.collection('courseofferings'),schedules=db.collection('schedules'),terms=db.collection('academicterms');
 const term=await terms.findOne({isActive:true});const originalStudent=await students.findOne({studentId:'64-10001'});const originalSchedule=await schedules.findOne({student:originalStudent._id,term:term._id});
 const uid=new m.Types.ObjectId(),sid=new m.Types.ObjectId(),cid=new m.Types.ObjectId(),oid=new m.Types.ObjectId(),schid=new m.Types.ObjectId();const testId='99-99580';const testEmail='member5.requirement80@student.guc.edu.eg';
 a.equal(await users.countDocuments({email:testEmail}),0);a.equal(await students.countDocuments({studentId:testId}),0);
 const advisor=await login('ahmed.hassan@guc.edu.eg'),coord=await login('mariam.abdelrahman@guc.edu.eg'),admin=await login('omar.elsherif@guc.edu.eg');
 const sourceUser=await users.findOne({_id:originalStudent.user});const sourceCourse=await courses.findOne({});const slots=['lecture','tutorial','lab'].map((type,i)=>({_id:new m.Types.ObjectId(),type,groupNumber:'1',day:['Sunday','Monday','Tuesday'][i],startTime:'09:00',endTime:'10:00',room:'TEST80',maximumCapacity:2,assignedStudentCount:1}));
 const draft={_id:schid,student:sid,term:term._id,scheduleType:'advising',status:'Draft',version:1,createdBy:originalStudent.assignedAdvisor,selectedCreditHours:4,allowedCreditHours:34,extraCreditHours:0,courses:[{_id:new m.Types.ObjectId(),course:cid,offering:oid,selectedSlots:slots.map(s=>s._id),mandatory:false,extraHours:false}]};
 const statusPath='/student-schedules/'+testId+'/status';const mark=(token=advisor,id=testId)=>request('/student-schedules/'+id+'/status',token,{status:'Ready for Student Review'});
 try{
  await terms.updateOne({_id:term._id},{$set:{advisingDeadline:new Date(Date.now()+86400000)}});
  const invalid=await mark(advisor,'64-10001');a.equal(invalid.status,409);a.ok(invalid.data.issues.length>=4);a.deepEqual(await schedules.findOne({_id:originalSchedule._id}),originalSchedule);pass('Existing academically invalid draft is blocked with its full issue list and no changes');
  await users.insertOne({...sourceUser,_id:uid,email:testEmail,fullName:'Requirement 80 Test Student'});
  await students.insertOne({...originalStudent,_id:sid,user:uid,studentId:testId});
  await courses.insertOne({...sourceCourse,_id:cid,code:'M5TEST80',name:'Requirement 80 Test Course',creditHours:4,prerequisites:[]});
  await offerings.insertOne({_id:oid,course:cid,term:term._id,isPublished:true,eligibleMajors:[originalStudent.major],eligibleSemesters:[originalStudent.currentSemester],instructors:[{name:'Test',email:'test@guc.edu.eg'}],slots});await schedules.insertOne(draft);
  const studentToken=await login(testEmail);a.equal((await request('/student-schedules/'+testId,studentToken)).status,403);pass('Incomplete/private Draft hidden from its student');
  a.equal((await mark(studentToken)).status,403);a.equal((await mark(admin)).status,403);a.equal((await mark(null)).status,401);pass('Student, Administrator and unauthenticated users cannot mark ready');
  await schedules.updateOne({_id:schid},{$set:{'courses.0.selectedSlots':[]}});a.equal((await mark()).status,409);pass('Missing required slots block review');await schedules.replaceOne({_id:schid},draft);
  await offerings.updateOne({_id:oid},{$set:{isPublished:false}});a.equal((await mark()).status,409);pass('Unpublished offering blocks review');await offerings.updateOne({_id:oid},{$set:{isPublished:true}});
  await terms.updateOne({_id:term._id},{$set:{advisingDeadline:new Date(Date.now()-1000)}});a.equal((await mark()).status,403);pass('Expired advising deadline blocks review');await terms.updateOne({_id:term._id},{$set:{advisingDeadline:new Date(Date.now()+86400000)}});
  const result=await mark();a.equal(result.status,200,JSON.stringify(result.data));a.equal(result.data.status,'Ready for Student Review');const ready=await schedules.findOne({_id:schid});a.equal(ready.version,2);a.equal(ready.allowedCreditHours,34);pass('Advisor marks complete valid draft ready and advances version');
  const visible=await request('/student-schedules/'+testId,studentToken);a.equal(visible.status,200);a.equal(visible.data.courses[0].courseCode,'M5TEST80');pass('Student can view completed review-ready weekly schedule');
  a.equal((await request('/student-schedules/'+testId+'/courses/M5TEST80/slots',studentToken,{selectedSlots:slots.map(s=>String(s._id))},'PUT')).status,403);pass('Student cannot edit assigned slots');
  a.equal((await request('/student-schedules/'+testId+'/courses/M5TEST80/slots',advisor,{selectedSlots:slots.map(s=>String(s._id))},'PUT')).status,409);pass('Staff direct draft edits blocked after review-ready transition');
  a.equal((await mark()).status,409);pass('Repeated transition rejected');
  await schedules.replaceOne({_id:schid},draft);a.equal((await mark(coord)).status,200);pass('Coordinator can mark valid draft ready');
  await schedules.replaceOne({_id:schid},draft);const race=await Promise.all([mark(advisor),mark(coord)]);a.deepEqual(race.map(r=>r.status).sort(),[200,409]);a.equal((await schedules.findOne({_id:schid})).version,2);pass('Concurrent review transitions succeed exactly once');
  a.deepEqual((await offerings.findOne({_id:oid})).slots,slots);pass('Review transition does not change capacity or slot assignments');
 }finally{
  await schedules.deleteOne({_id:schid});await offerings.deleteOne({_id:oid});await courses.deleteOne({_id:cid});await students.deleteOne({_id:sid});await users.deleteOne({_id:uid});await terms.replaceOne({_id:term._id},term);
  a.deepEqual(await schedules.findOne({_id:originalSchedule._id}),originalSchedule);a.deepEqual(await terms.findOne({_id:term._id}),term);console.log('PASS Temporary fixtures removed and original records preserved');
 }
 console.log('TOTAL '+passed+' checks passed');
})().catch(e=>{console.error('FAIL '+e.message);process.exitCode=1;}).finally(()=>m.disconnect());
