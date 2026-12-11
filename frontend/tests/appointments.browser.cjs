// Optional local browser smoke test. Uses synthetic API responses, no accounts,
// passwords, database connection or external mail. Requires Chrome on Windows
// and the running Vite dev server (FRONTEND_URL can override its URL).
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const output = path.resolve(__dirname, '../../.cache/appointments-browser');
fs.mkdirSync(output, { recursive: true });
const profile = fs.mkdtempSync(path.join(output, 'profile-'));
const executable = process.env.BROWSER_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = spawn(executable, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-pipe', `--user-data-dir=${profile}`],
  { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const pending = new Map();
let sequence = 0, buffer = '', sessionId;
browser.stdio[4].on('data', chunk => {
  buffer += chunk.toString();
  let index;
  while ((index = buffer.indexOf('\0')) >= 0) {
    const message = JSON.parse(buffer.slice(0, index)); buffer = buffer.slice(index + 1);
    if (pending.has(message.id)) {
      const { resolve, reject, timer } = pending.get(message.id); clearTimeout(timer); pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error))); else resolve(message.result);
    }
  }
});
function send(method, params = {}, target = sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 20000);
    pending.set(id, { resolve, reject, timer });
    browser.stdio[3].write(JSON.stringify({ id, method, params, ...(target ? { sessionId: target } : {}) }) + '\0');
  });
}
async function evaluate(expression) {
  const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  return response.result.value;
}
async function waitFor(expression) {
  for (let i = 0; i < 100; i++) {
    if (await evaluate(expression)) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`UI condition failed: ${expression}\n${await evaluate('document.body.innerText')}`);
}
const click = (label, scope = 'document') => evaluate(`(() => {
  const element = [...${scope}.querySelectorAll('button')].find(button => button.textContent.trim() === ${JSON.stringify(label)});
  if (!element) throw new Error('Button missing: ' + ${JSON.stringify(label)}); element.click();
})()`);
async function typeReason(text) {
  await evaluate(`document.querySelector('textarea').focus()`);
  await send('Input.insertText', { text });
}
async function screenshot(name) {
  const { data } = await send('Page.captureScreenshot', { captureBeyondViewport: true });
  fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(data, 'base64'));
}

