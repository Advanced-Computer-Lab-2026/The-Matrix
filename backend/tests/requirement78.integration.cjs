// Requires the running app and seeded member5 fixture in matrix_member5_test only.
// Restores the original schedule, offering and term after testing.
const {createRequire}=require('module');const pathModule=require('node:path');const backend=pathModule.resolve(__dirname,'..');const req=createRequire(pathModule.join(backend,'package.json'));req('dotenv').config({path:pathModule.join(backend,'.env'),quiet:true});const m=req('mongoose'),a=require('node:assert/strict');
(async()=>{
 a.equal(process.env.MONGO_URI.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)(?:\?|$)/)?.[1],'matrix_member5_test');await m.connect(process.env.MONGO_URI,{serverSelectionTimeoutMS:10000});
 const db=m.connection,ss=db.collection('schedules'),os=db.collection('courseofferings'),ts=db.collection('academicterms');const student=await db.collection('students').findOne({studentId:'61-10001'}),term=await ts.findOne({isActive:true});const original=await ss.findOne({student:student._id,term:term._id});a.equal(original.status,'Draft');const offering=await os.findOne({_id:original.courses[0].offering});
 const login=await fetch('http://localhost:5173/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'ahmed.hassan@guc.edu.eg',password:'Password123!'})});a.equal(login.status,200);const {token}=await login.json();
 const oldIds=original.courses[0].selectedSlots.map(String);const lecture=offering.slots.find(s=>s.type==='lecture'&&oldIds.includes(String(s._id)));const replacement=offering.slots.filter(s=>s.type==='lecture'&&s.groupNumber!==lecture.groupNumber);a.ok(replacement.length);const retained=oldIds.filter(id=>offering.slots.find(s=>String(s._id)===id)?.type!=='lecture');const selectedSlots=[...retained,...replacement.map(s=>String(s._id))];
 async function remove(type='lecture',auth=token){const r=await fetch('http://localhost:5173/api/student-schedules/61-10001/courses/MATH301/slots/'+type,{method:'DELETE',headers:{...(auth?{Authorization:'Bearer '+auth}:{})}});return {status:r.status,data:await r.json()};}
 let passed=0;const pass=s=>{console.log('PASS '+s);passed++;};
 try{
 await ts.updateOne({_id:term._id},{$set:{advisingDeadline:new Date(Date.now()+86400000)}});
 a.equal((await remove('invalid')).status,400);pass('Invalid component rejected');
 a.equal((await remove('lecture',null)).status,401);pass('Unauthenticated removal rejected');
 const sr=await fetch('http://localhost:5173/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'fares.abdelgawad@student.guc.edu.eg',password:'Password123!'})});const studentToken=(await sr.json()).token;a.ok(studentToken);a.equal((await remove('lecture',studentToken)).status,403);pass('Student cannot remove slots');
 const cr=await fetch('http://localhost:5173/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'mariam.abdelrahman@guc.edu.eg',password:'Password123!'})});const coordToken=(await cr.json()).token;a.ok(coordToken);
 for(const type of ['lecture','tutorial','lab']){
   a.equal((await remove(type,type==='tutorial'?coordToken:token)).status,200);
   const updated=await ss.findOne({_id:original._id});
   const removed=offering.slots.filter(s=>s.type===type).map(s=>String(s._id));
   a.deepEqual(updated.courses[0].selectedSlots.map(String).sort(),oldIds.filter(id=>!removed.includes(id)).sort());
   a.equal(updated.courses.length,original.courses.length);
   const seats=await os.findOne({_id:offering._id});
   for(const slot of seats.slots){const old=offering.slots.find(s=>String(s._id)===String(slot._id));a.equal(slot.assignedStudentCount,old.assignedStudentCount-(removed.includes(String(slot._id))&&oldIds.includes(String(slot._id))?1:0));}
   a.equal((await remove(type)).status,409);a.deepEqual(await os.findOne({_id:offering._id}),seats);
   pass(type+': removal releases only its assigned seats, preserves other components/course, and repeated removal cannot double release');
   await ss.replaceOne({_id:original._id},original);await os.replaceOne({_id:offering._id},offering);
 }
 await ss.updateOne({_id:original._id},{$set:{status:'Processed'}});a.equal((await remove()).status,409);pass('Processed schedule protected');await ss.replaceOne({_id:original._id},original);
 await ts.updateOne({_id:term._id},{$set:{advisingDeadline:new Date(Date.now()-1000)}});a.equal((await remove()).status,403);pass('Advising deadline enforced');await ts.updateOne({_id:term._id},{$set:{advisingDeadline:new Date(Date.now()+86400000)}});
 await os.updateOne({_id:offering._id,'slots._id':lecture._id},{$set:{'slots.$.assignedStudentCount':0}});const invalidCounts=await os.findOne({_id:offering._id});a.equal((await remove()).status,409);a.deepEqual(await ss.findOne({_id:original._id}),original);a.deepEqual(await os.findOne({_id:offering._id}),invalidCounts);pass('Invalid existing counts rejected without partial writes');await os.replaceOne({_id:offering._id},offering);
 const race=await Promise.all([remove(),remove()]);a.deepEqual(race.map(r=>r.status).sort(),[200,409]);const finalSeats=await os.findOne({_id:offering._id});a.equal(finalSeats.slots.find(s=>String(s._id)===String(lecture._id)).assignedStudentCount,lecture.assignedStudentCount-1);pass('Simultaneous removals release the seat exactly once');
 console.log('TOTAL '+passed+' checks passed');
 }finally{await ss.replaceOne({_id:original._id},original);await os.replaceOne({_id:offering._id},offering);await ts.replaceOne({_id:term._id},term);a.deepEqual(await ss.findOne({_id:original._id}),original);a.deepEqual(await os.findOne({_id:offering._id}),offering);a.deepEqual(await ts.findOne({_id:term._id}),term);console.log('PASS All original test records restored');}
})().catch(e=>{console.error('FAIL',e.message);process.exitCode=1;}).finally(()=>m.disconnect());
