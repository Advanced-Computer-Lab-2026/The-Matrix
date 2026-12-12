// Requirement 116: connect a third-party calendar (Google Calendar) with OAuth
// and synchronize the student's processed schedule as recurring events.
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const AcademicTerm = require("../models/AcademicTerm");
const CalendarConnection = require("../models/CalendarConnection");
const google = require("../services/googleCalendar");
const { personalGoogleEvents } = require("../services/personalGoogleEvents");
const { encrypt, decrypt } = require("../services/tokenCrypto");
const { buildScheduleEvents, universityTimeZone } = require("../services/calendarEvents");

const PROVIDER = "google";
const STUDENT_ROLES = ["normal_student", "advising_student"];

function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function handleError(res, error) {
    if (!error.status) console.error("Calendar error:", error);
    return res.status(error.status || 500).json({ message: error.status ? error.message : "Calendar synchronization failed. Please try again." });
}
function studentOnly(user) {
    if (!STUDENT_ROLES.includes(user?.role)) fail(403, "Only students can connect a calendar");
}

function calendarName(term) {
    return term ? `GUC schedule · ${term.season} ${term.academicYear}` : "GUC schedule";
}

/** The student's processed schedule in the active term, shaped for calendar events. */
async function processedSchedule(userId) {
    const student = await Student.findOne({ user: userId }).lean();
    if (!student) fail(404, "Student record not found");
    const term = await AcademicTerm.findOne({ isActive: true }).lean();
    if (!term) fail(409, "There is no active academic term to synchronize");
    const schedule = await Schedule.findOne({ student: student._id, term: term._id })
        .populate("courses.course", "code name")
        .populate("courses.offering", "slots instructors")
        .lean();
    if (!schedule || schedule.status !== "Processed") {
        fail(409, "Only a processed schedule can be synchronized. Your schedule is not processed yet.");
    }
    const courses = (schedule.courses || []).map(item => {
        if (!item.course || !item.offering) fail(409, "Your schedule references a course offering that no longer exists");
        const selected = new Set((item.selectedSlots || []).map(String));
        return {
            courseCode: item.course.code,
            courseName: item.course.name,
            instructors: (item.offering.instructors || []).map(i => i.name).filter(Boolean),
            slots: (item.offering.slots || []).filter(slot => selected.has(String(slot._id))).map(slot => ({
                type: slot.type, groupNumber: slot.groupNumber, day: slot.day,
                startTime: slot.startTime, endTime: slot.endTime, room: slot.room
            }))
        };
    });
    return { student, term, courses };
}

async function accessTokenFor(connection) {
    const stillValid = connection.tokenExpiresAt && new Date(connection.tokenExpiresAt).getTime() > Date.now() + 60 * 1000;
    if (stillValid) return decrypt(connection.accessToken);
    try {
        const refreshed = await google.refresh(decrypt(connection.refreshToken));
        await CalendarConnection.updateOne({ _id: connection._id }, { $set: {
            accessToken: encrypt(refreshed.accessToken), tokenExpiresAt: refreshed.expiresAt,
            ...(refreshed.refreshToken ? { refreshToken: encrypt(refreshed.refreshToken) } : {})
        } });
        return refreshed.accessToken;
    } catch (error) {
        if (error.revoked) await CalendarConnection.deleteOne({ _id: connection._id });
        throw error;
    }
}

/** Replaces the previously synchronized events with the current processed schedule. */
async function synchronize(userId) {
    const { student, term, courses } = await processedSchedule(userId);
    const now = new Date();
    const connection = await CalendarConnection.findOneAndUpdate(
        { user: userId, provider: PROVIDER, isConnected: true, $or: [{ syncLockUntil: null }, { syncLockUntil: { $lte: now } }] },
        { $set: { syncLockUntil: new Date(now.getTime() + 2 * 60 * 1000) } },
        { returnDocument: "after" }
    ).select("+accessToken +refreshToken");
    if (!connection) {
        if (await CalendarConnection.exists({ user: userId, provider: PROVIDER, isConnected: true })) {
            fail(409, "A calendar synchronization is already running. Try again in a moment.");
        }
        fail(409, "Connect your Google Calendar before synchronizing");
    }
    try {
        const timeZone = universityTimeZone();
        const { events, skipped, teachingPeriod } = buildScheduleEvents({ courses, term, timeZone, studentId: student.studentId });
        if (!events.length) fail(409, "Your processed schedule has no classes in the teaching period to synchronize");
        const accessToken = await accessTokenFor(connection);
        const calendarId = await google.ensureCalendar(accessToken, connection.calendarId, { summary: calendarName(term), timeZone });
        // Insert the new events first so a failure never leaves the student without a schedule.
        const created = [];
        try {
            for (const event of events) created.push(await google.insertEvent(accessToken, calendarId, event));
        } catch (error) {
            for (const id of created) await google.deleteEvent(accessToken, calendarId, id).catch(() => {});
            throw error;
        }
        const previous = calendarId === connection.calendarId ? connection.syncedEventIds || [] : [];
        for (const id of previous) await google.deleteEvent(accessToken, calendarId, id).catch(() => {});
        const syncedAt = new Date();
        await CalendarConnection.updateOne({ _id: connection._id }, { $set: {
            calendarId, syncedEventIds: created, syncedTerm: term._id, lastSyncedAt: syncedAt, syncLockUntil: null
        } });
        return { eventCount: created.length, skipped, lastSyncedAt: syncedAt, calendarName: calendarName(term), teachingPeriod, timeZone };
    } finally {
        await CalendarConnection.updateOne({ _id: connection._id, syncLockUntil: { $ne: null } }, { $set: { syncLockUntil: null } }).catch(() => {});
    }
}

