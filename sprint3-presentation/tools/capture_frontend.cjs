// Presentation-only capture: real React components, mocked API, no database or email.
const { resolve, join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { mkdirSync } = require('node:fs');
const root = resolve(__dirname, '../..');
const { browserHarness, freePort } = require(join(root, 'frontend/tests/browserHarness.cjs'));
const assets = join(root, 'sprint3-presentation/assets');
mkdirSync(assets, { recursive: true });
const browser = browserHarness(assets);
let vite;
async function main() {
  const { createServer } = await import(pathToFileURL(join(root, 'frontend/node_modules/vite/dist/node/index.js')).href);
  vite = await createServer({ root: join(root, 'frontend'), configFile: false, envDir: assets, logLevel: 'error', server: { host: '127.0.0.1', port: await freePort(), strictPort: true, hmr: false } });
  await vite.listen();
  await browser.connect();
  const page = await browser.newPage(`http://127.0.0.1:${vite.config.server.port}/`);
  await page.contains('Welcome back');
  await page.evaluate(`(async () => {
    const React = (await import('/node_modules/.vite/deps/react.js')).default;
    const { createRoot } = (await import('/node_modules/.vite/deps/react-dom_client.js')).default;
    const { ThemeProvider } = await import('/node_modules/.vite/deps/@mui_material.js');
    const { universityTheme } = await import('/src/theme.js');
    const { BackOnTrackStudent } = await import('/src/backOnTrack.jsx');
    const { SummerRequests } = await import('/src/summerRequests.jsx');
    document.querySelector('#root').remove();
    const host = document.createElement('main'); host.className = 'portal-app'; host.style.cssText = 'padding:32px;max-width:1440px;margin:auto'; document.body.append(host);
    const root = createRoot(host);
    const recovery = {
      academic: { cumulativeGpa: 3.8, latestTerm: { gpa: 3.6, label: 'Winter 2089/2090' }, standing: 'Probation' },
      supportCase: { status: 'open', advisor: { name: 'Case Advisor' }, checkIn: { updatedAt: '2089-12-20', categories: ['study_habits'] } },
      path: { clearedCount: 0, total: 1, items: [{ reason: 'transfer', label: 'Transfer', target: 'Review transferred courses' }] },
      plan: [{ id: 'step', title: 'Revise MATH203', deadline: '2090-01-30', status: 'in_progress' }],
      activity: [{ id: 'case-opened', at: '2089-12-20T09:00:00Z', label: 'Support requested' }], meetingsHeld: 0, checkInCategories: []
    };
    window.showRecovery = () => root.render(React.createElement(ThemeProvider, { theme: universityTheme }, React.createElement(BackOnTrackStudent, { ctx: { role: 'advising_student', api: async () => recovery, notify() {}, go() {} } })));
    const period = { _id: 'demo-period', status: 'FINALIZED', term: { academicYear: '2090/2091' }, requestsOpen: '2091-06-01Z', requestsClose: '2091-06-10Z', confirmationOpen: '2091-06-11Z', confirmationClose: '2091-06-20Z', revision: 10,
      policy: { reference: 'Synthetic test policy only', goodStandingHours: 5, probationHours: 3 } };
    const listings = ['DEMO101', 'DEMO102'].map((code, i) => ({ _id: 'listing-' + i, course: { code, name: 'Summer ' + code, creditHours: 2 }, included: true, decision: i ? 'Rejected' : 'Approved', rejectionReason: i ? 'Insufficient confirmed demand' : '', offering: i ? null : 'draft', proposal: {} }));
    const demand = { calculatedAt: '2091-06-21T10:00:00Z', graduationUrgency: null, courses: listings.map((l, i) => ({ listingId: l._id, course: l.course, initial: 1, active: i ? 0 : 1, confirmed: i ? 0 : 1, declined: i ? 1 : 0, withdrawn: 0, unconfirmed: 0, invalid: 0, decision: l.decision, preferenceDistribution: i ? {} : {1: 1}, graduationEvidence: [], students: [{ studentId: '99-10000', requestId: 'request-' + i, bucket: i ? 'declined' : 'confirmed', preference: i ? null : 1, reasons: [] }] })) };
    window.showSummer = () => root.render(React.createElement(ThemeProvider, { theme: universityTheme }, React.createElement(SummerRequests, { ctx: { role: 'coordinator', api: async path => path === '/terms' ? [] : path.endsWith('/policies') ? { policies: [] } : path.endsWith('/periods') ? { periods: [period] } : { period, listings, demand } } })));
    window.showRecovery();
  })()`);
  await page.contains('Recovery activity');
  await page.screenshot('back-on-track-react');
  await page.evaluate('window.showSummer()');
  await page.contains('CONFIRMED ELIGIBLE');
  await page.screenshot('summer-demand-react');
  if (browser.errors.length) throw new Error(browser.errors.join('; '));
  console.log('Captured actual React components with synthetic data. No backend, database or mail service used.');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await browser.close(); if (vite) await vite.close(); });
