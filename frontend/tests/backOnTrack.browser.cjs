// Browser smoke test with synthetic API data. Requires the local Vite server.
const assert = require("node:assert/strict");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { browserHarness } = require("./browserHarness.cjs");

async function main() {
    const harness = browserHarness(mkdtempSync(join(tmpdir(), "matrix-back-on-track-")));
    let page;
    try {
        await harness.connect();
        page = await harness.newPage(process.env.FRONTEND_URL || "http://localhost:5173/");
        await page.contains("Welcome back");
        await page.evaluate(`(async () => {
            const React = (await import('/node_modules/.vite/deps/react.js')).default;
            const { createRoot } = (await import('/node_modules/.vite/deps/react-dom_client.js')).default;
            const { ThemeProvider } = await import('/node_modules/.vite/deps/@mui_material.js');
            const { universityTheme } = await import('/src/theme.js');
            const features = await import('/src/backOnTrack.jsx');
            document.querySelector('#root').remove();
            const host = document.createElement('main');
            host.className = 'portal-app';
            host.style.padding = '24px';
            document.body.append(host);
            const root = createRoot(host);
            const meeting = { start: '2090-01-02T09:00:00Z', location: 'Room 1' };
            const cases = [
                { id: 'a', status: 'open', student: { name: 'Mona Test', studentId: '99-10001' } },
                { id: 'b', status: 'open', student: { name: 'Omar Test', studentId: '99-10002' }, nextMeeting: meeting }
            ];
            const academic = { cumulativeGpa: 3.8, latestTerm: { gpa: 3.6, label: 'Winter 2089/2090' }, standing: 'Probation' };
            const supportCase = { status: 'open', advisor: { name: 'Case Advisor' }, checkIn: { updatedAt: '2089-12-20', categories: ['study_habits'] } };
            const path = { clearedCount: 0, total: 1, items: [{ reason: 'transfer', label: 'Transfer', target: 'Review transferred courses' }] };
            const plan = [{ id: 'step', title: 'Revise MATH203', deadline: '2090-01-30', status: 'not_started' }];
            const activity = [{ id: 'case-opened', at: '2089-12-20T09:00:00Z', label: 'Support requested' }];
            let reminderAt = null;
            let requested = false;
            let assignedAdvisor = null;
            const studentsResource = { data: { students: [
                { _id: 'a', studentId: '99-10001', major: 'CSEN', user: { fullName: 'Mona Test' } },
                { _id: 'b', studentId: '99-10002', major: 'DMET', user: { fullName: 'Omar Test' } }
            ] } };
            const runs = [];
            window.calls = [];
            const api = async (url, options = {}) => {
                window.calls.push({ url, body: options.body });
                if (url.endsWith('/advisor/cases')) return { cases };
                if (url.endsWith('/assignments')) return { assignments: [{ student: 'a', advisor: assignedAdvisor }] };
                if (url.endsWith('/advisors')) return { advisors: [{ id: 'advisor-a', fullName: 'Advisor Alpha', openCases: 0 }] };
                if (url.endsWith('/students/a/advisor')) { assignedAdvisor = { id: 'advisor-a', fullName: 'Advisor Alpha' }; return { success: true }; }
                if (url.endsWith('/statistics')) return { statistics: { checkInCategories: { study_habits: 0, time_management: 'fewer than 3' } } };
                if (url.endsWith('/monitoring/status')) return { status: runs[0] || { running: false }, history: runs };
                if (url.endsWith('/monitoring/preview')) return { preview: { id: 'preview', checked: 2, flagged: 1, offers: 1, emails: 1, advisorAlerts: 0, expiresAt: '2090-01-01T10:00:00Z' } };
                if (url.endsWith('/monitoring/run')) {
                    runs.push({ id: 'preview', status: 'completed', running: false, startedAt: '2090-01-01T09:00:00Z',
                        startedBy: 'Coordinator Test', summary: { offersCreated: 1, emailsSent: 1 } });
                    return { status: { running: true, progress: { checked: 0, total: 1 } } };
                }
                if (url.endsWith('/respond')) { reminderAt = new Date(Date.now() + 86400000).toISOString(); return { success: true }; }
                if (url.endsWith('/request-support')) { requested = true; return { success: true, caseId: 'new-case' }; }
                if (url.endsWith('/me')) {
                    if (window.screenMode === 'offer') return { academic, offer: reminderAt ? null : { id: 'offer', source: 'advisor_referral' }, offerReminderAt: reminderAt };
                    if (window.screenMode === 'request' && !requested) return { academic, canRequestSupport: true, path };
                    return { academic, activity, supportCase, path, plan, meetingsHeld: 0, checkInCategories: [] };
                }
                throw new Error('Unexpected API request ' + url);
            };
            window.renderBackOnTrack = mode => {
                window.screenMode = mode;
                const Screen = mode === 'advisor' ? features.BackOnTrackCases : ['coordinator', 'administrator'].includes(mode)
                    ? features.BackOnTrackManagement : features.BackOnTrackStudent;
                root.render(React.createElement(ThemeProvider, { theme: universityTheme },
                    React.createElement(Screen, { key: mode, studentsResource, ctx: { role: mode, api, notify() {}, go(...args) { window.destination = args; } } })));
            };
            window.renderBackOnTrack('student');
        })()`);
        await page.contains("Academic recovery targets");
        assert.equal(await page.evaluate("document.querySelectorAll('.bot-steps li').length"), 4);
        await page.contains("3.80");
        await page.contains("Due 30 Jan 2090");
        await page.contains("Recovery activity");
        await page.contains("Support requested");
        assert.equal(await page.evaluate("document.body.innerText.includes('GPA recovery simulator')"), false);
        await page.button("Book a meeting");
        assert.deepEqual(await page.evaluate("window.destination"), ["appointments", "back-on-track"]);
        await page.viewport(390);
        assert.equal(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
        await page.evaluate("window.renderBackOnTrack('request')");
        await page.contains("Academic recovery targets");
        await page.viewport(1440);
        assert.equal(await page.evaluate(`(() => {
            const layout = document.querySelector('.bot-layout');
            return Math.abs(layout.clientWidth - layout.querySelector('.bot-main').clientWidth) < 2;
        })()`), true);
        await page.button("Request support");
        await page.contains("Request Back on Track support");
        assert.equal(await page.evaluate("window.calls.some(call => call.url.endsWith('/request-support'))"), false);
        await page.button("Send request");
        await page.contains("Recovery activity");
        await page.wait("window.calls.some(call => call.url.endsWith('/request-support'))");
        await page.evaluate("window.renderBackOnTrack('offer')");
        await page.button("Remind me later");
        await page.contains("Your support offer will return");
        assert.equal(await page.evaluate("window.calls.find(call => call.url.endsWith('/respond')).body.decision"), "remind");
        await page.viewport(1440);

        await page.evaluate("window.renderBackOnTrack('advisor')");
        await page.contains("MONA TEST");
        await page.evaluate("document.querySelectorAll('.bot-queue-metrics button')[1].click()");
        await page.wait("!document.body.innerText.includes('MONA TEST') && document.body.innerText.includes('OMAR TEST')");
        await page.input('input[type="search"]', "99-10001");
        await page.contains("No cases match these filters.");

        await page.evaluate("window.renderBackOnTrack('coordinator')");
        assert.deepEqual(await page.evaluate(`(async () => {
            for (let i = 0; i < 50 && !document.querySelector('.bot-check-in-counts'); i++) await new Promise(resolve => setTimeout(resolve, 20));
            return [...document.querySelectorAll('.bot-check-in-counts dd')].map(node => node.textContent);
        })()`), ["0", "Fewer than 3"]);
        await page.button("Academic monitoring");
        await page.button("Preview monitoring");
        await page.contains("Up to 1 warning emails");
        assert.equal(await page.evaluate("window.calls.some(call => call.url.endsWith('/monitoring/run'))"), false);
        await page.button("Confirm and run");
        await page.contains("Coordinator Test");
        assert.deepEqual(await page.evaluate("window.calls.find(call => call.url.endsWith('/monitoring/run')).body"), { previewId: "preview", confirmed: true });
        assert.equal(await page.evaluate("document.body.innerText.includes('Student assignments')"), false);

        await page.evaluate("window.renderBackOnTrack('administrator')");
        await page.button("Student assignments");
        await page.contains("Active cases");
        assert.equal(await page.evaluate("document.querySelector('h1').compareDocumentPosition(document.querySelector('[role=tablist]')) & Node.DOCUMENT_POSITION_FOLLOWING"), 4);
        await page.wait("!document.querySelector('[aria-label=\"Select Omar Test\"]')");
        await page.input('input[type="search"]', "99-10001");
        await page.button("Select Mona Test");
        await page.contains("Not assigned");
        await page.evaluate("document.querySelectorAll('.bot-assignment-filters button')[1].click()");
        await page.evaluate("document.querySelector('.bot-advisor-options input[value=advisor-a]').click()");
        await page.button("Assign advisor");
        await page.contains("No matching students");
        await page.evaluate("document.querySelectorAll('.bot-assignment-filters button')[2].click()");
        await page.wait("[...document.querySelectorAll('.bot-assignment-profile ~ dl dd')].some(el => el.textContent === 'Advisor Alpha')");
        assert.equal(await page.evaluate("document.querySelector('input[type=search]').value"), "99-10001");
        assert.equal(await page.evaluate("document.querySelector('.bot-assignment-student[aria-pressed=true]').getAttribute('aria-label')"), "Select Mona Test");
        console.log("Back on Track student, advisor and coordinator browser checks passed.");
    } catch (error) {
        console.error(await page?.evaluate('document.body.innerText'));
        console.error(harness.errors);
        throw error;
    } finally {
        await harness.close();
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
