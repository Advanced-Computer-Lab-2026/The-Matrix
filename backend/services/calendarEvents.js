// Requirement 116: turns a processed weekly schedule into recurring calendar
// events for the teaching period, in the university timezone. Pure functions only.

const DAYS = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 };
const TYPE_LABEL = { lecture: "Lecture", tutorial: "Tutorial", lab: "Lab" };

function universityTimeZone() {
    return process.env.UNIVERSITY_TIMEZONE || "Africa/Cairo";
}

/** "YYYY-MM-DD" of an instant as seen in `timeZone`. */
function localDate(instant, timeZone) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
        .formatToParts(new Date(instant));
    const get = type => parts.find(p => p.type === type).value;
    return `${get("year")}-${get("month")}-${get("day")}`;
}

function addDays(dateString, days) {
    const [y, m, d] = dateString.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function weekday(dateString) {
    const [y, m, d] = dateString.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Offset (ms) of `timeZone` from UTC at a given instant. */
function offsetAt(instantMs, timeZone) {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit"
    }).formatToParts(new Date(instantMs));
    const get = type => Number(parts.find(p => p.type === type).value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - instantMs;
}

/** UTC instant of a wall-clock date and time in `timeZone` (handles daylight saving). */
function zonedTimeToUtc(dateString, time, timeZone) {
    const [y, m, d] = dateString.split("-").map(Number);
    const [hh, mm, ss = 0] = time.split(":").map(Number);
    const wall = Date.UTC(y, m - 1, d, hh, mm, ss);
    let instant = wall - offsetAt(wall, timeZone);
    instant = wall - offsetAt(instant, timeZone);
    return new Date(instant);
}

const icsUtc = date => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

/** First date on or after `fromDate` that falls on `dayName`. */
function firstOccurrence(fromDate, dayName) {
    const target = DAYS[dayName];
    if (target === undefined) return null;
    return addDays(fromDate, (target - weekday(fromDate) + 7) % 7);
}

/**
 * courses: [{ courseCode, courseName, instructors: [name], slots: [{ type, groupNumber, day, startTime, endTime, room }] }]
 * term:    { teachingStart, teachingEnd, season, academicYear }
 * Returns { events, skipped } where events are Google Calendar API event resources.
 */
function buildScheduleEvents({ courses = [], term, timeZone = universityTimeZone(), studentId = "" }) {
    if (!term?.teachingStart || !term?.teachingEnd) {
        throw Object.assign(new Error("The academic term has no teaching period"), { status: 409 });
    }
    const startDate = localDate(term.teachingStart, timeZone);
    const endDate = localDate(term.teachingEnd, timeZone);
    if (endDate < startDate) throw Object.assign(new Error("The teaching period ends before it starts"), { status: 409 });
    const until = icsUtc(zonedTimeToUtc(endDate, "23:59:59", timeZone));
    const events = [];
    const skipped = [];
    for (const course of courses) {
        const instructors = (course.instructors || []).filter(Boolean);
        for (const slot of course.slots || []) {
            const first = firstOccurrence(startDate, slot.day);
            if (!first || first > endDate) { skipped.push({ courseCode: course.courseCode, day: slot.day, type: slot.type }); continue; }
            const type = TYPE_LABEL[slot.type] || slot.type;
            const description = [
                `Course: ${course.courseCode} — ${course.courseName}`,
                `Type: ${type}${slot.groupNumber ? ` (group ${slot.groupNumber})` : ""}`,
                `Time: ${slot.day} ${slot.startTime}–${slot.endTime} (${timeZone})`,
                `Room: ${slot.room || "To be announced"}`,
                ...(instructors.length ? [`Instructor: ${instructors.join(", ")}`] : []),
                `Teaching period: ${startDate} to ${endDate}`,
                "",
                `Synced from The Matrix · ${term.season || ""} ${term.academicYear || ""}`.trim()
            ].join("\n");
            events.push({
                summary: `${course.courseCode} ${course.courseName} · ${type}`,
                location: slot.room || undefined,
                description,
                start: { dateTime: `${first}T${slot.startTime}:00`, timeZone },
                end: { dateTime: `${first}T${slot.endTime}:00`, timeZone },
                recurrence: [`RRULE:FREQ=WEEKLY;UNTIL=${until}`],
                extendedProperties: { private: { matrixSync: "1", matrixStudent: String(studentId), matrixCourse: course.courseCode, matrixSlotType: slot.type } }
            });
        }
    }
    return { events, skipped, teachingPeriod: { start: startDate, end: endDate }, timeZone };
}

module.exports = { buildScheduleEvents, localDate, addDays, weekday, zonedTimeToUtc, firstOccurrence, universityTimeZone, icsUtc };
