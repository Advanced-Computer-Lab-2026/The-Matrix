// Offline only: every model and authentication boundary is replaced in memory.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = process.env.MATRIX_TEST_ROOT || path.resolve(__dirname, '..');
const id = n => n.toString(16).padStart(24, '0');
function load(file, mocks) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, file), 'utf8'), {
    module, exports: module.exports, console,
    require(name) {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name.includes('/models/')) return {};
      throw new Error(`Unmocked dependency: ${name}`);
    },
  }, { filename: file });
  return module.exports;
}
function response() {
  return { statusCode: 200, status(n) { this.statusCode = n; return this; }, json(body) { this.body = body; return this; } };
}
function route(file, controllers, extras = {}) {
  const entries = [], shared = [];
  const router = { use(...h) { shared.push(...h); }, route(p) { return { put(...h) { router.put(p, ...h); return this; }, delete(...h) { router.delete(p, ...h); return this; } }; } };
  for (const method of ['get','post','patch','put','delete']) router[method] = (p, ...h) => entries.push({method,p,handlers:[...shared,...h]});
  const auth = {
    protect(req,res,next) { return req.user ? next() : res.status(401).json({message:'Missing session'}); },
    authorize: (...roles) => (req,res,next) => roles.includes(req.user.role) ? next() : res.status(403).json({message:'Role denied'}),
  };
  load(file, { express: { Router: () => router }, '../middleware/auth': auth, ...controllers, ...extras });
  return async (method,p,user,params = {}) => {
    const entry = entries.find(e => e.method === method && e.p === p);
    assert.ok(entry, `${method} ${p}`);
    const req={user,params},res=response(); let n=0;
    async function next() { const fn=entry.handlers[n++]; if(fn) await fn(req,res,next); }
    await next(); return res;
  };
}
const ok = (_req,res) => res.json({ok:true});
test('term reads require a session; all five roles can read; only admin can write', async () => {
  const run = route('routes/termRoutes.js', {'../controllers/termController': { getTerms:ok,getTermById:ok,createTerm:ok,updateTerm:ok,deleteTerm:ok }});
  assert.equal((await run('get','/',null)).statusCode,401);
  for(const role of ['normal_student','advising_student','advisor','coordinator','administrator']) {
    assert.equal((await run('get','/',{role})).statusCode,200);
    assert.equal((await run('get','/:id',{role})).statusCode,200);
    assert.equal((await run('post','/',{role})).statusCode,role==='administrator'?200:403);
    assert.equal((await run('put','/:id',{role})).statusCode,role==='administrator'?200:403);
    assert.equal((await run('delete','/:id',{role})).statusCode,role==='administrator'?200:403);
  }
});
test('coordinator can read offerings to build templates, but cannot create offerings', async () => {
  const run=route('routes/courseOfferingRoutes.js',{'../controllers/courseOfferingController':{createCourseOffering:ok,duplicateCourseOfferings:ok,getCourseOfferings:ok,getCourseOfferingById:ok}});
  for(const role of ['normal_student','advising_student','advisor','coordinator','administrator']) {
    assert.equal((await run('get','/',{role})).statusCode,['coordinator','administrator'].includes(role)?200:403);
    assert.equal((await run('post','/',{role})).statusCode,role==='administrator'?200:403);
    assert.equal((await run('post','/duplicate',{role})).statusCode,role==='administrator'?200:403);
  }
});
test('preference route permits own student reads and staff reads; student-only writes', async () => {
  const run=route('routes/schedulingPreferenceRoutes.js',{'../controllers/schedulingPreferenceController':{submitSchedulingPreferences:ok,getSchedulingPreferences:ok}});
  for(const role of ['normal_student','advising_student','advisor','coordinator','administrator']) {
    assert.equal((await run('get','/:studentId/scheduling-preferences',{role})).statusCode,['advising_student','advisor','coordinator'].includes(role)?200:403);
    assert.equal((await run('put','/:studentId/scheduling-preferences',{role})).statusCode,role==='advising_student'?200:403);
  }
});
test('foreign preferences are denied before querying the preference record', async () => {
  let reads=0;
  const controller=load('controllers/schedulingPreferenceController.js',{
    mongoose:{isValidObjectId:v=>/^[a-f0-9]{24}$/.test(v)},
    '../models/Student':{findById:async()=>({_id:id(10),user:id(1),studentType:'advising'})},
    '../models/SchedulingPreference':{findOne:async()=>{reads++;return null;}},
    '../services/termDeadlines':{assertBeforeDeadline(){throw new Error('Unexpected write flow');}},
  });
  const req={params:{studentId:id(10)},query:{term:id(20)},user:{_id:id(2),role:'advising_student'}};
  let res=response();await controller.getSchedulingPreferences(req,res);
  assert.equal(res.statusCode,403);assert.equal(reads,0);
  req.user._id=id(1);res=response();await controller.getSchedulingPreferences(req,res);
  assert.equal(res.statusCode,200);assert.equal(reads,1);assert.equal(res.body.preferences.length,0);
  req.user={_id:id(3),role:'advisor'};res=response();await controller.getSchedulingPreferences(req,res);
  assert.equal(res.statusCode,200);assert.equal(reads,2);
});
test('staff schedule viewing includes normal students; downloads and alternatives remain owner-only', async () => {
  const student={_id:id(10),user:id(1),studentType:'normal'};
  const run=route('routes/studentScheduleRoutes.js',{
    '../controllers/studentScheduleController':{getStudentSchedule:ok,getAlternativeGroups:ok,downloadProcessedSchedule:ok},
    '../controllers/advisingScheduleWorkflowController':{updateAdvisingScheduleStatus:ok,confirmAdvisingSchedule:ok},
    '../controllers/swapController':{createSwapRequest:ok,withdrawSwapRequest:ok},
    '../controllers/advisingSlotController':{getAvailableSlots:ok,assignSlots:ok,getValidationIssues:ok},
    '../controllers/bachelorProjectController':{getBachelorProject:ok,addBachelorProject:ok},
  },{'../models/Student':{findOne:async()=>student}});
  for(const role of ['advisor','coordinator','administrator']) {
    assert.equal((await run('get','/:studentId',{role,_id:id(3)})).statusCode,200);
    assert.equal((await run('get','/:studentId/download',{role,_id:id(3)})).statusCode,403);
    assert.equal((await run('get','/:studentId/alternatives',{role,_id:id(3)})).statusCode,403);
  }
  assert.equal((await run('get','/:studentId',{role:'normal_student',_id:id(2)})).statusCode,403);
  assert.equal((await run('get','/:studentId',{role:'normal_student',_id:id(1)})).statusCode,200);
});
test('unprocessed normal schedule is visible to staff but stays hidden from its student', async () => {
  const controller=load('controllers/studentScheduleController.js',{
    '../models/Student':{findOne:async()=>({_id:id(10),studentId:'99-00001',studentType:'normal',major:'CSEN',currentSemester:3})},
    '../models/AcademicTerm':{findOne:async()=>({_id:id(20)})},
    '../models/Schedule':{findOne:()=>({populate(){return this;},then(resolve){resolve({status:'Draft',courses:[]});}})},
    pdfkit:class {},
    '../utils/scheduleFormatter':{formatScheduleCourses:()=>[],buildWeeklyTimetable:()=>[]},
    '../utils/schedulePdf':{drawWeeklyTimetable:()=>{}},
    '../services/scheduleValidation':{validateScheduleItems:()=>({selectedCreditHours:0})},
  });
  for(const role of ['normal_student','coordinator','administrator','advisor']) {
    const res=response();await controller.getStudentSchedule({params:{studentId:'99-00001'},query:{},user:{role}},res);
    assert.equal(res.statusCode,role==='normal_student'?403:200);
  }
});
