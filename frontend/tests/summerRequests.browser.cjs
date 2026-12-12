// Real React screens and authenticated APIs against a disposable local replica set.
// No .env, configured database, SMTP or AI service is loaded. QA time is isolated.
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { randomUUID } = require('node:crypto');
const { mkdirSync, writeFileSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { browserHarness, freePort } = require('./browserHarness.cjs');
const root = resolve(__dirname, '../..');
const backend = createRequire(join(root, 'backend/package.json'));
const mongoose = backend('mongoose');
const jwt = backend('jsonwebtoken');
const { MongoMemoryReplSet } = backend('mongodb-memory-server');
const output = join(root, '.cache/summer-browser', randomUUID());
mkdirSync(output, { recursive: true });
const browser = browserHarness(output);
const dialog = "[...document.querySelectorAll('[role=dialog]')].at(-1)";
let database, apiServer, vite, page;
async function main() {
  const models = {};
  for (const name of ['User','Student','AcademicTerm','Course','AcademicRecord','CourseOffering','Schedule','Notification','RevokedToken','GraduationPlan','SummerRequestPeriod','SummerCourseListing','SummerCourseRequest','SummerRequestAccount','SummerRequestActivity','SummerNotificationEvent']) models[name] = backend(`./models/${name}`);
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { downloadDir: join(root, '.cache/mongodb') } });
  assert.match(database.getUri(), /^mongodb:\/\/127\.0\.0\.1:/);
  await mongoose.connect(database.getUri(), { dbName: `summer_browser_${randomUUID().replaceAll('-', '')}`, autoCreate: false, autoIndex: false });
  for (const model of Object.values(models)) { await model.createCollection(); await model.createIndexes(); }
  process.env.JWT_SECRET = randomUUID();
  process.env.NODE_ENV = 'test';
  process.env.SUMMER_APPROVED_POLICIES_FILE = join(root, 'backend/tests/fixtures/summerPolicies.json');
  const coord = await models.User.create({ fullName: 'Demo Coordinator', email: `${randomUUID()}@test.invalid`, password: 'unused', role: 'coordinator' });
  const users = [];
  for (let i = 0; i < 5; i++) {
    const user = await models.User.create({ fullName: `Demo Student ${i}`, email: `${randomUUID()}@test.invalid`, password: 'unused', role: 'normal_student' });
    users.push(user);
    await models.Student.create({ user: user._id, studentId: `99-${10000 + i}`, studentType: 'normal', major: 'CSEN', currentSemester: 3, studyGroup: 1, gpa: 2, academicStanding: 'Good Academic Standing', workflowStatus: 'Awaiting Schedule Assignment' });
  }
  const now = Date.now(), day = 86400000;
  const term = await models.AcademicTerm.create({ academicYear: '2090/2091', season: 'Summer', termStart: new Date('2091-07-01Z'), termEnd: new Date('2091-09-01Z'), teachingStart: new Date('2091-07-02Z'), teachingEnd: new Date('2091-08-31Z'), advisingDeadline: new Date('2091-06-30Z'), swapDeadline: new Date('2091-07-05Z') });
  const courses = [];
  for (const code of ['DEMO101', 'DEMO102']) courses.push(await models.Course.create({ code, name: `Summer ${code}`, creditHours: 2, majors: ['CSEN'], courseType: 'core', recommendedSemester: 3, offeringSeasons: ['Summer'] }));
  const policy = backend('./tests/fixtures/summerPolicies.json').policies[0];
  const { id: _policyId, ...policyValues } = policy;
  const period = await models.SummerRequestPeriod.create({ term: term._id, createdBy: coord._id, status: 'DRAFT', requestsOpen: new Date(now - day), requestsClose: new Date(now + day), confirmationOpen: new Date(now + 2 * day), confirmationClose: new Date(now + 3 * day), policy: policyValues, qaAudience: { students: users.map(u => u._id), coordinators: [coord._id] } });
  for (const course of courses) await models.SummerCourseListing.create({ period: period._id, course: course._id, included: true });
  const qaFile = join(output, 'qa.json');
  writeFileSync(qaFile, JSON.stringify({ mode: 'approved-development-qa', periodId: String(period._id), studentUsers: users.map(u => String(u._id)) }));
  process.env.SUMMER_QA_CONFIG_FILE = qaFile;
  process.env.SUMMER_QA_CLOCK_ENABLED = 'true';
  const app = backend('express')(); app.use(backend('express').json());
  app.use('/api/summer-requests', backend('./routes/summerRequestRoutes'));
  app.get('/api/terms', (_req, res) => res.json([]));
  apiServer = await new Promise(resolve => { const server = app.listen(0, '127.0.0.1', () => resolve(server)); });
  const { createServer } = await import('vite');
  vite = await createServer({ root: join(root, 'frontend'), configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: await freePort(), strictPort: true, proxy: { '/api': `http://127.0.0.1:${apiServer.address().port}` } } });
  await vite.listen();
  await browser.connect();
  page = await browser.newPage(`http://127.0.0.1:${vite.config.server.port}/`);
  await page.contains('Welcome back');
  const tokens = { coordinator: jwt.sign({ id: coord._id, jti: randomUUID() }, process.env.JWT_SECRET), normal_student: jwt.sign({ id: users[0]._id, jti: randomUUID() }, process.env.JWT_SECRET) };
  await page.evaluate(`(async () => {
    const React = (await import('/node_modules/.vite/deps/react.js')).default;
    const { createRoot } = (await import('/node_modules/.vite/deps/react-dom_client.js')).default;
    const { ThemeProvider } = await import('/node_modules/.vite/deps/@mui_material.js');
    const { universityTheme } = await import('/src/theme.js');
    const { SummerRequests } = await import('/src/summerRequests.jsx');
    document.querySelector('#root').remove(); const host = document.createElement('main'); host.className = 'portal-app'; host.style.padding = '24px'; document.body.append(host);
    const root = createRoot(host), tokens = ${JSON.stringify(tokens)}; window.pendingSummer = 0;
    window.showSummer = role => root.render(React.createElement(ThemeProvider, { theme: universityTheme }, React.createElement(SummerRequests, { key: role + Date.now(), ctx: { role, api: async (path, options = {}) => {
      window.pendingSummer++;
      try {
        const response = await fetch('/api' + path, { ...options, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokens[role] }, ...(options.body ? { body: JSON.stringify(options.body) } : {}) });
        const body = await response.json(); if (!response.ok) throw new Error(body.message); return body;
      } finally { window.pendingSummer--; }
    } } })));
  })()`);
  const settled = async () => {
    await page.wait('window.pendingSummer === 0');
    await page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    await page.wait('window.pendingSummer === 0 && !document.querySelector("[role=progressbar].MuiCircularProgress-root")');
  };
  const show = async role => { await page.evaluate(`window.showSummer(${JSON.stringify(role)})`); await page.wait(`document.querySelector(${JSON.stringify(role === 'coordinator' ? '.summer-coordinator' : '.summer-student')})`); await settled(); };
  const transition = async label => { await page.button(label); await page.button('Save', dialog); await page.wait('!document.querySelector("[role=dialog]")', 'transition saved'); };
  const state = async status => assert.equal((await models.SummerRequestPeriod.findById(period._id)).status, status);
  await show('coordinator');
  await page.button('Continue to dates'); await transition('Publish courses'); await state('REQUESTS_OPEN');
  await page.button('Close submissions'); await page.button('Save', dialog); await page.contains('cannot close before', `(${dialog})`); await page.button('Cancel', dialog);
  await show('normal_student');
  await page.contains('not official university regulations');
  for (const code of ['DEMO101','DEMO102']) await page.button(`Select course ${code}`);
  await page.button('Review Selection');
  await page.evaluate(`document.querySelector('[role=dialog] input[type=checkbox]').click()`);
  await page.button('Submit Course Requests', dialog); await page.contains('Your summer plan has been saved');
  assert.equal(await models.SummerCourseRequest.countDocuments({ period: period._id }), 2);
  await show('coordinator'); await page.contains('CONFIRMED ELIGIBLE');
  await page.button('Courses and decisions');
  const courseRow = "[...document.querySelectorAll('#summer-panel-prepare tbody tr')].find(row => row.innerText.includes('DEMO101'))";
  await page.button('Edit proposal', courseRow);
  await page.input('[role=dialog] input[type=number]', '500');
  await page.button('Add session', dialog);
  const times = await page.evaluate(`document.querySelectorAll('[role=dialog] input[type=time]').length`); assert.equal(times, 2);
  await page.input('[role=dialog] input[type=time]', '10:00');
  // Fields are in separate labels; select the second explicitly by its label.
  await page.evaluate(`(() => { const input = document.querySelectorAll('[role=dialog] input[type=time]')[1]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'11:00'); input.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await page.button('Save proposal', dialog); await page.wait('!document.querySelector("[role=dialog]")');
  await page.button('Move past submission deadline'); await settled(); await page.contains('requests closed'); await state('REQUESTS_CLOSED');
  await page.button('Move to confirmation opening'); await settled(); await transition('Open enrollment confirmation'); await state('CONFIRMATION_OPEN');
  await show('normal_student'); await page.contains('500 EGP'); await page.contains('Final course dates are unavailable');
  const first = "[...document.querySelectorAll('.summer-course-list li')].find(row => row.innerText.includes('DEMO101'))";
  const second = "[...document.querySelectorAll('.summer-course-list li')].find(row => row.innerText.includes('DEMO102'))";
  await page.button('Confirm', first); await page.evaluate(`document.querySelector('[role=dialog] input[type=checkbox]').click()`); await page.button('Confirm enrollment intention', dialog); await page.wait('!document.querySelector("[role=dialog]")');
  await page.button('Decline', second);
  await show('coordinator'); await page.button('Courses and decisions'); await page.button('Move past confirmation deadline'); await settled();
  await transition('Start coordinator review'); await state('UNDER_REVIEW');
  await page.button('Courses and decisions');
  await page.button('Approve', courseRow); await page.button('Save', dialog); await page.wait('!document.querySelector("[role=dialog]")');
  await page.button('Finalize decisions'); await page.button('Save', dialog); await page.contains('Decide every authorized course', `(${dialog})`); await page.button('Cancel', dialog);
  await page.button('Reject', "[...document.querySelectorAll('#summer-panel-prepare tbody tr')].find(row => row.innerText.includes('DEMO102'))"); await page.wait(`(${dialog})?.querySelector('textarea')`);
  assert.equal(await page.evaluate(`[...(${dialog}).querySelectorAll('button')].find(b => b.textContent.trim() === 'Save').disabled`), true);
  await page.input('[role=dialog] textarea', 'Insufficient confirmed demand'); await page.button('Save', dialog); await page.wait('!document.querySelector("[role=dialog]")');
  await transition('Finalize decisions'); await state('FINALIZED'); await page.button('Courses and decisions');
  await page.button('Transfer to offering drafts'); await page.contains('DRAFT LINKED');
  const offering = await models.CourseOffering.findOne({ term: term._id, course: courses[0]._id }).lean(); assert.ok(offering); assert.equal(offering.isPublished, false);
  await page.button('Student requests'); await page.contains('Frozen final demand snapshot'); await page.contains('Graduation urgency: unavailable');
  const final = await models.SummerRequestPeriod.findById(period._id); assert.equal(final.finalSnapshot.courses.find(row => row.course.code === 'DEMO101').confirmed, 1); assert.equal(final.finalSnapshot.courses.find(row => row.course.code === 'DEMO102').declined, 1);
  await page.button('Activity history'); await page.contains('Petition activity'); await page.contains('transfer');
  await page.screenshot('coordinator-activity');
  await show('normal_student'); await page.contains('Approval is not official registration'); await page.contains('Insufficient confirmed demand');
  await page.viewport(390); await page.screenshot('student-outcomes-mobile');
  assert.deepEqual(browser.errors, []);
  console.log('PASS: Summer publication, proposals, requests, confirmation, decline, review, decisions, finalization, draft transfer, demand snapshots, activity and mobile outcomes over real APIs and isolated MongoDB.');
}
main().catch(async error => { if (page) { await page.screenshot('failure').catch(() => {}); console.error(await page.evaluate('document.body.innerText').catch(() => '')); } console.error(error); process.exitCode = 1; }).finally(async () => {
  await browser.close(); if (vite) await vite.close(); if (apiServer) await new Promise(resolve => apiServer.close(resolve)); await mongoose.disconnect(); if (database) await database.stop();
});
