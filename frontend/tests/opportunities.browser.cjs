// Real frontend, API, and disposable MongoDB. Run from the repository or frontend directory.
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const { randomUUID } = require("node:crypto");
const http = require("node:http");
const { resolve, join } = require("node:path");
const { browserHarness, freePort, waitFor } = require("./browserHarness.cjs");

const root = resolve(__dirname, "../..");
const backend = createRequire(join(root, "backend/package.json"));
const mongoose = backend("mongoose");
const { MongoMemoryReplSet } = backend("mongodb-memory-server");
const User = backend("./models/User");
const Student = backend("./models/Student");
const JobPosting = backend("./models/JobPosting");
const Course = backend("./models/Course");
const AcademicTerm = backend("./models/AcademicTerm");
const AcademicRecord = backend("./models/AcademicRecord");
const CampusEvent = backend("./models/CampusEvent");
const { localDate, addDays, weekday } = backend("./services/calendarEvents");

const output = join(root, ".cache/opportunities-browser", randomUUID());
const browser = browserHarness(output);
const password = randomUUID();
const accounts = {};
const zone = "Africa/Cairo";
const today = localDate(new Date(), zone);
const meetingDate = addDays(today, 2);
const deadline = addDays(today, 14);
const dialog = "[...document.querySelectorAll('[role=dialog]')].at(-1)";
const expect = (result, status) => assert.equal(result.status, status, JSON.stringify(result.body));

async function signIn(page, name) {
  await page.input('input[type="email"]', accounts[name].email);
  await page.input('input[type="password"]', password);
  await page.button("Sign in");
  await page.wait('document.querySelector(".top-navigation")', "portal navigation");
}

async function chooseJob(page, title) {
  title = title === "QA Junior TA" ? "Algorithms" : title;
  await page.wait(`[...document.querySelectorAll(".opportunity-choice strong")].some(node => node.textContent === ${JSON.stringify(title)})`);
  await page.evaluate(`[...document.querySelectorAll(".opportunity-choice strong")].find(node => node.textContent === ${JSON.stringify(title)}).closest("button").click()`);
  await page.contains(title, 'document.querySelector(".opportunity-detail h2")');
}

async function openAppointments(page) {
  const direct = await page.evaluate('[...document.querySelectorAll(".top-navigation button")].some(b => b.textContent.trim() === "Advising appointments")');
  if (!direct) await page.button("Academics");
  await page.button("Advising appointments");
}

