// User-requested preparation of the existing Summer test period only.
const fs = require('fs'), path = require('path');
const req = require('module').createRequire(path.resolve(__dirname, '../backend/package.json'));
const mongoose = req('mongoose');
const env = req('dotenv').parse(fs.readFileSync(path.resolve(__dirname, '../backend/.env')));
mongoose.set('autoCreate', false); mongoose.set('autoIndex', false);
const S = req('./services/summerRequests');
const Period = req('./models/SummerRequestPeriod'), Listing = req('./models/SummerCourseListing');
const Course = req('./models/Course'), User = req('./models/User'), Student = req('./models/Student');
const periodId = '55943345cace08ba17d9c028';
(async () => {
 try {
  await mongoose.connect(env.MONGO_URI, { autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000 });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (mongoose.connection.name !== 'test' || hello.setName !== 'atlas-i3nwq9-shard-0') throw new Error('Target differs from the existing test database.');
  const p = await Period.findById(periodId).lean();
  if (!p || p.status !== 'DRAFT' || p.revision !== 5) throw new Error('The inspected draft changed; inspect again before applying.');
  const coordinator = await User.findOne({ _id: p.qaAudience.coordinators[0], role: 'coordinator', email: 'mariam.abdelrahman@guc.edu.eg' }).lean();
  if (!coordinator) throw new Error('Existing coordinator identity changed.');
  const codes = ['COMM401','CSEN202','MATH401','CSEN403','CSEN603','DMET601'];
  const courses = await Course.find({ code: { $in: codes } }).lean();
  if (courses.length !== codes.length) throw new Error('A prepared catalog course is missing.');
  const before = { at: new Date(), database: 'test', period: p, listings: await Listing.find({period: p._id}).lean() };
  const backup = path.resolve(__dirname, 'summer-manual-testing-before.json');
  fs.writeFileSync(backup, JSON.stringify(before, null, 2), { flag: 'wx' });
  let revision = p.revision;
  let result = await S.coordinatorAction(periodId, coordinator, 'configure', { revision, requestStartDate: '2026-12-07', requestEndDate: '2026-12-21', policyId: 'approved-reused-summer-qa-20261207' });
  revision = result.period.revision;
  for (const course of courses) {
   const listing = await Listing.findOne({period: p._id, course: course._id}).lean();
   if (listing?.included) continue;
   result = await S.coordinatorAction(periodId, coordinator, 'listing', {revision, included:true}, String(listing?._id || course._id));
   revision = result.period.revision;
  }
  result = await S.coordinatorAction(periodId, coordinator, 'transition', { revision, status: 'REQUESTS_OPEN' });
  const selected = await Listing.find({ period:p._id, included:true }).populate('course').lean();
  const verification = {status:result.period.status, startDate:'2026-12-07',endDate:'2026-12-21',selected:selected.map(l=>l.course.code).sort(),students:[]};
  for (const userId of p.qaAudience.students) {
   const user = await User.findById(userId).lean();
   const view = await S.studentView(periodId,user);
   const student = await Student.findOne({user:userId}).lean();
   verification.students.push({name:user.fullName,email:user.email,studentId:student.studentId,creditLimit:view.creditHours.limit,eligible:view.courses.filter(c=>c.eligibility.eligible).map(c=>c.course.code).sort()});
  }
  fs.writeFileSync(path.resolve(__dirname,'summer-manual-testing-ready.json'),JSON.stringify(verification,null,2));
  console.log(JSON.stringify(verification,null,2));
 } finally { await mongoose.disconnect(); }
})().catch(error=>{console.error(error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/g,'[database URI]'));process.exitCode=1;});
