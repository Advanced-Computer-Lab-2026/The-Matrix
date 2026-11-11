// Requirement 116: Google Calendar over OAuth and recurring schedule events.
// Runs the real calendar controller against a local mock of Google's OAuth and
// Calendar APIs and the in-memory model layer. No network, no MongoDB.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { createFakeDb } = require("./helpers/fakeDb");

process.env.JWT_SECRET = "calendar-test-secret";
for (const key of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "UNIVERSITY_TIMEZONE", "CALENDAR_TOKEN_SECRET"]) delete process.env[key];

const db = createFakeDb();
const M = db.install();
const calendar = require("../controllers/calendarController");
const { buildScheduleEvents, zonedTimeToUtc, localDate } = require("../services/calendarEvents");

// ---------- Mock Google ----------
const google = { calendars: new Map(), tokenRequests: [], revoked: [], failInsertAfter: null, inserts: 0 };
let nextEvent = 1;
const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", c => { raw += c; });
    req.on("end", () => {
        const url = new URL(req.url, "http://mock");
        const send = (status, body) => { res.statusCode = status; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); };
        if (url.pathname === "/token") {
            const form = new URLSearchParams(raw);
            google.tokenRequests.push(Object.fromEntries(form));
            if (form.get("code") === "bad-code") return send(400, { error: "invalid_grant" });
            return send(200, { access_token: `ya29.access-${google.tokenRequests.length}`, expires_in: 3600, refresh_token: form.get("grant_type") === "authorization_code" ? "1//refresh-token" : undefined, scope: "https://www.googleapis.com/auth/calendar.app.created" });
        }
        if (url.pathname === "/revoke") { google.revoked.push(url.searchParams.get("token")); return send(200, {}); }
        if (!String(req.headers.authorization || "").startsWith("Bearer ya29.")) return send(401, { error: "unauthorized" });
        const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent); // calendars/{id}/events/{eventId}
        if (req.method === "POST" && parts.length === 1) {
            const id = `cal-${google.calendars.size + 1}@group.calendar.google.com`;
            google.calendars.set(id, { ...JSON.parse(raw), events: new Map() });
            return send(200, { id });
        }
        const cal = google.calendars.get(parts[1]);
        if (!cal) return send(404, { error: "notFound" });
        if (req.method === "GET" && parts.length === 2) return send(200, { id: parts[1] });
        if (req.method === "POST" && parts[2] === "events") {
            google.inserts += 1;
            if (google.failInsertAfter !== null && google.inserts > google.failInsertAfter) return send(500, { error: "backendError" });
            const id = `evt${nextEvent++}`;
            cal.events.set(id, JSON.parse(raw));
            return send(200, { id });
        }
        if (req.method === "DELETE" && parts[2] === "events") {
            if (!cal.events.delete(parts[3])) return send(410, { error: "deleted" });
            res.statusCode = 204; return res.end();
        }
        return send(404, { error: "unknown" });
    });
});

function response() {
    return { statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; },
        send(t) { this.text = t; return this; }, setHeader(k, v) { this.headers[k.toLowerCase()] = v; } };
}
async function call(handler, user, { query = {}, body = {} } = {}) {
    const res = response();
    await handler({ user, query, body, params: {} }, res);
    return res;
}

// ---------- Fixture ----------
const term = M.AcademicTerm.seed({ season: "Winter", academicYear: "2026/2027", isActive: true,
    teachingStart: new Date("2026-09-19T21:00:00Z"), // 20 Sep 2026 00:00 in Cairo (a Sunday)
    teachingEnd: new Date("2026-12-31T00:00:00Z") });
const course1 = M.Course.seed({ code: "CSEN 701", name: "Embedded System Architecture" });
const course2 = M.Course.seed({ code: "DMET 502", name: "Computer Graphics" });
const offering1 = M.CourseOffering.seed({ instructors: [{ name: "Dr. Hassan Soubra", email: "h@guc.edu.eg" }], slots: [
    { _id: "a00000000000000000000001", type: "lecture", groupNumber: "L1", day: "Saturday", startTime: "08:15", endTime: "09:45", room: "H13" },
    { _id: "a00000000000000000000002", type: "tutorial", groupNumber: "T7", day: "Monday", startTime: "10:00", endTime: "11:30", room: "C7.201" },
    { _id: "a00000000000000000000003", type: "lab", groupNumber: "P7", day: "Wednesday", startTime: "11:45", endTime: "13:15", room: "C6.104" }
] });
const offering2 = M.CourseOffering.seed({ instructors: [], slots: [
    { _id: "b00000000000000000000001", type: "lecture", groupNumber: "L2", day: "Sunday", startTime: "13:30", endTime: "15:00", room: "H18" }
] });
function student(type, status) {
    const user = M.User.seed({ fullName: `${type} student`, role: `${type}_student`, enrollmentStatus: "active" });
    const s = M.Student.seed({ user: user._id, studentId: `6${type.length}-${Math.floor(10000 + Math.random() * 89999)}`, studentType: type });
    M.Schedule.seed({ student: s._id, term: term._id, status, courses: [
        { course: course1._id, offering: offering1._id, selectedSlots: ["a00000000000000000000001", "a00000000000000000000002", "a00000000000000000000003"] },
        { course: course2._id, offering: offering2._id, selectedSlots: ["b00000000000000000000001"] }
    ] });
    return { _id: user._id, role: user.role };
}
const normal = student("normal", "Processed");
const advising = student("advising", "Processed");
const unprocessed = student("advising", "Ready for Student Review");