// GET /api/calendar/status
async function getStatus(req, res) {
    try {
        studentOnly(req.user);
        const connection = await CalendarConnection.findOne({ user: req.user._id, provider: PROVIDER, isConnected: true })
            .populate("syncedTerm", "season academicYear").lean();
        return res.json({
            provider: PROVIDER,
            providerName: "Google Calendar",
            configured: google.isConfigured(),
            connected: Boolean(connection),
            connectedAt: connection?.connectedAt || null,
            lastSyncedAt: connection?.lastSyncedAt || null,
            syncedEventCount: connection?.syncedEventIds?.length || 0,
            calendarName: connection?.syncedTerm ? calendarName(connection.syncedTerm) : null,
            timeZone: universityTimeZone()
        });
    } catch (error) { return handleError(res, error); }
}

// POST /api/calendar/google/connect -> { authorizationUrl }
async function startConnect(req, res) {
    try {
        const target = req.body?.target;
        if (target) validateTarget(req.user, target);
        else studentOnly(req.user);
        if (!process.env.JWT_SECRET) fail(500, "The server is missing JWT_SECRET");
        const state = jwt.sign({ sub: String(req.user._id), target, purpose: "calendar-oauth", nonce: crypto.randomBytes(8).toString("hex") },
            process.env.JWT_SECRET, { expiresIn: "10m" });
        return res.json({ authorizationUrl: google.authorizationUrl(state) });
    } catch (error) { return handleError(res, error); }
}

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function resultPage(res, status, { title, message, outcome }) {
    res.status(status);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'");
    return res.send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;background:#f5f6f8;margin:0;display:grid;place-items:center;min-height:100vh}
main{background:#fff;border:1px solid #dde1e6;border-radius:12px;padding:32px;max-width:440px;text-align:center}h1{font-size:1.3rem;margin:0 0 12px}
p{color:#444;line-height:1.5}button{margin-top:16px;padding:10px 18px;border-radius:8px;border:1px solid #1f3a68;background:#1f3a68;color:#fff;font-weight:600;cursor:pointer}</style></head>
<body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><button type="button" onclick="window.close()">Close this window</button></main>
<script>try{window.opener&&window.opener.postMessage({type:"matrix-calendar",outcome:${JSON.stringify(outcome)}},"*")}catch(e){}setTimeout(function(){window.close()},3000)</script></body></html>`);
}

// GET /api/calendar/google/callback?code=&state=  (Google redirects the sign-in window here)
async function oauthCallback(req, res) {
    let userId;
    let target;
    try {
        const { code, state, error } = req.query || {};
        let payload;
        try {
            payload = jwt.verify(String(state || ""), process.env.JWT_SECRET);
        } catch {
            return resultPage(res, 400, { title: "Calendar connection expired", message: "Close this window and select Connect Google Calendar again.", outcome: "error" });
        }
        if (payload.purpose !== "calendar-oauth" || !payload.sub) {
            return resultPage(res, 400, { title: "Invalid calendar connection", message: "Close this window and try again.", outcome: "error" });
        }
        userId = payload.sub;
        target = payload.target;
        if (error || typeof code !== "string" || !code) {
            return resultPage(res, 200, { title: "Calendar not connected", message: "Google Calendar access was not granted. Nothing was changed.", outcome: "denied" });
        }
        const tokens = await google.exchangeCode(code);
        const existing = await CalendarConnection.findOne({ user: userId, provider: PROVIDER }).select("+refreshToken").lean();
        const refreshToken = tokens.refreshToken || (existing?.refreshToken ? decrypt(existing.refreshToken) : null);
        await CalendarConnection.findOneAndUpdate({ user: userId, provider: PROVIDER }, {
            $set: {
                accessToken: encrypt(tokens.accessToken), refreshToken: encrypt(refreshToken), tokenExpiresAt: tokens.expiresAt,
                scope: tokens.scope, isConnected: true, connectedAt: new Date(), syncLockUntil: null
            },
            $setOnInsert: { calendarId: null, syncedEventIds: [] }
        }, { upsert: true, returnDocument: "after" });
    } catch (error) {
        console.error("Calendar OAuth callback error:", error.message);
        return resultPage(res, error.status && error.status < 500 ? error.status : 502, { title: "Calendar not connected", message: error.status ? error.message : "Google Calendar could not be connected. Please try again.", outcome: "error" });
    }
    // Connected: synchronize right away when the schedule is processed.
    try {
        if (target) {
            const message = await syncPersonal(userId, target);
            return resultPage(res, 200, { title: "Google Calendar", message, outcome: "synced" });
        }
        const result = await synchronize(userId);
        return resultPage(res, 200, { title: "Google Calendar connected", message: `${result.eventCount} weekly classes were added to "${result.calendarName}".`, outcome: "synced" });
    } catch (error) {
        if (target) return resultPage(res, 200, { title: "Calendar connected", message: error.message, outcome: "error" });
        return resultPage(res, 200, { title: "Google Calendar connected", message: `Your calendar is connected, but the schedule was not synchronized: ${error.status ? error.message : "please try Sync now from the portal."}`, outcome: "connected" });
    }
}

// POST /api/calendar/sync
async function syncNow(req, res) {
    try {
        studentOnly(req.user);
        const result = await synchronize(req.user._id);
        return res.json({ message: `${result.eventCount} weekly classes synchronized to "${result.calendarName}" (${result.timeZone}).`, ...result });
    } catch (error) { return handleError(res, error); }
}

// DELETE /api/calendar  — revoke access and forget the tokens.
async function disconnect(req, res) {
    try {
        studentOnly(req.user);
        const connection = await CalendarConnection.findOne({ user: req.user._id, provider: PROVIDER }).select("+accessToken +refreshToken");
        if (!connection) return res.json({ message: "No calendar is connected." });
        let token = null;
        try { token = decrypt(connection.refreshToken) || decrypt(connection.accessToken); } catch { token = null; }
        await google.revoke(token);
        await CalendarConnection.deleteOne({ _id: connection._id });
        return res.json({ message: "Google Calendar disconnected. Classes already added stay in your calendar until you delete the GUC schedule calendar." });
    } catch (error) { return handleError(res, error); }
}

function validateTarget(user, target) {
    if (user.role === "advisor" && target.kind === "advisor") return;
    studentOnly(user);
    if (!["appointment", "application", "interview", "session"].includes(target.kind) || !/^[a-f\d]{24}$/i.test(target.id)) fail(400, "Invalid calendar event.");
}

async function syncPersonal(user, { kind, id }) {
    const events = await personalGoogleEvents(user, kind, id);
    if (!events.length) fail(409, "There are no matching appointments or application events to add.");
    const filter = { user, provider: PROVIDER, isConnected: true };
    const lock = new Date(Date.now() + 120000);
    const connection = await CalendarConnection.findOneAndUpdate({ ...filter, $or: [{ syncLockUntil: null }, { syncLockUntil: { $lte: new Date() } }] },
        { $set: { syncLockUntil: lock } }, { returnDocument: "after" }).select("+accessToken +refreshToken");
    if (!connection) {
        if (await CalendarConnection.exists(filter)) fail(409, "A calendar update is already running. Please try again shortly.");
        return null;
    }
    try {
        return await writePersonalEvents(connection, events);
    } finally {
        await CalendarConnection.updateOne({ _id: connection._id, syncLockUntil: lock }, { $set: { syncLockUntil: null } });
    }
}

async function writePersonalEvents(connection, events) {
    const token = await accessTokenFor(connection);
    const calendar = await google.ensureCalendar(token, connection.personalCalendarId, {
        summary: "GUC appointments and opportunities", timeZone: universityTimeZone(),
        description: "Appointments and campus opportunities added from the GUC portal."
    });
    if (calendar !== connection.personalCalendarId) await CalendarConnection.updateOne({ _id: connection._id }, { $set: { personalCalendarId: calendar } });
    for (const event of events) {
        const key = crypto.createHash("sha256").update(event.uid).digest("hex");
        if (event.cancelled) await google.deleteEvent(token, calendar, key);
        else await google.putPersonalEvent(token, calendar, key, { summary: event.title, location: event.location,
            start: event.start || { dateTime: new Date(event.startsAt).toISOString() }, end: event.end || { dateTime: new Date(event.endsAt).toISOString() } });
    }
    return "Google Calendar updated.";
}

async function addPersonal(req, res) {
    try {
        const target = req.body?.target || {};
        validateTarget(req.user, target);
        if (!google.isConfigured()) fail(503, "Google Calendar is not configured.");
        const message = await syncPersonal(req.user._id, target);
        if (!message) return startConnect(req, res);
        return res.json({ message });
    } catch (error) { return handleError(res, error); }
}
module.exports = { addPersonal, getStatus, startConnect, oauthCallback, syncNow, disconnect, synchronize, processedSchedule };
