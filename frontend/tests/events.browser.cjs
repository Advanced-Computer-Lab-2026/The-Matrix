// Runs the real app, auth, Events and Jobs APIs on a disposable MongoDB database.
// Never reads database credentials or connects to the application's configured DB.
// Run: node frontend/tests/events.browser.cjs (Chrome and installed dependencies required).
const { spawn } = require('node:child_process');
const { createRequire } = require('node:module');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const backendRequire = createRequire(path.resolve(__dirname, '../../backend/package.json'));
const mongoose = backendRequire('mongoose');
const { MongoMemoryServer } = backendRequire('mongodb-memory-server');
const bcrypt = backendRequire('bcryptjs');
const User = backendRequire('./models/User');
const Student = backendRequire('./models/Student');
const CampusEvent = backendRequire('./models/CampusEvent');
const EventFavorite = backendRequire('./models/EventFavorite');
const JobPosting = backendRequire('./models/JobPosting');
const root = path.resolve(__dirname, '../..');
const output = path.join(root, '.cache/events-browser');
fs.mkdirSync(output, { recursive: true });
const children = [];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let database, browser, sessionId, sequence = 0, buffer = '';
const pending = new Map();
const runtimeErrors = [];
const serverLog = [];
const launch = (executable, args, options = {}) => {
  const child = spawn(executable, args, { windowsHide: true, stdio: 'ignore', ...options });
  children.push(child);
  return child;
};
const freePort = () => new Promise(resolve => {
  const server = net.createServer();
  server.listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(() => resolve(port)); });
});
async function ready(url) {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await pause(250);
  }
  throw new Error(`Server unavailable: ${url}\n${serverLog.join('')}`);
}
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
  for (let i = 0; i < 150; i++) {
    if (await evaluate(`Boolean(${expression})`)) return;
    await pause(100);
  }
  throw new Error(`UI condition failed: ${expression}\n${await evaluate('document.body.innerText')}`);
}
const click = label => evaluate(`(() => {
  const element = [...document.querySelectorAll('button, [role="menuitem"]')]
    .find(button => button.getClientRects().length && button.textContent.trim() === ${JSON.stringify(label)});
  if (!element) throw new Error('Button missing: ' + ${JSON.stringify(label)});
  element.click();
})()`);
const select = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
async function type(selector, text) {
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
  await send('Input.insertText', { text });
}
async function key(key, code = key) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: key === 'Enter' ? 13 : key === 'Tab' ? 9 : 32 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code });
}
async function screenshot(name) {
  const { data } = await send('Page.captureScreenshot', { captureBeyondViewport: true });
  fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(data, 'base64'));
}
async function installFavoriteTransport() {
  await evaluate(`window.eventsOriginalFetch ??= window.fetch; window.fetch = async (...args) => {
    if (String(args[0]).endsWith('/favorite')) {
      if (window.eventsFailNext) { window.eventsFailNext = false; return new Response(JSON.stringify({ message: 'Test failure' }), { status: 500, headers: { 'Content-Type': 'application/json' } }); }
      await new Promise(resolve => setTimeout(resolve, 800));
    }
    return window.eventsOriginalFetch(...args);
  }`);
}

