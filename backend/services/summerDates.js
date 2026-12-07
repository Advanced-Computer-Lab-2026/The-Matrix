// Date-only enrollment windows use Cairo calendar days, including DST changes.
const format = value => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
function startOfDay(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) throw Object.assign(new Error('Choose a valid start and end date.'), { status: 400 });
    const center = Date.parse(value);
    let low = center - 36 * 3600000, high = center + 36 * 3600000;
    while (low < high) { const mid = Math.floor((low + high) / 2); if (format(new Date(mid)) < value) low = mid + 1; else high = mid; }
    return new Date(low);
}
function dateWindow(start, end) {
    const open = startOfDay(start); startOfDay(end);
    if (end < start) throw Object.assign(new Error('The end date must be on or after the start date.'), { status: 400 });
    const next = new Date(Date.parse(end) + 86400000).toISOString().slice(0, 10);
    return { requestsOpen: open, requestsClose: startOfDay(next) };
}
module.exports = { startOfDay, dateWindow };