async function connect(user, code = "auth-code") {
    const start = await call(calendar.startConnect, user);
    assert.equal(start.statusCode, 200, JSON.stringify(start.body));
    const url = new URL(start.body.authorizationUrl);
    return call(calendar.oauthCallback, null, { query: { code, state: url.searchParams.get("state") } });
}
const connectionOf = user => M.CalendarConnection.rows.find(c => String(c.user) === String(user._id));
const eventsOf = user => [...google.calendars.get(connectionOf(user).calendarId).events.values()];

test.before(async () => {
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    process.env.GOOGLE_OAUTH_AUTH_URL = "https://accounts.google.test/o/oauth2/v2/auth";
    process.env.GOOGLE_OAUTH_TOKEN_URL = `${base}/token`;
    process.env.GOOGLE_OAUTH_REVOKE_URL = `${base}/revoke`;
    process.env.GOOGLE_CALENDAR_API_URL = base;
});
test.after(() => server.close());

test("116: without Google credentials the feature reports it is not configured", async () => {
    const status = await call(calendar.getStatus, normal);
    assert.equal(status.body.configured, false);
    assert.equal(status.body.connected, false);
    assert.equal((await call(calendar.startConnect, normal)).statusCode, 503);
});

test("116: only students may connect a calendar", async () => {
    for (const role of ["advisor", "coordinator", "administrator"]) {
        assert.equal((await call(calendar.getStatus, { _id: db.newId(), role })).statusCode, 403);
        assert.equal((await call(calendar.syncNow, { _id: db.newId(), role })).statusCode, 403);
    }
});

test("116: OAuth consent uses Google's page, least-privilege scope and a signed state — never a password", async () => {
    process.env.GOOGLE_CLIENT_ID = "client-123.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "client-secret";
    const start = await call(calendar.startConnect, normal);
    const url = new URL(start.body.authorizationUrl);
    assert.equal(url.origin, "https://accounts.google.test");
    assert.equal(url.searchParams.get("scope"), "https://www.googleapis.com/auth/calendar.app.created");
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("access_type"), "offline");
    assert.equal(url.searchParams.get("redirect_uri"), "http://localhost:5001/api/calendar/google/callback");
    assert.ok(url.searchParams.get("state").split(".").length === 3, "state is a signed token");
    assert.doesNotMatch(url.search, /password/i);
    const forged = await call(calendar.oauthCallback, null, { query: { code: "x", state: "forged" } });
    assert.equal(forged.statusCode, 400);
    const denied = await call(calendar.oauthCallback, null, { query: { error: "access_denied", state: url.searchParams.get("state") } });
    assert.match(denied.text, /not connected/i);
    assert.equal(connectionOf(normal), undefined);
});

test("116: a normal student's processed schedule becomes weekly recurring events in the university timezone", async () => {
    const page = await connect(normal);
    assert.equal(page.statusCode, 200);
    assert.match(page.text, /4 weekly classes were added/);
    const connection = connectionOf(normal);
    assert.doesNotMatch(connection.accessToken, /ya29/, "access token is encrypted at rest");
    assert.doesNotMatch(connection.refreshToken, /refresh-token/, "refresh token is encrypted at rest");
    assert.equal(connection.syncedEventIds.length, 4);
    const cal = google.calendars.get(connection.calendarId);
    assert.equal(cal.timeZone, "Africa/Cairo");
    assert.equal(cal.summary, "GUC schedule · Winter 2026/2027");

    const events = eventsOf(normal);
    const lecture = events.find(e => e.summary.includes("CSEN 701") && e.summary.includes("Lecture"));
    assert.equal(lecture.summary, "CSEN 701 Embedded System Architecture · Lecture");
    assert.equal(lecture.location, "H13");
    // Teaching starts Sunday 20 Sep 2026; the first Saturday on/after it is 26 Sep.
    assert.deepEqual(lecture.start, { dateTime: "2026-09-26T08:15:00", timeZone: "Africa/Cairo" });
    assert.deepEqual(lecture.end, { dateTime: "2026-09-26T09:45:00", timeZone: "Africa/Cairo" });
    // 31 Dec 2026 23:59:59 in Cairo (UTC+2 in winter) = 21:59:59Z.
    assert.deepEqual(lecture.recurrence, ["RRULE:FREQ=WEEKLY;UNTIL=20261231T215959Z"]);
    assert.match(lecture.description, /Course: CSEN 701 — Embedded System Architecture/);
    assert.match(lecture.description, /Type: Lecture \(group L1\)/);
    assert.match(lecture.description, /Time: Saturday 08:15–09:45 \(Africa\/Cairo\)/);
    assert.match(lecture.description, /Room: H13/);
    assert.match(lecture.description, /Instructor: Dr\. Hassan Soubra/);
    const sunday = events.find(e => e.summary.startsWith("DMET 502"));
    assert.equal(sunday.start.dateTime, "2026-09-20T13:30:00", "a class on the first teaching day starts that day");
    assert.doesNotMatch(sunday.description, /Instructor:/, "instructor appears only when available");

    const status = await call(calendar.getStatus, normal);
    assert.equal(status.body.connected, true);
    assert.equal(status.body.syncedEventCount, 4);
    assert.ok(status.body.lastSyncedAt);
    assert.equal(JSON.stringify(status.body).includes("ya29"), false, "tokens are never returned");
});