(async () => {
  try {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, null);
    ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }, null));
    await send('Page.enable');
    await send('Page.navigate', { url: process.env.FRONTEND_URL || 'http://127.0.0.1:5173/' });
    await waitFor(`document.querySelector('h1')?.textContent === 'Welcome back'`);
    assert.equal(await evaluate(`document.body.innerText.includes('Open sample preview')`), false);
    await evaluate(`(async () => {
      const React = (await import('/node_modules/.vite/deps/react.js')).default;
      const { createRoot } = (await import('/node_modules/.vite/deps/react-dom_client.js')).default;
      const { ThemeProvider } = await import('/node_modules/.vite/deps/@mui_material.js');
      const { universityTheme } = await import('/src/theme.js');
      const { AdvisingAppointments } = await import('/src/appointments.jsx');
      document.getElementById('root').remove();
      const target = document.createElement('main'); target.style.cssText = 'padding:24px;max-width:1400px;margin:auto'; document.body.append(target);
      const root = createRoot(target);
      const template = { advisorName: 'Dr. Test Advisor', studentName: 'Test Student', studentId: '99-10001', timeZone: 'Africa/Cairo',
        duration: 20, location: 'C3.201', reason: 'Discuss courses', status: 'Confirmed' };
      window.testData = { calls: [], appointments: [], hours: [], slots: [0, 1, 2].map(i => ({ ...template, status: undefined, studentName: undefined, _id: 'slot-' + i,
        startsAt: new Date(Date.UTC(2090, 0, 2, 7, i * 20)).toISOString(), endsAt: new Date(Date.UTC(2090, 0, 2, 7, i * 20 + 20)).toISOString(), available: true })) };
      window.renderRole = role => {
        const api = async (url, options = {}) => {
          window.testData.calls.push({ url, ...options });
          const data = window.testData;
          if (url === '/calendar/personal') return { message: 'Calendar export verified.' };
          if (url.includes('/availability')) return { advisor: { fullName: template.advisorName }, timeZone: 'Africa/Cairo', from: '2090-01-02', to: '2090-01-02',
            hours: data.hours, slots: data.slots.filter(slot => role === 'advisor' || slot.available) };
          if (options.method === 'POST' && url.endsWith('/cancel')) {
            const appointment = data.appointments.find(item => url.includes(item._id));
            appointment.status = 'Cancelled'; appointment.cancellationReason = options.body.reason;
            return { message: 'Appointment cancelled.' };
          }
          if (url.endsWith('/office-hours') && options.method === 'POST') {
            data.hours.push({ _id: 'hours-1', timeZone: 'Africa/Cairo', ...options.body });
            return { message: 'Office hours saved.' };
          }
          if (options.method === 'POST') {
            const slot = data.slots.find(item => item._id === options.body.slotId); slot.available = false;
            const appointment = { ...slot, ...template, slotId: slot._id, _id: 'meeting-1', reason: options.body.reason }; data.appointments.push(appointment);
            return { appointment, message: 'Your appointment is confirmed.' };
          }
          return { appointments: data.appointments, timeZone: 'Africa/Cairo' };
        };
        root.render(React.createElement(ThemeProvider, { theme: universityTheme }, React.createElement(AdvisingAppointments, { key: role, ctx: {
          role, api, notify: message => { window.lastToast = message; }, user: { fullName: role },
        } })));
      };
      window.renderRole('advising_student');
    })()`);
    await waitFor(`document.body.innerText.includes('Dr. Test Advisor')`);
    assert.equal(await evaluate(`document.querySelectorAll('.booking-calendar button[aria-pressed=true]').length`), 1);
    assert.equal(await evaluate(`document.querySelectorAll('.appointment-slot-table').length`), 0);
    await screenshot('student-booking-desktop');
    await evaluate(`document.querySelector('.booking-time-grid button:not(:disabled)').click()`);
    await click('Continue \u2192');
    await waitFor(`!!document.querySelector('.booking-review textarea')`);
    await typeReason('Discuss course prerequisites');
    await click('Confirm appointment');
    await waitFor(`document.body.innerText.includes('Appointment confirmed')`);
    await click('View my appointments');
    await waitFor(`document.body.innerText.includes('Discuss course prerequisites')`);
    assert.equal(await evaluate('window.lastToast'), 'Your appointment is confirmed.');
    await screenshot('student-confirmation');
    await click('Add to calendar');
    await waitFor(`window.lastToast === 'Calendar export verified.'`);
    assert.equal(await evaluate(`window.testData.calls.find(call => call.url === '/calendar/personal').body.target.kind`), 'appointment');
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    await evaluate(`window.renderRole('advisor')`);
    await waitFor(`document.body.innerText.includes('Upcoming appointments') && document.body.innerText.includes('Test Student')`);
    await evaluate(`document.querySelector('.ac-agenda button').click()`);
    await waitFor(`!!document.querySelector('.ac-item[data-kind=Confirmed] button')`);
    await screenshot('advisor-day');
    await click('Week'); await waitFor(`document.querySelectorAll('.ac-day').length === 7`);
    await click('Month'); await waitFor(`!!document.querySelector('.ac-grid.month')`);
    await click('Day');
    await evaluate(`document.querySelector('.ac-item[data-kind=Confirmed] button').click()`);
    await click('Cancel appointment');
    await waitFor(`!!document.querySelector('[role="dialog"] textarea')`);
    await click('Cancel appointment', `[...document.querySelectorAll('[role="dialog"]')].at(-1)`);
    assert.equal(await evaluate(`window.testData.calls.filter(call => call.url.endsWith('/cancel')).length`), 0);
    await evaluate(`document.querySelector('textarea').focus()`); await send('Input.insertText', {text:'Department meeting'});
    await click('Cancel appointment', `[...document.querySelectorAll('[role="dialog"]')].at(-1)`);
    await waitFor(`!document.querySelector('textarea') && window.testData.appointments[0].status === 'Cancelled'`);
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.ac-modes button'), b => b.textContent)`), ['Day','Week','Month']);
    await waitFor(`!!document.querySelector('.ac-item[data-kind=Cancelled]')`);
    await click('Set availability');
    await waitFor(`!!document.querySelector('.ac-hours button')`);
    await evaluate(`document.querySelector('.ac-hours button').click()`);
    await waitFor(`!!document.querySelector('[role="dialog"] input[type="date"]')`);
    await click('Save');
    await waitFor(`!document.querySelector('form input[type="date"]') && window.testData.hours.length === 1`);
    assert.equal(await evaluate('typeof window.testData.hours[0].day'), 'number');
    await screenshot('advisor-office-hours');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await evaluate(`document.querySelector('.ac-close').click()`);
    await click('Day');
    await waitFor(`!!document.querySelector('.ac-track')`);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= 390'), 'Advisor calendar overflows mobile viewport');
    await screenshot('advisor-mobile');
    await evaluate(`window.renderRole('normal_student')`);
    await waitFor(`document.body.innerText.includes('Dr. Test Advisor')`);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= 390'), 'The page overflows the mobile viewport');
    await screenshot('student-mobile');
    console.log('Browser smoke passed: sign-in button removal, direct booking, history, required cancellation reason, advisor office hours and mobile layout.');
    console.log('Screenshots: ' + output);
  } finally {
    try { await send('Browser.close', {}, null); } catch { browser.kill(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
