const test = require('node:test');
const assert = require('node:assert/strict');
const { createFakeDb } = require('./helpers/fakeDb');
const db = createFakeDb();
const M = db.install();
const { checkAndSendProbationWarnings, probationRun } = require('../services/probationService');
let next = 0;
function reset() { for (const model of Object.values(M)) model.rows.length = 0; }
function fixture() {
  reset(); next += 1;
  const previous = M.AcademicTerm.seed({ academicYear:'2025/2026', season:'Spring', isActive:false });
  const summer = M.AcademicTerm.seed({ academicYear:'2025/2026', season:'Summer', isActive:false });
  const current = M.AcademicTerm.seed({ academicYear:'2026/2027', season:'Winter', isActive:true });
  const user = M.User.seed({ fullName:'Student <Example>', email:`student${next}@example.invalid`, enrollmentStatus:'active' });
  const student = M.Student.seed({ user:user._id, studentType:'advising', gpa:3.8, academicStanding:'Probation' });
  return { previous, summer, current, user, student };
}
const record = (student, term, standing='Probation') => M.StudentTermStanding.seed({ student:student._id, term:term._id, gpa:standing==='Probation'?3.8:2, academicStanding:standing });
const now = new Date('2026-11-18T10:00:00Z');

test('118: missing history and repeated hourly checks never manufacture a second probation semester', async () => {
  fixture(); let sent=0;
  for(let run=0;run<3;run++) await checkAndSendProbationWarnings({now,mailer:async()=>{sent++;}});
  assert.equal(sent,0); assert.equal(M.StudentTermStanding.rows.length,1);
});

test('118: two consecutive Winter/Spring observations send one warning per probation run', async () => {
  const f=fixture(); record(f.student,f.previous);
  const messages=[];
  await checkAndSendProbationWarnings({now,mailer:async message=>messages.push(message)});
  await checkAndSendProbationWarnings({now,mailer:async message=>messages.push(message)});
  assert.equal(messages.length,1); assert.equal(messages[0].to,f.user.email);
  assert.match(messages[0].text,/two consecutive Winter\/Spring semesters/);
  assert.match(messages[0].text,/following semester, you may be subject to termination/);
  assert.match(messages[0].html,/Student &lt;Example&gt;/);
  assert.equal(M.ProbationWarning.rows[0].status,'Sent');
  f.current.isActive=false;
  M.AcademicTerm.seed({academicYear:'2026/2027',season:'Spring',isActive:true});
  await checkAndSendProbationWarnings({now,mailer:async message=>messages.push(message)});
  assert.equal(messages.length,1,'a third term in the same run is not another warning');
});

test('118: Summer never supplies the second semester and confirmed recovery resets the run', async () => {
  const f=fixture(); record(f.student,f.summer);
  let sent=0;
  await checkAndSendProbationWarnings({now,mailer:async()=>{sent++;}});
  assert.equal(sent,0);
  record(f.student,f.previous); record(f.student,f.summer,'Good Academic Standing');
  const run=probationRun(M.StudentTermStanding.rows,M.AcademicTerm.rows,f.current);
  assert.equal(run.length,1,'recovery in Summer breaks the earlier probation run');
});

test('118: mail failure can retry, inactive users are excluded, and an active delivery lock prevents duplicates', async () => {
  const f=fixture(); record(f.student,f.previous);
  const failed=await checkAndSendProbationWarnings({now,mailer:async()=>{throw Object.assign(new Error('SMTP unavailable'),{code:'ETIMEDOUT'});}});
  assert.equal(failed.failed,1); assert.equal(M.ProbationWarning.rows[0].status,'Pending');
  let sent=0;
  M.ProbationWarning.rows[0].status='Sending'; M.ProbationWarning.rows[0].lockedUntil=new Date(now.getTime()+60000);
  await checkAndSendProbationWarnings({now,mailer:async()=>{sent++;}}); assert.equal(sent,0);
  M.ProbationWarning.rows[0].lockedUntil=new Date(now.getTime()-1);
  await checkAndSendProbationWarnings({now,mailer:async()=>{sent++;}}); assert.equal(sent,1);
  f.user.enrollmentStatus='inactive';
  M.ProbationWarning.rows.length=0;
  await checkAndSendProbationWarnings({now,mailer:async()=>{sent++;}}); assert.equal(sent,1);
});

test('118: good standing between regular semesters and a missing regular semester break consecutiveness', () => {
  const terms=[{_id:'w',academicYear:'2025/2026',season:'Winter'},{_id:'s',academicYear:'2025/2026',season:'Spring'},{_id:'n',academicYear:'2026/2027',season:'Winter'}];
  assert.equal(probationRun([{term:'w',academicStanding:'Probation'},{term:'n',academicStanding:'Probation'}],terms,terms[2]).length,1);
  assert.equal(probationRun([{term:'w',academicStanding:'Probation'},{term:'s',academicStanding:'Good Academic Standing'},{term:'n',academicStanding:'Probation'}],terms,terms[2]).length,1);
});
