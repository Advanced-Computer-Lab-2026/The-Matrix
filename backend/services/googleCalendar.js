// Google Calendar over OAuth 2.0 (Requirement 116).
// The student signs in on Google's own consent page; this platform never sees
// or stores the Google password. Only revocable OAuth tokens are kept, encrypted.
//
// Configuration (backend/.env):
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
//   GOOGLE_REDIRECT_URI  (default http://localhost:5001/api/calendar/google/callback)
// Endpoint overrides exist only for automated tests.

// Least privilege: manage only the calendar this app creates, never the student's other calendars.
const SCOPE = "https://www.googleapis.com/auth/calendar.app.created";

function fail(status, message) { throw Object.assign(new Error(message), { status }); }

const urls = () => ({
    auth: process.env.GOOGLE_OAUTH_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth",
    token: process.env.GOOGLE_OAUTH_TOKEN_URL || "https://oauth2.googleapis.com/token",
    revoke: process.env.GOOGLE_OAUTH_REVOKE_URL || "https://oauth2.googleapis.com/revoke",
    api: (process.env.GOOGLE_CALENDAR_API_URL || "https://www.googleapis.com/calendar/v3").replace(/\/$/, "")
});

function config() {
    return {
        clientId: (process.env.GOOGLE_CLIENT_ID || "").trim(),
        clientSecret: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),
        redirectUri: (process.env.GOOGLE_REDIRECT_URI || `http://localhost:${process.env.PORT || 5001}/api/calendar/google/callback`).trim()
    };
}

function isConfigured() {
    const { clientId, clientSecret } = config();
    return Boolean(clientId && clientSecret);
}

function assertConfigured() {
    if (!isConfigured()) fail(503, "Google Calendar is not configured on the server. Ask the administrator to set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
}

function authorizationUrl(state) {
    assertConfigured();
    const { clientId, redirectUri } = config();
    const params = new URLSearchParams({
        client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: SCOPE,
        access_type: "offline", prompt: "consent", include_granted_scopes: "true", state
    });
    return `${urls().auth}?${params}`;
}

async function call(url, options = {}) {
    let response;
    try {
        response = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
    } catch {
        fail(502, "Google Calendar could not be reached. Please try again.");
    }
    const text = await response.text();
    let body = {};
    try { body = text ? JSON.parse(text) : {}; } catch { body = {}; }
    return { status: response.status, ok: response.ok, body };
}

async function tokenRequest(form) {
    const { clientId, clientSecret } = config();
    const result = await call(urls().token, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ ...form, client_id: clientId, client_secret: clientSecret }).toString()
    });
    if (!result.ok) {
        const error = Object.assign(new Error(result.body?.error === "invalid_grant"
            ? "Google Calendar access was revoked or expired. Connect your calendar again."
            : "Google rejected the calendar authorization. Please try connecting again."), { status: result.body?.error === "invalid_grant" ? 409 : 502 });
        error.revoked = result.body?.error === "invalid_grant";
        throw error;
    }
    return {
        accessToken: result.body.access_token,
        refreshToken: result.body.refresh_token || null,
        expiresAt: new Date(Date.now() + Number(result.body.expires_in || 3600) * 1000),
        scope: result.body.scope || SCOPE
    };
}

function exchangeCode(code) {
    assertConfigured();
    return tokenRequest({ code, redirect_uri: config().redirectUri, grant_type: "authorization_code" });
}

function refresh(refreshToken) {
    assertConfigured();
    if (!refreshToken) fail(409, "Google Calendar access expired. Connect your calendar again.");
    return tokenRequest({ refresh_token: refreshToken, grant_type: "refresh_token" });
}

async function revoke(token) {
    if (!token) return;
    try {
        await call(`${urls().revoke}?token=${encodeURIComponent(token)}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
    } catch { /* Disconnecting locally still succeeds. */ }
}

async function api(accessToken, method, path, body) {
    const result = await call(urls().api + path, {
        method,
        headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined
    });
    if (result.status === 401) fail(409, "Google Calendar access was revoked. Connect your calendar again.");
    return result;
}

async function ensureCalendar(accessToken, calendarId, { summary, timeZone, description = "Weekly GUC class schedule synchronized by The Matrix advising platform." }) {
    if (calendarId) {
        const existing = await api(accessToken, "GET", `/calendars/${encodeURIComponent(calendarId)}`);
        if (existing.ok) return calendarId;
        if (![404, 410].includes(existing.status)) fail(502, "Google Calendar could not load the GUC schedule calendar");
    }
    const created = await api(accessToken, "POST", "/calendars", {
        summary, timeZone, description
    });
    if (!created.ok || !created.body?.id) fail(502, "Google Calendar could not create the GUC schedule calendar");
    return created.body.id;
}

async function deleteEvent(accessToken, calendarId, eventId) {
    const result = await api(accessToken, "DELETE", `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`);
    if (!result.ok && ![404, 410].includes(result.status)) fail(502, "Google Calendar could not remove a previously synchronized class");
}

async function insertEvent(accessToken, calendarId, event) {
    const result = await api(accessToken, "POST", `/calendars/${encodeURIComponent(calendarId)}/events`, event);
    if (!result.ok || !result.body?.id) fail(502, `Google Calendar rejected the event "${event.summary}"`);
    return result.body.id;
}

async function putPersonalEvent(token, calendar, id, event) {
    const path = `/calendars/${encodeURIComponent(calendar)}/events`;
    const inserted = await api(token, "POST", path, { id, ...event });
    if (inserted.ok) return;
    if (inserted.status === 409 && (await api(token, "PUT", path + "/" + id, event)).ok) return;
    fail(502, "Google Calendar could not save this event.");
}

module.exports = { SCOPE, isConfigured, authorizationUrl, exchangeCode, refresh, revoke, ensureCalendar, deleteEvent, insertEvent, putPersonalEvent, config };
