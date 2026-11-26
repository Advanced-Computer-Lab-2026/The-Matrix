const { test } = require('node:test');
const assert = require('node:assert/strict');
const { collectAdvisingIssues } = require('../services/advisingValidation');
function fixture() {
    const course = { _id: 'c1', code: 'TEST301', creditHours: 4, prerequisites: [] };
    const term = { _id: 'term1', academicYear: '2026/2027', season: 'Winter' };
    const slots = ['lecture', 'tutorial', 'lab'].map((type, i) => ({
        _id: 's' + i, type, groupNumber: '1', day: ['Sunday','Monday','Tuesday'][i],
        startTime: '08:15', endTime: '09:45', maximumCapacity: 1, assignedStudentCount: 1
    }));
    return { student: { currentSemester: 3, major: 'CSEN', gpa: 2, academicStanding: 'Good Academic Standing' }, term,
        schedule: { allowedCreditHours: 4, courses: [{ course, offering: { _id: 'o1', course: 'c1', term: 'term1', isPublished: true, eligibleMajors: ['CSEN'], eligibleSemesters: [3,7], slots }, selectedSlots: ['s0','s1','s2'] }] },
        records: [], courses: [course, { _id: 'c2', code: 'TEST102' }], removals: [], extraRequests: [] };
}
const codes = data => collectAdvisingIssues(data).issues.map(i => i.code);
test('a non-fixed session blocks student review even when its time range is valid', () => {
    const data = fixture();
    data.schedule.courses[0].offering.slots[0].startTime = '08:20';
    const result = collectAdvisingIssues(data);
    assert.equal(result.valid, false);
    assert.ok(result.issues.some(issue => issue.code === 'INVALID_TEACHING_PERIOD'));
});
test('a complete schedule with already-reserved full slots is valid; input remains unchanged', () => {
    const data = fixture(), snapshot = structuredClone(data); const result = collectAdvisingIssues(data);
    assert.equal(result.valid, true); assert.equal(result.selectedCreditHours, 4); assert.equal(result.allowedCreditHours, 34);
    assert.deepEqual(data, snapshot);
});
test('reports mandatory, slots, prerequisites, unpublished, clashes, capacity and hours together', () => {
    const d = fixture(), item = d.schedule.courses[0];
    d.records.push({course:'c2',term:d.term,status:'failed'}); item.course.prerequisites=['c2']; item.course.creditHours=40;
    item.offering.isPublished=false;item.selectedSlots=['s0','s1'];item.offering.slots[0].assignedStudentCount=2;item.offering.slots[1].day='Sunday';
    const actual=codes(d);for(const code of ['MISSING_MANDATORY_COURSE','MISSING_REQUIRED_SLOTS','UNMET_PREREQUISITE','UNPUBLISHED_OFFERING','TIMETABLE_CLASH','CAPACITY','CREDIT_HOURS']) assert.ok(actual.includes(code),code);
});
test('approved mandatory removal waives a missing failed course; pending does not',()=>{
    const d=fixture();d.records=[{course:'c2',term:d.term,status:'unattended'}];d.removals=[{course:'c2',status:'Pending'}];
    assert.ok(codes(d).includes('MISSING_MANDATORY_COURSE'));d.removals[0].status='Approved';assert.ok(!codes(d).includes('MISSING_MANDATORY_COURSE'));
});
test('passed makeup satisfies prerequisite and eliminates earlier failed mandatory status',()=>{
    const d=fixture();d.schedule.courses[0].course.prerequisites=['c2'];d.records=[{course:'c2',term:d.term,status:'failed',assessmentPeriod:'Regular'},{course:'c2',term:d.term,status:'completed',assessmentPeriod:'First Makeup'}];
    assert.ok(!codes(d).includes('MISSING_MANDATORY_COURSE'));assert.ok(!codes(d).includes('UNMET_PREREQUISITE'));
});
test('future completion and current enrollment do not satisfy prerequisite',()=>{
    const d=fixture();d.schedule.courses[0].course.prerequisites=['c2'];d.records=[{course:'c2',term:{...d.term,season:'Spring'},status:'completed'},{course:'c2',term:d.term,status:'current'}];assert.ok(codes(d).includes('UNMET_PREREQUISITE'));
});
test('reports each missing component separately',()=>{const d=fixture();d.schedule.courses[0].selectedSlots=[];assert.equal(codes(d).filter(c=>c==='MISSING_REQUIRED_SLOTS').length,3);});
test('a multi-session group must include every session',()=>{const d=fixture();d.schedule.courses[0].offering.slots.push({...d.schedule.courses[0].offering.slots[0],_id:'s3',day:'Wednesday'});assert.ok(codes(d).includes('INCOMPLETE_GROUP'));});
test('mixed groups, stale slots, duplicate slots and invalid time are reported',()=>{const d=fixture(),item=d.schedule.courses[0];item.offering.slots.push({...item.offering.slots[0],_id:'s3',groupNumber:'2',day:'Wednesday',startTime:'bad'});item.selectedSlots.push('s3','s3','gone');for(const code of ['MULTIPLE_GROUPS','DUPLICATE_SLOT','INVALID_SLOT','INVALID_SLOT_TIME'])assert.ok(codes(d).includes(code));});
test('missing offering does not hide unrelated prerequisites or missing mandatory courses',()=>{const d=fixture();d.schedule.courses[0].offering=null;d.schedule.courses[0].course.prerequisites=['c2'];assert.ok(codes(d).includes('MISSING_OFFERING'));assert.ok(codes(d).includes('UNMET_PREREQUISITE'));});
test('wrong offering course, term and eligibility all appear',()=>{const d=fixture(),o=d.schedule.courses[0].offering;o.course='other';o.term='other';o.eligibleMajors=['DMET'];o.eligibleSemesters=[8];for(const code of ['WRONG_COURSE_OFFERING','WRONG_TERM','INELIGIBLE_MAJOR','INELIGIBLE_SEMESTER'])assert.ok(codes(d).includes(code));});
test('clashes across courses detected; adjacent sessions permitted',()=>{const d=fixture(),other=structuredClone(d.schedule.courses[0]);other.course={_id:'c2',code:'TEST102',creditHours:2,prerequisites:[]};other.offering.course='c2';other.offering._id='o2';d.schedule.courses.push(other);assert.ok(codes(d).includes('TIMETABLE_CLASH'));for(const slot of other.offering.slots){slot.startTime='10:00';slot.endTime='11:30';}assert.ok(!codes(d).includes('TIMETABLE_CLASH'));});
test('standard allowances follow semester; probation reduction rounds up',()=>{for(const [semester,normal,probation] of [[3,34,26],[4,34,26],[5,30,23],[6,30,23],[7,28,21],[8,24,18]]){const d=fixture();d.student.currentSemester=semester;assert.equal(collectAdvisingIssues(d).allowedCreditHours,normal);d.student.gpa=3.7;assert.equal(collectAdvisingIssues(d).allowedCreditHours,probation);}});
function extraFixture(){const d=fixture();d.student.currentSemester=7;d.schedule.courses[0].course.creditHours=31;d.extraRequests=[{requestStatus:'Approved',settlementStatus:'Paid',eligibilityChecks:{graduatingWithinOneYear:false},courses:[{course:'c1',hours:3}]}];return d;}
test('only approved and settled extra hours activate allowance',()=>{const d=extraFixture();assert.ok(!codes(d).includes('CREDIT_HOURS'));for(const status of ['Awaiting Payment Choice','Failed','Cancelled','Refunded']){d.extraRequests[0].settlementStatus=status;assert.ok(codes(d).includes('CREDIT_HOURS'));}d.extraRequests[0].settlementStatus='Deferred to Next Installment';assert.ok(!codes(d).includes('CREDIT_HOURS'));d.extraRequests[0].requestStatus='Pending';assert.ok(codes(d).includes('CREDIT_HOURS'));});
test('extra hours for another course or duplicate approvals do not increase limit',()=>{const d=extraFixture();d.extraRequests[0].courses[0].course='other';assert.ok(codes(d).includes('CREDIT_HOURS'));d.extraRequests[0].courses[0]={course:'c1',hours:1};d.extraRequests.push(structuredClone(d.extraRequests[0]));assert.equal(collectAdvisingIssues(d).approvedExtraCreditHours,1);});
test('three extra hour cap, graduation exception and 34-hour absolute maximum',()=>{const d=extraFixture();d.schedule.courses[0].course.creditHours=32;d.extraRequests[0].courses[0].hours=10;assert.ok(codes(d).includes('CREDIT_HOURS'));d.extraRequests[0].eligibilityChecks.graduatingWithinOneYear=true;assert.ok(!codes(d).includes('CREDIT_HOURS'));d.schedule.courses[0].course.creditHours=35;assert.ok(codes(d).includes('CREDIT_HOURS'));});
test('probation cannot activate extra hours even with an approved paid request',()=>{const d=extraFixture();d.student.academicStanding='Probation';d.student.gpa=3.7;assert.equal(collectAdvisingIssues(d).approvedExtraCreditHours,0);assert.ok(codes(d).includes('CREDIT_HOURS'));});
test('empty draft returns actionable issue',()=>{const d=fixture();d.schedule.courses=[];assert.ok(codes(d).includes('EMPTY_SCHEDULE'));});
test('63: review warns instead of blocking when a missing mandatory course cannot be taken this term',()=>{
    const d=fixture();d.records=[{course:'c2',term:d.term,status:'failed'}];
    assert.ok(codes(d).includes('MISSING_MANDATORY_COURSE'));
    d.offerings=[];let result=collectAdvisingIssues(d);
    assert.ok(!result.issues.some(i=>i.code==='MISSING_MANDATORY_COURSE'));assert.deepEqual(result.warnings.map(w=>w.code),['MANDATORY_NOT_OFFERED']);
    d.offerings=[{course:'c2',term:'term1',isPublished:true,eligibleMajors:['DMET'],eligibleSemesters:[3]}];
    assert.ok(!codes(d).includes('MISSING_MANDATORY_COURSE'));
    d.offerings[0].eligibleMajors=['CSEN'];assert.ok(codes(d).includes('MISSING_MANDATORY_COURSE'));
});
