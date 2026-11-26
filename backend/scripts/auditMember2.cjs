// Read-only comparison inventory; never saves requests or schedules.
require('dotenv').config({path:require('path').join(__dirname,'../.env'),quiet:true});
const mongoose=require('mongoose');
const {compareSlotAlternatives}=require('../controllers/slotChangeController');
(async()=>{
 await mongoose.connect(process.env.MONGO_URI,{autoIndex:false,serverSelectionTimeoutMS:15000});
 const db=mongoose.connection.db;
 const student=await db.collection('students').findOne({studentId:'61-10004'});
 const term=await db.collection('academicterms').findOne({isActive:true});
 const schedule=await db.collection('schedules').findOne({student:student._id,term:term._id});
 for(const item of schedule.courses){
  item.course=await db.collection('courses').findOne({_id:item.course});
  item.offering=await db.collection('courseofferings').findOne({_id:item.offering});
 }
 for(const item of schedule.courses){
  const course=item.course;
  const offering=item.offering;
  for(const slotId of item.selectedSlots){
   const slot=offering.slots.find(s=>String(s._id)===String(slotId));
   const comparison=compareSlotAlternatives({request:{course,courseOffering:offering,currentSlot:slotId,componentType:slot.type},schedule,offering});
   console.log(JSON.stringify({course:course.code,current:slot,alternatives:comparison.alternatives}));
  }
 }
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>mongoose.disconnect());
