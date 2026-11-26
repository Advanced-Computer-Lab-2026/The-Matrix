// Read-only inventory for Member 1 evaluation planning. No writes or index creation.
const path = require('path');
require('dotenv').config({path:path.join(__dirname,'../.env'),quiet:true});
const mongoose=require('mongoose');
(async()=>{
 await mongoose.connect(process.env.MONGO_URI,{serverSelectionTimeoutMS:15000,autoIndex:false});
 const db=mongoose.connection.db;
 const names=(await db.listCollections().toArray()).map(x=>x.name);
 console.log('COLLECTIONS',JSON.stringify(names));
 const users=await db.collection('users').find({},{projection:{email:1,role:1,fullName:1,isInAdvisingSystem:1,enrollmentStatus:1}}).toArray();
 const byId=new Map(users.map(u=>[String(u._id),u.email]));
 console.log('USERS',JSON.stringify(users));
 const students=await db.collection('students').find({},{projection:{studentId:1,user:1,studentType:1,assignedAdvisor:1,major:1,currentSemester:1,studyGroup:1,workflowStatus:1}}).toArray();
 const sIds=new Map(students.map(s=>[String(s._id),s.studentId]));
 console.log('STUDENTS',JSON.stringify(students.map(s=>({...s,email:byId.get(String(s.user)),advisor:byId.get(String(s.assignedAdvisor))}))));
 for(const name of ['academicterms','schedules','swaprequests','slotchangerequests','extrahoursrequests','financialrecords','graduationplans','exitexamrequests']){
  if(!names.includes(name))continue;
  const rows=await db.collection(name).find({}).toArray();
  console.log(name.toUpperCase(),JSON.stringify(rows.map(r=>{const out={};for(const k of ['_id','student','requester','completedWith','term','status','scheduleType','standardGroup','desiredGroups','currentGroup','completedIntoGroup','assignedAdvisor','advisor','reviewStatus','academicYear','season','isActive','swapDeadline','advisingDeadline','paymentStatus','requestType','type','amount','settlementStatus','decision','reviewedAt','processedAt','dedupeKey'])if(r[k]!==undefined)out[k]=r[k];if(r.student)out.studentId=sIds.get(String(r.student));if(r.courses)out.courses=r.courses;return out;})));
 }
 console.log('NOTIFICATIONS',JSON.stringify(await db.collection('notifications').aggregate([{$group:{_id:{recipient:'$recipient',type:'$type'},count:{$sum:1},latest:{$max:'$createdAt'},keys:{$addToSet:'$dedupeKey'}}}]).toArray()));
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>mongoose.disconnect());