(async () => {
  try {
    database = await MongoMemoryServer.create({ binary: { downloadDir: path.join(root, '.cache/mongodb') } });
    const uri = database.getUri('events_qa');
    await mongoose.connect(uri);
    await Promise.all([User, Student, CampusEvent, EventFavorite, JobPosting].map(model => model.init()));
    const password = 'Events-test-' + randomUUID();
    const passwordHash = await bcrypt.hash(password, 4);
    const users = {};
    for (const [name, role] of Object.entries({ student: 'normal_student', other: 'advising_student', admin: 'administrator', advisor: 'advisor' })) {
      users[name] = await User.create({ fullName: `Events QA ${name}`, role, password: passwordHash,
        email: `${name}@${role.endsWith('_student') ? 'student.' : ''}guc.edu.eg` });
    }
    for (const [index, name] of ['student', 'other'].entries()) {
      await Student.create({ user: users[name]._id, studentId: `99-1000${index}`, studentType: name === 'student' ? 'normal' : 'advising',
        major: 'CSEN', currentSemester: 3, studyGroup: 1, gpa: 2, academicStanding: 'Good Academic Standing', workflowStatus: 'Draft' });
    }
    const future = offset => new Date(Date.now() + offset * 86400000);
    const job = await JobPosting.create({ type: 'event_usher', title: 'Career fair ushers', description: 'Welcome visitors and support the career fair.',
      eventName: 'Career Development Program', eventLocation: 'Social Hub, GUC Campus', eventDate: future(10), deadline: future(5), createdBy: users.admin._id });
    const template = { title: 'Career Development Program', organizer: 'Student Career & Alumni Development',
      description: 'Explore career opportunities and meet participating companies.\n\nBring your student ID and a copy of your CV.',
      location: 'Social Hub, GUC Campus', startsAt: future(10), endsAt: future(10.1), status: 'Published', audience: 'students', createdBy: users.admin._id };
    const poster = { contentType: 'image/jpeg', data: fs.readFileSync(path.join(root, 'frontend/public/event-posters/campus-open-day.jpg')) };
    const event = await CampusEvent.create({ ...template, poster, usherJob: job._id });
    const second = await CampusEvent.create({ ...template, title: 'Creative Coding Lab', postLayout: 'description_first', poster, startsAt: future(12), endsAt: future(12.1) });
    const past = await CampusEvent.create({ ...template, title: 'Past campus gathering', startsAt: future(-2), endsAt: future(-1) });
    const draft = await CampusEvent.create({ ...template, status: 'Draft', title: 'Private draft' });
    const archived = await CampusEvent.create({ ...template, status: 'Archived', title: 'Archived post' });
    const backendPort = await freePort();
    const frontendPort = await freePort();
    const backendUrl = `http://127.0.0.1:${backendPort}`;
    const frontendUrl = `http://127.0.0.1:${frontendPort}`;
    const server = launch(process.execPath, ['server.js'], { cwd: path.join(root, 'backend'), stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, MONGO_URI: uri, PORT: String(backendPort), JWT_SECRET: randomUUID(),
        SCHEDULED_JOBS_DISABLED: 'true', SUMMER_REQUESTS_ENABLED: 'false' } });
    server.stdout.on('data', chunk => serverLog.push(String(chunk)));
    server.stderr.on('data', chunk => serverLog.push(String(chunk)));
    launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(frontendPort), '--strictPort'],
      { cwd: path.join(root, 'frontend'), env: { ...process.env, API_PROXY_TARGET: backendUrl } });
    await Promise.all([ready(backendUrl), ready(frontendUrl)]);
    const tokens = {};
    async function api(name, method, url, body) {
      const response = await fetch(backendUrl + '/api' + url, { method, headers: { 'Content-Type': 'application/json',
        ...(tokens[name] ? { Authorization: `Bearer ${tokens[name]}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: response.status, body: await response.json() };
    }
    for (const name of Object.keys(users)) {
      const result = await api(null, 'POST', '/auth/login', { email: users[name].email, password });
      assert.equal(result.status, 200); tokens[name] = result.body.token;
    }
    const favoritePath = `/events/${event._id}/favorite`;
    assert.equal((await api(null, 'PUT', favoritePath)).status, 401);
    for (const name of ['admin', 'advisor']) {
      assert.equal((await api(name, 'PUT', favoritePath)).status, 403);
      assert.equal((await api(name, 'DELETE', favoritePath)).status, 403);
      assert.equal((await api(name, 'GET', '/events?view=favorites')).status, 403);
    }
    assert.equal((await api('student', 'PUT', '/events/invalid/favorite')).status, 400);
    assert.equal((await api('student', 'PUT', `/events/${new mongoose.Types.ObjectId()}/favorite`)).status, 404);
    for (const item of [draft, archived]) assert.equal((await api('student', 'PUT', `/events/${item._id}/favorite`)).status, 404);
    const results = await Promise.all(Array.from({ length: 6 }, () => api('student', 'PUT', favoritePath, { student: users.other._id })));
    assert.ok(results.every(result => result.status === 200));
    assert.equal(await EventFavorite.countDocuments({ student: users.student._id, event: event._id }), 1);
    assert.equal((await api('other', 'GET', '/events?view=favorites')).body.events.length, 0);
    assert.equal((await api('student', 'GET', `/events/${event._id}`)).body.event.isFavorite, true);
    assert.equal((await api('student', 'DELETE', favoritePath)).status, 200);
    assert.equal((await api('student', 'DELETE', favoritePath)).status, 200);
    assert.equal((await api('other', 'PUT', `/events/${past._id}/favorite`)).status, 200);
    assert.equal((await api('other', 'GET', '/events?view=favorites')).body.events[0]._id, String(past._id));
    await CampusEvent.updateOne({ _id: past._id }, { $set: { status: 'Archived' } });
    assert.equal((await api('other', 'GET', '/events?view=favorites')).body.events.length, 0);
    assert.equal((await api('other', 'DELETE', `/events/${past._id}/favorite`)).status, 200);
    await CampusEvent.updateOne({ _id: past._id }, { $set: { status: 'Published' } });
    console.log('PASS API: authentication, both student roles, account isolation, idempotent/concurrent saves, invalid IDs, private events and archived favorites.');

    browser = launch(process.env.BROWSER_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
      ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-pipe',
        '--user-data-dir=' + fs.mkdtempSync(path.join(output, 'profile-'))], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    browser.stdio[4].on('data', chunk => {
      buffer += chunk.toString(); let index;
      while ((index = buffer.indexOf('\0')) >= 0) {
        const message = JSON.parse(buffer.slice(0, index)); buffer = buffer.slice(index + 1);
        if (pending.has(message.id)) {
          const { resolve, reject, timer } = pending.get(message.id); clearTimeout(timer); pending.delete(message.id);
          message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result);
        }
        if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.text);
      }
    });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, null);
    ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }, null));
    await send('Runtime.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: frontendUrl });
    async function login(name = 'student') {
      await waitFor(`document.querySelector('input[type="email"]')`);
      await type('input[type="email"]', users[name].email);
      await type('input[type="password"]', password);
      await click('Sign in');
      await waitFor(`document.querySelector('.top-navigation')`);
      await select('.account-events');
      await waitFor(`document.querySelectorAll('.event-post').length === 2`);
      await installFavoriteTransport();
    }
    await login();
    const card = `#event-post-${event._id}`;
    const heart = `${card} .event-favorite`;
    assert.equal(await evaluate(`document.querySelectorAll('.event-post-actions button').length`), 1);
    await waitFor(`document.querySelector(${JSON.stringify(card + ' img')})?.naturalWidth > 0`);
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('.event-index')).display !== 'none'`), true);
    await screenshot('upcoming-desktop');
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
    const resting = await evaluate(`(() => { const card = document.querySelector(${JSON.stringify(card)}); const box = card.getBoundingClientRect();
      const style = getComputedStyle(card); return { x: box.x + 6, y: box.y + 6, height: box.height, border: style.borderColor,
        shadow: style.boxShadow, nextTop: document.querySelectorAll('.event-post')[1].offsetTop }; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: resting.x, y: resting.y });
    await pause(250);
    const hovered = await evaluate(`(() => { const card = document.querySelector(${JSON.stringify(card)}); const style = getComputedStyle(card);
      return { height: card.getBoundingClientRect().height, border: style.borderColor, shadow: style.boxShadow,
        transform: style.transform, nextTop: document.querySelectorAll('.event-post')[1].offsetTop }; })()`);
    assert.notEqual(hovered.border, resting.border);
    assert.notEqual(hovered.shadow, resting.shadow);
    assert.notEqual(hovered.transform, 'none');
    assert.equal(hovered.height, resting.height);
    assert.equal(hovered.nextTop, resting.nextTop);
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(card)})).transform`), 'none');
    await send('Emulation.setEmulatedMedia', { features: [] });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
    console.log('PASS hover: elevation, shadow and accent border without layout shifts; reduced-motion preference respected.');
    await click('Favorites');
    await waitFor(`document.body.innerText.includes('No favorite events yet.')`);
    assert.equal(await evaluate(`document.body.innerText.includes('Tap the heart')`), true);
    await click('Upcoming'); await waitFor(`document.querySelector(${JSON.stringify(heart)})`);
    await select(heart);
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(heart)}).getAttribute('aria-pressed')`), 'true');
    assert.equal(await EventFavorite.countDocuments({ student: users.student._id }), 0, 'UI updates before network completes');
    assert.equal(await evaluate(`Boolean(document.querySelector('.event-detail-shell'))`), false);
    await click('Favorites');
    await waitFor(`document.querySelector(${JSON.stringify(heart)})?.getAttribute('aria-disabled') === 'false'`);
    assert.equal(await evaluate(`document.querySelectorAll('.event-post').length`), 1, 'tab switches during saving retain the optimistic favorite');
    assert.equal(await EventFavorite.countDocuments({ student: users.student._id }), 1);
    await screenshot('favorites-desktop');
    await send('Page.reload');
    await login();
    await click('Favorites'); await waitFor(`document.querySelector(${JSON.stringify(heart)})`);
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(heart)}).getAttribute('aria-pressed')`), 'true');
    await select('#portal-account-trigger'); await click('Log out');
    await login(); await click('Favorites'); await waitFor(`document.querySelector(${JSON.stringify(heart)})`);
    console.log('PASS persistence: immediate filled heart, no card navigation, Favorites during saving, refresh/re-login and logout/re-login against MongoDB.');

    await evaluate(`window.eventsFailNext = true`);
    await select(heart);
    await waitFor(`document.body.innerText.includes('Your favorite change could not be saved.')`);
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(heart)}).getAttribute('aria-pressed')`), 'true');
    await select(heart);
    await waitFor(`document.body.innerText.includes('No favorite events yet.')`);
    await pause(1000);
    assert.equal(await EventFavorite.countDocuments({ student: users.student._id }), 0);
    await click('Upcoming'); await waitFor(`document.querySelector(${JSON.stringify(heart)})`);
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(heart)}).getAttribute('aria-pressed')`), 'false');
    await send('Page.reload'); await login(); await click('Favorites');
    await waitFor(`document.body.innerText.includes('No favorite events yet.')`);
    console.log('PASS unfavorite: immediate removal, meaningful empty state, outlined heart, refresh persistence and failed-save rollback.');

    await click('Upcoming'); await waitFor(`document.querySelector(${JSON.stringify(card)})`);
    await select(card + ' .event-post-description');
    await waitFor(`document.querySelector('.event-detail-shell h1')?.textContent === 'Career Development Program'`);
    await click('Back to events');
    await waitFor(`document.activeElement.id === ${JSON.stringify('event-post-' + event._id)}`);
    assert.equal(await evaluate(`document.activeElement.id`), 'event-post-' + event._id);
    await key('Tab');
    await evaluate(`document.querySelector(${JSON.stringify(card)}).focus()`);
    assert.equal(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(card)})).outlineStyle`), 'solid');
    await key('Enter');
    await waitFor(`document.querySelector('.event-detail-shell h1')?.textContent === 'Career Development Program'`);
    await click('Back to events');
    await evaluate(`document.querySelector(${JSON.stringify(card)}).focus()`); await key(' ', 'Space');
    await waitFor(`document.querySelector('.event-detail-shell h1')?.textContent === 'Career Development Program'`);
    await click('Back to events');
    await select(card + ' .event-caption button');
    assert.equal(await evaluate(`Boolean(document.querySelector('.event-detail-shell'))`), false, 'Read more does not navigate');
    await select(card + ' .event-usher-action');
    await waitFor(`document.querySelector('.job-summary-panel') && document.body.innerText.includes('Career fair ushers')`);
    assert.equal(await evaluate(`Boolean(document.querySelector('.event-detail-shell'))`), false);
    console.log('PASS navigation: whole-card click, Enter/Space, visible keyboard focus, focus restoration, Read more isolation and existing usher job details.');

    await select('.account-events'); await waitFor(`document.querySelectorAll('.event-post').length === 2`);
    await type('input[type="search"]', 'Creative');
    await waitFor(`document.querySelectorAll('.event-post').length === 1`);
    assert.equal(await evaluate(`document.querySelector('.event-post h3').textContent`), second.title);
    assert.equal(await evaluate(`document.querySelectorAll('.event-usher-action').length`), 0);
    await evaluate(`document.querySelector('input[type="search"]').focus(); document.querySelector('input[type="search"]').select()`);
    await send('Input.insertText', { text: 'No matching title' });
    await waitFor(`document.body.innerText.includes('No matching events.')`);
    await click('Past'); await waitFor(`document.querySelector('input[type="search"]')`);
    await evaluate(`document.querySelector('input[type="search"]').focus(); document.querySelector('input[type="search"]').select()`);
    await send('Input.insertText', { text: ' ' });
    await waitFor(`document.querySelector('.event-post h3')?.textContent === 'Past campus gathering'`);
    await select('.event-favorite'); await waitFor(`document.querySelector('.event-favorite')?.getAttribute('aria-disabled') === 'false'`);
    await click('Favorites'); await waitFor(`document.querySelector('.event-post h3')?.textContent === 'Past campus gathering'`);
    await screenshot('past-favorite-desktop');
    console.log('PASS search and Past: filtering, no matches, no unrelated usher action and saving a past event.');

    for (const width of [1440, 1024, 820, 768, 390, 320]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
      for (const tab of ['Upcoming', 'Past', 'Favorites']) {
        await click(tab); await waitFor(`document.querySelector('.event-post')`);
        assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false, `${tab} overflow at ${width}px`);
        assert.equal(await evaluate(`getComputedStyle(document.querySelector('.event-post')).cursor`), 'pointer');
        if ([1440, 768, 390].includes(width)) await screenshot(`${tab.toLowerCase()}-${width}`);
      }
    }
    assert.deepEqual(runtimeErrors, []);
    console.log('PASS responsive: Upcoming, Past and Favorites at 1440, 1024, 820, 768, 390 and 320px; no horizontal overflow or JS exceptions.');
    console.log('Screenshots:', output);
    await send('Browser.close', {}, null);
  } catch (error) {
    if (sessionId) {
      try { await screenshot('failure'); } catch {}
    }
    console.error(error);
    process.exitCode = 1;
  } finally {
    for (const { timer } of pending.values()) clearTimeout(timer);
    for (const child of children.reverse()) child.kill();
    await mongoose.disconnect();
    if (database) await database.stop();
  }
})();