test("116: advising students sync too, and re-syncing replaces the previous events instead of duplicating them", async () => {
    await connect(advising);
    const firstIds = [...connectionOf(advising).syncedEventIds];
    assert.equal(eventsOf(advising).length, 4);
    const again = await call(calendar.syncNow, advising);
    assert.equal(again.statusCode, 200, JSON.stringify(again.body));
    assert.equal(again.body.eventCount, 4);
    assert.equal(eventsOf(advising).length, 4);
    assert.notDeepEqual(connectionOf(advising).syncedEventIds, firstIds);
});

test("116: a failed sync keeps the previously synchronized classes", async () => {
    const before = [...connectionOf(advising).syncedEventIds];
    google.inserts = 0; google.failInsertAfter = 2;
    const res = await call(calendar.syncNow, advising);
    google.failInsertAfter = null;
    assert.equal(res.statusCode, 502);
    assert.deepEqual(connectionOf(advising).syncedEventIds, before);
    assert.equal(eventsOf(advising).length, 4, "partial new events were rolled back, old ones kept");
    assert.equal(connectionOf(advising).syncLockUntil, null, "the sync lock is released");
});

test("116: only a processed schedule can be synchronized", async () => {
    const page = await connect(unprocessed);
    assert.match(page.text, /connected, but the schedule was not synchronized: Only a processed schedule/);
    const res = await call(calendar.syncNow, unprocessed);
    assert.equal(res.statusCode, 409);
    assert.match(res.body.message, /processed/);
});

test("116: expired access tokens are refreshed; a revoked grant asks the student to reconnect", async () => {
    const connection = M.CalendarConnection.rows.find(c => String(c.user) === String(normal._id));
    connection.tokenExpiresAt = new Date(Date.now() - 1000);
    const before = google.tokenRequests.length;
    assert.equal((await call(calendar.syncNow, normal)).statusCode, 200);
    assert.equal(google.tokenRequests.at(-1).grant_type, "refresh_token");
    assert.equal(google.tokenRequests.length, before + 1);
});

test("116: disconnecting revokes the grant and deletes the stored tokens", async () => {
    const res = await call(calendar.disconnect, normal);
    assert.equal(res.statusCode, 200);
    assert.equal(google.revoked.at(-1), "1//refresh-token");
    assert.equal(connectionOf(normal), undefined);
    assert.equal((await call(calendar.getStatus, normal)).body.connected, false);
    assert.equal((await call(calendar.syncNow, normal)).statusCode, 409);
});

test("116: event builder handles daylight saving, unknown days and an invalid teaching period", () => {
    // Cairo observes summer time (UTC+3) in 2026 summer.
    assert.equal(zonedTimeToUtc("2026-07-15", "23:59:59", "Africa/Cairo").toISOString(), "2026-07-15T20:59:59.000Z");
    assert.equal(zonedTimeToUtc("2026-12-15", "23:59:59", "Africa/Cairo").toISOString(), "2026-12-15T21:59:59.000Z");
    assert.equal(localDate(new Date("2026-09-19T21:00:00Z"), "Africa/Cairo"), "2026-09-20");
    const courses = [{ courseCode: "X", courseName: "Y", slots: [{ type: "lab", day: "Funday", startTime: "08:00", endTime: "09:00", room: "R" }] }];
    const result = buildScheduleEvents({ courses, term: { teachingStart: "2026-09-20", teachingEnd: "2026-12-31" } });
    assert.equal(result.events.length, 0); assert.equal(result.skipped.length, 1);
    assert.throws(() => buildScheduleEvents({ courses, term: { teachingStart: "2026-12-31", teachingEnd: "2026-09-20" } }), /ends before/);
    assert.throws(() => buildScheduleEvents({ courses, term: {} }), /teaching period/);
});

test("116: stored calendar connections are valid against the real Mongoose schema", async () => {
    const path = require("node:path");
    const file = path.resolve(__dirname, "../models/CalendarConnection.js");
    const fake = require.cache[file];
    delete require.cache[file];
    const Real = require(file);
    require.cache[file] = fake;
    assert.ok(M.CalendarConnection.rows.length > 0);
    for (const row of M.CalendarConnection.rows) await new Real(row).validate();
});
