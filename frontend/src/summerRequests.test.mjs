import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
test('Summer screens render with the existing design components and role-specific controls', async t => {
  const server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true, entries: [] },
    server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error',
    plugins: [{ name: 'summer-test-resources', enforce: 'pre', transform(code, id) {
      if (id.replaceAll('\\', '/').endsWith('/src/summerRequests.jsx')) return code.replace('const [viewStage, setViewStage] = useState(null)', 'const [viewStage, setViewStage] = useState(globalThis.__summerViewStage ?? null)').replace("const [tab, setTab] = useState('')", "const [tab, setTab] = useState(globalThis.__summerTab || '')");
      if (id.replaceAll('\\', '/').endsWith('/src/components.jsx')) return code.replace('export function useResource(', 'function originalUseResource(') + '\nexport function useResource(loader) { loader(new AbortController().signal); return globalThis.__summerResourceQueue.shift(); }';
    } }] });
  try {
    const { SummerRequests } = await server.ssrLoadModule('/src/summerRequests.jsx');
    const period = { _id: 'period', status: 'REQUESTS_OPEN', term: { academicYear: '2090/2091' }, requestsOpen: '2000-01-01Z', requestsClose: '2100-01-01Z', confirmationOpen: '2001-01-01Z', confirmationClose: '2101-01-01Z', policyReference: 'Synthetic policy' };
    const course = { _id: 'listing', course: { code: 'TEST101', name: 'Synthetic course', creditHours: 3, prerequisites: [{ code: 'PRE101' }] }, eligibility: { eligible: true, conditional: false, reasons: [], conditions: [] }, conditions: ['Final fees are unavailable.'], decision: 'Pending', request: null };
    const result = data => ({ data, loading: false, error: null, reload() {} });
    const calls = [];
    const render = (role, resources, viewStage = null, tab = '') => { globalThis.__summerTab = tab; globalThis.__summerViewStage = viewStage; globalThis.__summerResourceQueue = resources; return renderToStaticMarkup(React.createElement(SummerRequests, { ctx: { role, api(path) { calls.push(path); return Promise.resolve({}); } } })); };
    await t.test('student catalog shows actual course data, credit allowance, search and real lifecycle labels', () => {
      const html = render('normal_student', [result({ periods: [period] }), result([]), result({ period, courses: [{ ...course, retake: true }], student: { major: 'CSEN', academicStanding: 'Probation' }, creditHours: { used: 0, limit: 5, remaining: 5 } })]);
      for (const text of ['TEST101', 'PRE101', 'Select course TEST101', 'Your Summer Plan', '0 / 5 hours selected', 'Submission deadline', 'Probation', 'Retakes (1)']) assert.ok(html.includes(text), text);
      assert.doesNotMatch(html, /Create Petition|Add Course|Generate catalog|Prepare period|Selections save automatically/);
      assert.ok(calls.includes('/summer-requests/periods/period/me'));
    });
    await t.test('request phase exposes selection and ranking without confirmation buttons', () => {
      const html = render('advising_student', [result({ periods: [period] }), result([]), result({ period, courses: [{ ...course, request: { status: 'Requested', preference: 1 } }], creditHours: { used: 3, limit: 5, remaining: 2 } })], 0);
      assert.doesNotMatch(html, /Modify My Requests|Submitted course requests/);
      assert.match(html, /aria-label="Remove TEST101"/); assert.match(html, /aria-label="Move TEST101 up"/);
      assert.match(html, /aria-valuenow="3"/); assert.match(html, /width:60%/);
      assert.doesNotMatch(html, />Confirm<|>Decline</);
    });
    await t.test('saved petition selections remain editable without a next phase or progress bar', () => {
      const html = render('normal_student', [result({ periods: [period] }), result([]), result({ period, courses: [{ ...course, request: { status: 'Requested', preference: 1 } }], creditHours: { used: 3, limit: 5, remaining: 2 } })]);
      assert.match(html, /aria-label="Remove TEST101"/);
      assert.doesNotMatch(html, />Confirm<|>Decline</);
      assert.doesNotMatch(html, /Summer request progress|summer-student-stages/);
      assert.doesNotMatch(html, /Modify My Requests|Submitted course requests/);
    });
    await t.test('students see the closed petition thank-you screen at the deadline', () => {
      for (const p of [{ ...period, status: 'REQUESTS_CLOSED' }, { ...period, qaClock: true, qaServerTime: period.requestsClose }]) {
        const html = render('normal_student', [result({ periods: [p] }), result([]), result({ period: p, courses: [course], creditHours: { used: 0, limit: 5, remaining: 5 } })]);
        assert.match(html, /Deadline passed/); assert.match(html, /Thank you for your interest/);
        assert.doesNotMatch(html, /Search summer courses|Review Selection|Your Summer Plan|>Confirm<|>Decline<|Edit selection|Final decisions/);
      }
    });
    await t.test('confirmation uses existing requests, proposed details and actual eligibility without new selection controls', () => {
      const p = { ...period, status: 'CONFIRMATION_OPEN' };
      const html = render('advising_student', [result({ periods: [p] }), result([]), result({ period: p, courses: [{ ...course, request: { status: 'Requested', preference: 1 }, proposal: { fee: 900, currency: 'EGP', sessions: [{ day: 'Sunday', startTime: '08:00', endTime: '09:00' }] } }], creditHours: { used: 3, limit: 5, remaining: 2 } })]);
      for (const text of ['>Confirm<', '>Decline<', '900 EGP', 'Sunday', 'Deadline', 'Awaiting confirmation']) assert.ok(html.includes(text), text);
      assert.doesNotMatch(html, /aria-label="Select course|Review Selection/);
    });
    await t.test('ineligible previous requests stay visible with actual reasons', () => {
      const c = { ...course, request: { status: 'Requested', preference: 1 }, eligibility: { eligible: false, conditional: false, reasons: ['Complete prerequisite PRE101 first.'], conditions: [] } };
      const p = { ...period, status: 'CONFIRMATION_OPEN' };
      const html = render('normal_student', [result({ periods: [p] }), result([]), result({ period: p, courses: [c], creditHours: { used: 3, limit: 5, remaining: 2 } })]);
      assert.match(html, /Complete prerequisite PRE101 first/); assert.match(html, /Academically Ineligible/);
      assert.match(html, /<button[^>]*disabled=""[^>]*>Confirm</);
    });
    await t.test('credit limits prevent adding a course but allow removing selected courses', () => {
      const html = render('normal_student', [result({ periods: [period] }), result([]), result({ period, courses: [{ ...course, request: { status: 'Requested' } }, { ...course, _id: 'other', course: { ...course.course, code: 'OTHER' } }], creditHours: { used: 5, limit: 5, remaining: 0 } })], 0);
      assert.match(html, /role="progressbar"/); assert.match(html, /width:60%/);
      assert.match(html, /is-credit-blocked/); assert.doesNotMatch(html, /Saved status:|Eligible for summer selection|>Insufficient remaining credit hours/); assert.match(html, /aria-label="Remove TEST101"/);
      assert.match(html, /Policy reference:.*Synthetic policy/);
      assert.match(html, /not official university regulations/);
    });
    await t.test('final outcomes show individual decisions and do not imply official registration', () => {
      const p = { ...period, status: 'FINALIZED' };
      const html = render('normal_student', [result({ periods: [p] }), result([]), result({ period: p, courses: [{ ...course, decision: 'Approved', request: { status: 'Confirmed', preference: 1 } }], creditHours: { used: 3, limit: 5, remaining: 2 } })]);
      assert.match(html, /Approved/); assert.match(html, /Approval is not official registration/); assert.match(html, /Final decisions available/);
      assert.doesNotMatch(html, /aria-label="Select course|>Confirm<|>Decline</);
    });
    await t.test('coordinator summaries show current participants and student IDs after the deadline', () => {
      const students = [{ studentId: '61-10001', bucket: 'unconfirmed' }, { studentId: '61-10002', bucket: 'confirmed' }, { studentId: '61-10003', bucket: 'invalid' }, { studentId: 'WITHDRAWN-ID', bucket: 'withdrawn' }, { studentId: 'DECLINED-ID', bucket: 'declined' }];
      const row = { listingId: 'listing', course: course.course, students, confirmed: 1, invalid: 1, withdrawn: 1, preferenceDistribution: {}, graduationEvidence: [], decision: 'Pending' };
      const draw = p => render('coordinator', [result({ periods: [p] }), result({ terms: [] }), result({ period: p, listings: [], demand: { courses: [row] } }), result({ policies: [] })]);
      const open = draw(period);
      assert.match(open, /Submitted students/);
      for (const label of ['Confirmed eligible', 'Initial', 'Active', 'Withdrawn', 'Declined', 'Unconfirmed', 'Academically invalid', 'Demand details']) assert.ok(open.includes(label), label);
      assert.doesNotMatch(open, />Removed<|WITHDRAWN-ID|DECLINED-ID/);
      const closed = draw({ ...period, status: 'REQUESTS_CLOSED' });
      assert.match(closed, /Open enrollment confirmation/);
      assert.match(closed, /Student IDs/); assert.match(closed, /61-10001, 61-10002, 61-10003/);
      assert.match(closed, /WITHDRAWN-ID/); assert.match(closed, /DECLINED-ID/);
      const expired = draw({ ...period, qaClock: true, qaServerTime: period.requestsClose });
      assert.match(expired, /Student IDs/); assert.doesNotMatch(expired, /Request details/);
    });
    await t.test('coordinator sees demand, authorization and activity controls', () => {
      const p = { ...period, status: 'DRAFT', policy: {}, revision: 0 };
      const html = render('coordinator', [result({ periods: [p] }), result({ terms: [] }), result({ period: p, listings: [], demand: { courses: [], graduationUrgency: 'Urgency unavailable' } }), result({ policies: [] })]);
      for (const text of ['When can students select courses?', 'Student selections', 'Previous summer petitions', 'Publication is blocked']) assert.ok(html.includes(text), text);
    });
    await t.test('coordinator catalog uses standard ten-course pages with Previous and Next', () => {
      const p = { ...period, status: 'DRAFT', policy: {}, revision: 0 };
      const listings = Array.from({ length: 24 }, (_, i) => ({ _id: 'catalog-' + i, included: false, course: { code: 'CAT' + i, name: 'Catalog course ' + i, creditHours: 3 } }));
      const html = render('coordinator', [result({ periods: [p] }), result({ terms: [] }), result({ period: p, listings, demand: { courses: [] } }), result({ policies: [] })]);
      for (const row of listings) assert.ok(html.includes(row.course.code));
      assert.equal((html.match(/table-page-hidden/g) || []).length, 14);
      assert.match(html, />Previous</); assert.match(html, />Next</);
      assert.doesNotMatch(html, /Load available courses|Refresh course list|Fees &amp; schedule|Proposed start|Proposed sessions/);
    });
    await t.test('published view retains previous petitions and exposes lifecycle management tabs', () => {
      const previous = { ...period, _id: 'previous', status: 'FINALIZED', term: { academicYear: '2089/2090' } };
      const html = render('coordinator', [result({ periods: [period, previous] }), result({ terms: [] }), result({ period, listings: [], demand: { courses: [] } }), result({ policies: [] })]);
      assert.match(html, /Summer 2089 \/ 2090/); assert.match(html, /View petition/);
      assert.match(html, /Activity history/); assert.match(html, /Courses and decisions/); assert.match(html, /Close submissions/);
    });
    await t.test('QA time controls appear only for the coordinator', () => {
      const p = { ...period, qaClock: true, qaServerTime: '2091-06-01T08:00:00Z', policy: {}, revision: 0 };
      const staff = render('coordinator', [result({ periods: [p] }), result({ terms: [] }), result({ period: p, listings: [], demand: { courses: [] } }), result({ policies: [] })]);
      assert.match(staff, /QA testing clock/); assert.match(staff, /Deliver QA notifications/);
      const student = render('advising_student', [result({ periods: [p] }), result([]), result({ period: p, courses: [course], creditHours: { used: 0, limit: 10, remaining: 10 } })]);
      assert.doesNotMatch(student, /QA testing clock|Move past submission|Deliver QA notifications/);
    });
    await t.test('draft setup uses two plain steps and excludes testing tools outside QA', () => {
      const p = { ...period, _id: '55943345cace08ba17d9c028', status: 'DRAFT', policy: { reference: 'Approved test policy', goodStandingHours: 10, probationHours: 6 }, revision: 0 };
      const html = render('coordinator', [result({ periods: [p] }), result({ terms: [] }), result({ period: p, listings: [], demand: { courses: [], graduationUrgency: 'Unavailable' } }), result({ policies: [{ id: 'approved', ...p.policy }] })]);
      for (const label of ['Summer 2090 / 2091', 'Choose summer courses', 'Selected only', '1. Choose courses', '2. Dates &amp; publish', 'Continue to dates']) assert.ok(html.includes(label), label);
      assert.equal((html.match(/type="date"/g) || []).length, 4); assert.doesNotMatch(html, /datetime-local|Credit hour rules|Select an approved policy|Students can confirm/);
      assert.match(html, /aria-current="step"/);
      assert.doesNotMatch(html, /Dates and deadlines|Awaiting decisions|Testing tools|Hana|Abdullah|Generate catalog|Authorized course list|Â/);
      assert.match(html, /<div hidden=""><[^>]*class="panel/);

    });
    await t.test('all supported phases retain visible transition, proposal, review and transfer controls', () => {
      for (const [status, action] of [['REQUESTS_OPEN','Close submissions'],['REQUESTS_CLOSED','Open enrollment confirmation'],['CONFIRMATION_OPEN','Start coordinator review'],['UNDER_REVIEW','Finalize decisions'],['FINALIZED',null]]) {
        const p = { ...period, status, revision: 0 };
        const listing = { ...course, included: true, decision: status === 'FINALIZED' ? 'Approved' : 'Pending' };
        const html = render('coordinator', [result({ periods: [p] }), result({ terms: [] }), result({ period: p, listings: [listing], demand: { courses: [] } }), result({ policies: [] })], null, 'prepare');
        assert.doesNotMatch(html, /id="summer-panel-prepare"[^>]*hidden/);
        if (action) assert.ok(html.includes(action), status);
        if (['REQUESTS_OPEN','REQUESTS_CLOSED'].includes(status)) assert.match(html, /Edit proposal/);
        else assert.doesNotMatch(html, /Edit proposal/);
        if (status === 'UNDER_REVIEW') { assert.match(html, />Approve</); assert.match(html, />Reject</); }
        if (status === 'FINALIZED') { assert.match(html, /Transfer to offering drafts/); assert.doesNotMatch(html, /summer-next-action/); }
      }
    });
    await t.test('students can revisit confirmation choices before the confirmation deadline', () => {
      const p = { ...period, status: 'CONFIRMATION_OPEN' };
      const html = render('normal_student', [result({ periods: [p] }), result([]), result({ period: p, courses: [{ ...course, request: { status: 'Confirmed' } }], creditHours: { used: 3, limit: 5, remaining: 2 } })], 2);
      assert.match(html, /Review confirmation choices/);
    });
    await t.test('empty and failed loading states are explicit', () => {
      assert.match(render('normal_student', [result({ periods: [] }), result([])]), /No summer request periods available/);
      assert.match(render('normal_student', [{ data: null, loading: false, error: new Error('Service unavailable') }, result([])]), /Service unavailable/);
    });
  } finally { delete globalThis.__summerTab; delete globalThis.__summerViewStage; delete globalThis.__summerResourceQueue; await server.close(); }
});
