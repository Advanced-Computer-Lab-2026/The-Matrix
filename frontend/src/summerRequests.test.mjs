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
      if (id.replaceAll('\\', '/').endsWith('/src/components.jsx')) return code.replace('export function useResource(', 'function originalUseResource(') + '\nexport function useResource(loader) { loader(new AbortController().signal); return globalThis.__summerResourceQueue.shift(); }';
    } }] });
  try {
    const { SummerRequests } = await server.ssrLoadModule('/src/summerRequests.jsx');
    const period = { _id: 'period', status: 'REQUESTS_OPEN', term: { academicYear: '2090/2091' }, requestsOpen: '2000-01-01Z', requestsClose: '2100-01-01Z', confirmationOpen: '2001-01-01Z', confirmationClose: '2101-01-01Z', policyReference: 'Synthetic policy' };
    const course = { _id: 'listing', course: { code: 'TEST101', name: 'Synthetic course', creditHours: 3, prerequisites: [{ code: 'PRE101' }] }, eligibility: { eligible: true, conditional: false, reasons: [], conditions: [] }, conditions: ['Final fees are unavailable.'], decision: 'Pending', request: null };
    const result = data => ({ data, loading: false, error: null, reload() {} });
    const calls = [];
    const render = (role, resources) => { globalThis.__summerResourceQueue = resources; return renderToStaticMarkup(React.createElement(SummerRequests, { ctx: { role, api(path) { calls.push(path); return Promise.resolve({}); } } })); };
    await t.test('student sees eligible courses and credit totals without administrative or public demand controls', () => {
      const html = render('normal_student', [result({ periods: [period] }), result([]), result({ period, courses: [course], creditHours: { used: 0, limit: 5, remaining: 5 } })]);
      for (const text of ['TEST101', 'PRE101', 'Request course', 'My Summer Requests', 'Your summer credit hours', 'Cairo time']) assert.ok(html.includes(text), text);
      assert.doesNotMatch(html, /Create Petition|Add Course|Confirmed eligible demand|Authorize|Generate catalog|Prepare period/);
      assert.ok(calls.includes('/summer-requests/periods/period/me'));
    });
    await t.test('confirmation displays provisional details and only existing-request actions', () => {
      const p = { ...period, status: 'CONFIRMATION_OPEN' };
      const html = render('advising_student', [result({ periods: [p] }), result([]), result({ period: p, courses: [{ ...course, request: { status: 'Requested', preference: 1 } }], creditHours: { used: 3, limit: 5, remaining: 2 } })]);
      assert.match(html, /Confirm interest/); assert.match(html, /Decline/); assert.match(html, /Final fees are unavailable/);
      assert.doesNotMatch(html, />Withdraw</);
      assert.match(html, /<button\b[^>]*disabled=""[^>]*>Request course</);
    });
    await t.test('ineligible existing requests retain clear reasons', () => {
      const c = { ...course, request: { status: 'Requested', preference: 1 }, eligibility: { eligible: false, conditional: false, reasons: ['Complete prerequisite PRE101 first.'], conditions: [] } };
      const html = render('normal_student', [result({ periods: [period] }), result([]), result({ period, courses: [c], creditHours: { used: 3, limit: 5, remaining: 2 } })]);
      assert.match(html, /Complete prerequisite PRE101 first/); assert.match(html, /My Summer Requests/);
    });
    await t.test('coordinator sees demand, authorization and activity controls', () => {
      const p = { ...period, status: 'DRAFT', policy: {}, revision: 0 };
      const html = render('coordinator', [result({ periods: [p] }), result({ terms: [] }), result({ period: p, listings: [], demand: { courses: [], graduationUrgency: 'Urgency unavailable' } }), result({ activities: [], total: 0 }), result({ policies: [] })]);
      for (const text of ['Period configuration', 'Approved summer policy', 'Generate catalog candidates', 'Confirmed eligible demand', 'Activity history', 'Urgency unavailable', 'Publication is blocked']) assert.ok(html.includes(text), text);
    });
    await t.test('QA time controls appear only for the coordinator', () => {
      const p = { ...period, qaClock: true, qaServerTime: '2091-06-01T08:00:00Z', policy: {}, revision: 0 };
      const staff = render('coordinator', [result({ periods: [p] }), result({ terms: [] }), result({ period: p, listings: [], demand: { courses: [] } }), result({ activities: [], total: 0 }), result({ policies: [] })]);
      assert.match(staff, /QA testing clock/); assert.match(staff, /Deliver QA notifications/);
      const student = render('advising_student', [result({ periods: [p] }), result([]), result({ period: p, courses: [course], creditHours: { used: 0, limit: 10, remaining: 10 } })]);
      assert.doesNotMatch(student, /QA testing clock|Move past submission|Deliver QA notifications/);
    });
    await t.test('empty and failed loading states are explicit', () => {
      assert.match(render('normal_student', [result({ periods: [] }), result([])]), /No summer request periods available/);
      assert.match(render('normal_student', [{ data: null, loading: false, error: new Error('Service unavailable') }, result([])]), /Service unavailable/);
    });
  } finally { delete globalThis.__summerResourceQueue; await server.close(); }
});
