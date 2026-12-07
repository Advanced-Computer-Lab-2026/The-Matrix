const fs = require('node:fs');
const offsets = new Map();
const id = value => String(value?._id || value || '');
function config() {
    // A leftover config path alone must never change normal application time.
    if (process.env.SUMMER_QA_CLOCK_ENABLED !== 'true' || process.env.NODE_ENV === 'production' || !process.env.SUMMER_QA_CONFIG_FILE) return null;
    const value = JSON.parse(fs.readFileSync(process.env.SUMMER_QA_CONFIG_FILE, 'utf8'));
    if (value.mode !== 'approved-development-qa' || !value.periodId || value.studentUsers?.length !== 5) throw new Error('Invalid Summer QA configuration.');
    return value;
}
function isQa(period) { return Boolean(period.qaAudience?.students?.length); }
function mayAccess(period, user) {
    if (!isQa(period)) return true;
    const ids = user.role === 'coordinator' ? period.qaAudience.coordinators : period.qaAudience.students;
    return (ids || []).some(value => id(value) === id(user));
}
function assertAccess(period, user) {
    if (!mayAccess(period, user)) throw Object.assign(new Error('This QA period is restricted to the approved test audience.'), { status: 403 });
}
function recipients(period, values) {
    return !isQa(period) ? values : values.filter(value => period.qaAudience.students.some(student => id(student) === id(value)));
}
function enabled(period) { const c = config(); return Boolean(c && isQa(period) && c.periodId === id(period)); }
function now(period) { return new Date(Date.now() + (enabled(period) ? offsets.get(id(period)) || 0 : 0)); }
function clock(period, fallback) { return enabled(period) ? () => now(period) : fallback; }
function describe(period) { return enabled(period) ? { qaClock: true, qaServerTime: now(period) } : {}; }
function advance(period, target) {
    if (!enabled(period)) throw Object.assign(new Error('QA clock controls are unavailable.'), { status: 404 });
    if (!['requestsOpen', 'requestsClose', 'confirmationOpen', 'confirmationClose'].includes(target)) throw Object.assign(new Error('Choose a configured phase boundary.'), { status: 400 });
    const value = new Date(period[target]);
    if (!Number.isFinite(value.getTime())) throw Object.assign(new Error('Configure the period dates first.'), { status: 409 });
    if (value < now(period)) throw Object.assign(new Error('The QA clock can only move forward. Choose a later boundary.'), { status: 409 });
    offsets.set(id(period), value.getTime() - Date.now());
    return { message: 'QA clock advanced. The lifecycle state is unchanged; use the normal transition action.', serverTime: now(period) };
}
module.exports = { config, isQa, mayAccess, assertAccess, recipients, enabled, now, clock, describe, advance };
