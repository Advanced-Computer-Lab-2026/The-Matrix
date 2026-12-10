const { universityTimeZone, zonedTimeToUtc, localDate, addDays, weekday } = require('./calendarEvents');
const MINUTE = 60000;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
function dateOnly(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)
        || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
        fail(400, 'Enter a valid date.');
    }
    return value;
}
function minutes(value) {
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) fail(400, 'Enter a valid time.');
    return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}
const clock = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
function wallTime(date, time, timeZone) {
    dateOnly(date); minutes(time);
    const instant = zonedTimeToUtc(date, time, timeZone);
    const parts = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(instant).replace(' ', 'T');
    if (parts !== `${date}T${time}`) fail(400, 'This local time does not exist because of a daylight saving change. Choose another time.');
    return instant;
}
function startOfDate(date, timeZone) {
    dateOnly(date);
    const center = Date.parse(date);
    let low = center - 36 * 3600000, high = center + 36 * 3600000;
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (localDate(new Date(middle), timeZone) < date) low = middle + 1;
        else high = middle;
    }
    return new Date(low);
}
function text(value, label, max = 2000, required = true) {
    if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) fail(400, `Enter a valid ${label}${max ? ` (up to ${max} characters)` : ''}.`);
    return value.trim();
}
function hourFields(body, now = new Date(), timeZone = universityTimeZone()) {
    const startDate = dateOnly(body.startDate), endDate = dateOnly(body.endDate);
    if (startDate > endDate || endDate > addDays(startDate, 366)) fail(400, 'Use a date range of up to one year.');
    if (endDate < localDate(now, timeZone)) fail(400, 'Office hours must include a future date.');
    if (!Number.isInteger(body.day) || body.day < 0 || body.day > 6) fail(400, 'Choose a day of the week.');
    const start = minutes(body.startTime), end = minutes(body.endTime), duration = body.duration;
    if (!Number.isInteger(duration) || duration < 5 || duration > 240 || end <= start || (end - start) % duration !== 0) {
        fail(400, 'Choose a slot duration from 5 to 240 minutes that divides the office hours evenly.');
    }
    const fields = { day: body.day, startDate, endDate, startTime: body.startTime, endTime: body.endTime,
        duration, location: text(body.location ?? '', 'location', 200, false), timeZone };
    if (!occurrences(fields).length) fail(400, 'The date range does not include the selected weekday.');
    return fields;
}
function occurrences(hour) {
    let day = addDays(hour.startDate, (hour.day - weekday(hour.startDate) + 7) % 7);
    const dates = [];
    for (; day <= hour.endDate; day = addDays(day, 7)) dates.push(day);
    return dates;
}
const overlaps = (a, b) => +new Date(a.startsAt) < +new Date(b.endsAt) && +new Date(b.startsAt) < +new Date(a.endsAt);
function hourIntervals(hour) {
    return occurrences(hour).map(date => ({ startsAt: wallTime(date, hour.startTime, hour.timeZone), endsAt: wallTime(date, hour.endTime, hour.timeZone) }));
}
function makeSlots(hour, now = new Date()) {
    const slots = [];
    for (const date of occurrences(hour)) {
        const begin = minutes(hour.startTime), end = minutes(hour.endTime);
        for (let start = begin; start + hour.duration <= end; start += hour.duration) {
            const startsAt = wallTime(date, clock(start), hour.timeZone);
            const endsAt = wallTime(date, clock(start + hour.duration), hour.timeZone);
            // Skip DST transitions whose elapsed duration differs from the slot duration.
            if (startsAt <= now || +endsAt - +startsAt !== hour.duration * MINUTE) continue;
            slots.push({ officeHourId: hour._id, startsAt, endsAt, duration: hour.duration,
                location: hour.location, timeZone: hour.timeZone, bookable: true });
        }
    }
    if (!slots.length) fail(400, 'These office hours have no future appointment slots.');
    if (slots.length > 2000) fail(400, 'Use a shorter date range or longer slot duration (maximum 2,000 slots per entry).');
    return slots;
}
const completionTime = endsAt => new Date((Math.floor(+new Date(endsAt) / MINUTE) + 1) * MINUTE);
module.exports = { MINUTE, fail, dateOnly, minutes, wallTime, startOfDate, text, hourFields, occurrences, hourIntervals, makeSlots, overlaps, completionTime };