(async () => {
  const database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { downloadDir: join(root, ".cache/mongodb") } });
  const added = new Map();
  const provider = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const json = body => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); };
    if (req.url === "/token") return json({ access_token: "test-token", refresh_token: "test-refresh", expires_in: 3600 });
    if (req.url === "/calendars" || req.url === "/calendars/test-calendar") return json({ id: "test-calendar" });
    if (req.url.startsWith("/calendars/test-calendar/events")) {
      const event = JSON.parse(raw);
      const id = event.id || req.url.split("/").pop();
      if (req.method === "POST" && added.has(id)) { res.statusCode = 409; return json({}); }
      added.set(id, event);
      return json({ id });
    }
    res.statusCode = 404;
    json({});
  });
  await new Promise(resolve => provider.listen(0, "127.0.0.1", resolve));
  const providerUrl = "http://127.0.0.1:" + provider.address().port;
  try {
    const uri = database.getUri("matrix_opportunities_browser");
    await mongoose.connect(uri);
    const hash = await backend("bcryptjs").hash(password, 4);
    for (const [name, role] of Object.entries({ advisor: "advisor", admin: "administrator", student: "normal_student", other: "advising_student" })) {
      const email = `matrixjobsqa-${name}${role.endsWith("_student") ? "@student.guc.edu.eg" : "@guc.edu.eg"}`;
      const user = await User.create({ email, password: hash, role, fullName: `QA ${name}`, isInAdvisingSystem: role === "advisor" });
      accounts[name] = { email, user };
      if (role.endsWith("_student")) {
        accounts[name].record = await Student.create({ user: user._id, studentId: `99-9900${Object.keys(accounts).length}`,
          studentType: role === "normal_student" ? "normal" : "advising", major: "CSEN", currentSemester: 6, studyGroup: 1,
          gpa: name === "student" ? 2.2 : 3.1, academicStanding: "Good Academic Standing",
          workflowStatus: name === "student" ? "Schedule Assigned" : "Not Started", assignedAdvisor: accounts.advisor.user._id });
      }
    }
    const course = await Course.create({ code: "CS901", name: "Algorithms", courseType: "core", creditHours: 3,
      majors: ["CSEN"], offeringSeasons: ["Winter"] });
    const term = await AcademicTerm.create({ academicYear: "2089/2090", season: "Winter", isActive: true, termStart: "2090-01-01", termEnd: "2090-02-28",
      teachingStart: "2090-01-01", teachingEnd: "2090-02-26", advisingDeadline: "2090-01-02", swapDeadline: "2090-01-03" });
    await AcademicRecord.create({ student: accounts.student.record._id, course: course._id, term: term._id, status: "completed", grade: "1.7" });
    const ta = await JobPosting.create({ title: "QA Junior TA", type: "junior_ta", description: "Help students solve programming problems.",
      course: course._id, deadline, createdBy: accounts.admin.user._id,
      eligibility: { completedCourse: true, maxCourseGrade: 2, maxGpa: 2.5, minSemester: 5 },
      session: { startsAt: "2090-01-09T08:00Z", endsAt: "2090-01-09T09:00Z", location: "C5.102" } });
    const usher = await JobPosting.create({ type: "event_usher", title: "QA Campus Fair Ushers", description: "Help visitors find their sessions.",
      eventName: "QA Campus Fair", eventDate: addDays(today, 18), eventLocation: "Social Hub", deadline: addDays(today, 15),
      createdBy: accounts.admin.user._id });
    await CampusEvent.create({ title: "QA Campus Fair", description: "A local test event", organizer: "QA Events", location: "Social Hub",
      startsAt: new Date(addDays(today, 18) + "T08:00Z"), endsAt: new Date(addDays(today, 18) + "T09:00Z"), status: "Published",
      poster: { contentType: "image/png", data: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=", "base64") },
      createdBy: accounts.admin.user._id, usherJob: usher._id, audience: "students" });
    const backendPort = await freePort(), frontendPort = await freePort();
    const backendUrl = `http://127.0.0.1:${backendPort}`, frontendUrl = `http://127.0.0.1:${frontendPort}`;
    browser.start(process.execPath, ["server.js"], join(root, "backend"), { ...process.env, PORT: String(backendPort),
      GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test", GOOGLE_OAUTH_TOKEN_URL: providerUrl + "/token", GOOGLE_CALENDAR_API_URL: providerUrl, JWT_SECRET: randomUUID(), MONGO_URI: uri, SCHEDULED_JOBS_DISABLED: "true", SUMMER_REQUESTS_ENABLED: "false",
      APPLICATION_PROTECTED_TESTING: "false", UNIVERSITY_TIMEZONE: zone, FRONTEND_URL: frontendUrl });
    browser.start(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(frontendPort), "--strictPort"],
      join(root, "frontend"), { ...process.env, API_PROXY_TARGET: backendUrl, VITE_API_BASE_URL: "" });
    await Promise.all([backendUrl, frontendUrl].map(url => waitFor(async () => {
      try { return (await fetch(url)).ok; } catch { return false; }
    }, url)));
    async function api(name, method, path, body) {
      const response = await fetch(`${backendUrl}/api${path}`, { method, headers: { "Content-Type": "application/json",
        ...(name ? { Authorization: `Bearer ${accounts[name].token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: response.status, body: await response.json() };
    }
    for (const account of Object.values(accounts)) {
      const result = await api(null, "POST", "/auth/login", { email: account.email, password });
      expect(result, 200);
      account.token = result.body.token;
    }
    expect(await api("admin", "PUT", "/jobs/questions/junior_ta",
      { questions: [{ id: "motivation", label: "Why are you applying?", type: "text", required: true }] }), 200);
    expect(await api("advisor", "POST", "/advising-appointments/office-hours", { day: weekday(meetingDate),
      startDate: meetingDate, endDate: meetingDate, startTime: "09:00", endTime: "10:00", duration: 30, location: "C2.202" }), 201);

    await browser.connect();
    const student = await browser.newPage(frontendUrl);
    const other = await browser.newPage(frontendUrl);
    const admin = await browser.newPage(frontendUrl);
    const advisor = await browser.newPage(frontendUrl);
    await Promise.all([signIn(student, "student"), signIn(other, "other"), signIn(admin, "admin"), signIn(advisor, "advisor")]);
    await student.evaluate(`(() => {
      const request = window.fetch;
      let firstList = true;
      let firstSave = true;
      window.fetch = async (url, options = {}) => {
        if (String(url).endsWith("/api/jobs") && firstList) {
          firstList = false;
          await new Promise(resolve => { window.releaseJobs = resolve; });
          return new Response(JSON.stringify({ message: "Test connection temporarily unavailable" }), {
            status: 503, headers: { "Content-Type":"application/json" }
          });
        }
        if (String(url).endsWith("/saved") && options.method === "PUT" && firstSave) {
          firstSave = false;
          return new Response(JSON.stringify({ message: "Test save temporarily unavailable" }), {
            status: 503, headers: { "Content-Type":"application/json" }
          });
        }
        return request(url, options);
      };
    })()`);
    for (const page of [student, other, admin]) await page.button("Campus Opportunities");

    await student.wait('typeof window.releaseJobs === "function" && document.querySelector(".loading")', "opportunity loading state");
    await student.evaluate("window.releaseJobs()");
    await student.contains("Test connection temporarily unavailable");
    await student.button("Retry loading opportunities");
    await student.contains("Your academic record meets all the configured requirements.");
    const split = await student.evaluate(`(() => {const grid=document.querySelector('.opportunity-workspace'); const [list,detail]=grid.children; return { ratio: list.getBoundingClientRect().width / grid.getBoundingClientRect().width, listScroll:getComputedStyle(list).overflowY,detailScroll:getComputedStyle(detail).overflowY };})()`);
    assert.ok(split.ratio > .32 && split.ratio < .34);
    assert.equal(split.listScroll, 'visible'); assert.equal(split.detailScroll, 'visible');
    await student.screenshot("opportunities-desktop");
    const search = 'input[type="search"]';
    await student.input(search, "not-an-existing-opportunity");
    await student.contains("No opportunities match these filters.");
    await student.input(search, "");
    await student.input('select:has(option[value="event_usher"])', "event_usher");
    assert.deepEqual(await student.evaluate('[...document.querySelectorAll(".opportunity-choice strong")].map(node => node.textContent)'), ["QA Campus Fair Ushers"]);
    await student.input('select:has(option[value="event_usher"])', "");
    await student.input('select:has(option[value="ineligible"])', "ineligible");
    await student.contains("No opportunities match these filters.");
    await student.input('select:has(option[value="ineligible"])', "");
    await student.input('select:has(option[value="matches"])', "matches");
    assert.equal(await student.evaluate('document.querySelector(".opportunity-choice strong").textContent'), "Algorithms");
    await chooseJob(student, "QA Campus Fair Ushers");
    await student.wait('document.querySelector(".opportunity-related-event img")?.naturalWidth > 0', 'real related event thumbnail');
    assert.equal(await student.evaluate('document.querySelector(".opportunity-title-row .opportunity-event-link")'), null);
    await student.screenshot("opportunities-event-preview");
    await student.button("View event \u2192");
    await student.contains("QA Campus Fair", 'document.querySelector(".event-detail-shell")');
    await student.button("View usher opportunity");
    await student.contains("QA Campus Fair Ushers", 'document.querySelector(".job-summary-panel")');
    await chooseJob(student, "QA Junior TA");
    // The event round trip remounts the page, so the first failed save still exercises rollback.
    await student.button("Save job: QA Junior TA");
    await student.contains("Test save temporarily unavailable");
    await student.wait('document.querySelector(".opportunity-bookmark[aria-pressed=false]:not(:disabled)")');
    await student.button("Save job: QA Junior TA");
    await student.button("Remove saved job: QA Junior TA");
    await student.button("Save job: QA Junior TA");
    await student.wait('document.querySelector(".opportunity-bookmark[aria-pressed=true]:not(:disabled)")');
    assert.equal(await student.evaluate('document.querySelector(".opportunity-choice[aria-pressed=true]").parentElement.querySelector(".opportunity-bookmark").getAttribute("aria-pressed")'), 'true');
    assert.equal(await student.evaluate('document.querySelector(".opportunity-detail .opportunity-bookmark").getAttribute("aria-pressed")'), 'true');
    await student.send("Page.reload");
    await signIn(student, "student");
    await student.button("Campus Opportunities");
    await student.button("Saved jobs");
    await student.contains("Algorithms", 'document.querySelector(".opportunity-results")');
    await other.button("Saved jobs");
    await other.contains("No saved jobs yet.");
    await other.button("Explore opportunities");
    await other.contains("All required criteria must be met before you can apply.");
    assert.equal(await other.evaluate('[...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Apply now").disabled'), true);
    console.log("PASS discovery, eligibility, linked event, saved persistence and account isolation");

    await student.button("Explore opportunities");
    await chooseJob(student, "QA Junior TA");
    for (const width of [1024, 820, 768, 720, 390, 320]) {
      await student.viewport(width);
      await student.wait(`window.innerWidth === ${width}`);
      const actual = await student.evaluate("document.documentElement.scrollWidth");
      assert.ok(actual <= width, `Campus Opportunities at ${width}px produced ${actual}px`);
      assert.ok(await student.evaluate('[...document.querySelectorAll(".opportunity-tabs [role=tab]")].every(tab => tab.getBoundingClientRect().right <= innerWidth)'));
    }
    assert.ok(await student.evaluate('[...document.querySelectorAll(".opportunity-result")].every(badge => getComputedStyle(badge).whiteSpace === "nowrap")'));
    await student.screenshot("opportunity-mobile");
    await student.button("Back to opportunities");
    await student.wait('document.activeElement?.matches(".opportunity-choice")', "mobile focus returned to listing");
    await student.viewport(1440);
    await chooseJob(student, "QA Junior TA");
    await student.button("Apply now");
    await student.wait('document.activeElement?.id === "application-heading"', "inline application opened");
    await student.button("Cancel", 'document.querySelector("#opportunity-application")');
    await student.button("Apply now");
    await student.input('#opportunity-application input', "I enjoy helping classmates.");
    await student.button("Submit application", 'document.querySelector("#opportunity-application")');
    await student.contains("Pending", 'document.querySelector(".application-card")');
    await connectFromButton(student);
    assert.ok([...added.values()].some(event => event.summary === "Applied: QA Junior TA" && event.start.date));
    await student.button("Explore opportunities");
    await chooseJob(student, "QA Junior TA");
    await student.contains("Pending review", 'document.querySelector(".submission-notice")');
    assert.ok(await student.evaluate('getComputedStyle(document.querySelector(".is-submitted")).backgroundColor === getComputedStyle(document.querySelector(".submitted-opportunity")).backgroundColor'));
    await student.screenshot("submitted-opportunity");
    await student.evaluate('document.querySelector(".submission-notice button").click()');
    await student.contains("Pending", 'document.querySelector(".application-card")');
    await student.contains("Applied", 'document.querySelector(".application-progress [aria-current=step]")');
    await student.button("View history");
    await student.contains("Application submitted", 'document.querySelector(".application-history")');
    console.log("PASS responsive opportunities down to 320px, mobile focus restoration and application submission");

    await admin.button("Edit job QA Junior TA");
    await admin.contains("Academic eligibility", dialog);
    await admin.input('[role="dialog"] input[max="5"][min="0.7"]', "2.4");
    await admin.button("Save", dialog);
    await admin.wait('!document.querySelector("[role=dialog]")', "staff saved eligibility editor");
    assert.equal((await api("admin", "GET", "/jobs")).body.jobs.find(job => job._id === String(ta._id)).eligibility.maxGpa, 2.4);
    const postedRow = '[...document.querySelectorAll("tr")].find(row => row.innerText.includes("QA Junior TA"))';
    await admin.wait(postedRow, "updated job row");
    await admin.evaluate(postedRow + ".click()");
    await admin.button("Review");
    await admin.button("Move to review");
    await admin.button("Move to review", 'document.querySelector(".job-review-actions")');
    await admin.button("Review");
    await admin.button("Invite to interview");
    await admin.input('input[type="datetime-local"]', "2090-01-02T10:00");
    await admin.input('input[maxlength="200"]', "Interview room C3");
    await admin.button("Send invitation");
    await student.button("Explore opportunities");
    await student.button("My applications");
    await student.contains("10:00 (Cairo)");
    await student.contains("Interview", 'document.querySelector(".application-progress [aria-current=step]")');
    await student.button("Request reschedule");
    await student.input('[role="dialog"] textarea', "After class, please.");
    await student.button("Send request", dialog);
    await student.contains("Reschedule requested.");
    await student.button("Confirm interview");
    await student.button("Confirm attendance", dialog);
    await student.contains("Attendance confirmed.");
    await student.button("View history");
    await student.contains("Interview confirmed", 'document.querySelector(".application-history")');
    for (const width of [768, 390, 320]) {
      await student.viewport(width);
      assert.ok(await student.evaluate(`document.documentElement.scrollWidth <= ${width}`), `Application tracking overflow at ${width}px`);
    }
    await student.screenshot("application-mobile");
    await student.viewport(1440);
    console.log("PASS staff review and interview, student responses, Cairo display and application history");

    async function connectFromButton(page) {
      await page.evaluate('window.open = url => { window.calendarConsent = url; return {}; }');
      await page.button("Add to calendar");
      await page.wait('Boolean(window.calendarConsent)', "Google consent");
      const state = new URL(await page.evaluate("window.calendarConsent")).searchParams.get("state");
      const callback = await fetch(backendUrl + "/api/calendar/google/callback?code=test&state=" + encodeURIComponent(state));
      assert.match(await callback.text(), /outcome:"synced"/);
    }
    await student.button("Add to calendar");
    await waitFor(() => [...added.values()].some(event => event.summary === "Interview: QA Junior TA"), "scheduled interview");
    await admin.button("Review");
    await admin.button("Accept");
    await admin.button("Accept application", 'document.querySelector(".job-review-actions")');
    await admin.contains("Accepted", 'document.querySelector("[aria-label=Applicants]")');
    await student.button("Explore opportunities");
    await student.button("My applications");
    await student.contains("Accepted", 'document.querySelector(".application-card")');
    await student.contains("Work session", 'document.querySelector(".application-card")');
    await student.button("Add to calendar");
    await waitFor(() => [...added.values()].some(event => event.summary === "Work session: QA Junior TA"), "accepted work session");
    await openAppointments(student);
    await student.wait('document.querySelector(".booking-time-grid button:not(:disabled)")');
    await student.evaluate('document.querySelector(".booking-time-grid button:not(:disabled)").click()');
    await student.button("Continue \u2192");
    await student.input('.booking-review textarea', "Private audit reason");
    await student.button("Confirm appointment");
    await student.contains("Appointment confirmed");
    await student.button("Add to calendar");
    await waitFor(() => [...added.values()].some(event => event.summary === "Advising appointment"), "confirmed appointment");
    await openAppointments(advisor);
    await connectFromButton(advisor);
    assert.doesNotMatch(JSON.stringify([...added.values()]), /Private audit reason/);
    console.log("PASS Google consent, interview, accepted work session, confirmed appointment and advisor calendar");
    assert.deepEqual(browser.errors, []);
    console.log(`Browser evidence: ${output}`);
  } finally {
    provider.close();
    await browser.close();
    await mongoose.disconnect();
    await database.stop();
  }
})().catch(error => {
  console.error(error);
  console.error(browser.logs.slice(-8).join(""));
  process.exitCode = 1;
});
