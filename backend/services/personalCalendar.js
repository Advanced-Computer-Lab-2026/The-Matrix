const { icsUtc, localDate } = require("./calendarEvents");
const { occurrences, wallTime } = require("./appointmentTimes");

const escapeText = value => String(value ?? "").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
    .replace(/\\/g, "\\\\").replace(/\r\n?|\n/g, "\\n").replace(/[;,]/g, "\\$&");

function fold(line) {
    const pieces = [];
    let chunk = "";
    let bytes = 0;
    for (const character of line) {
        const width = Buffer.byteLength(character);
        if (bytes + width > 75) {
            pieces.push(chunk);
            chunk = " ";
            bytes = 1;
        }
        chunk += character;
        bytes += width;
    }
    return [...pieces, chunk].join("\r\n");
}

function calendarFile(events, name = "Linear calendar") {
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Linear//Personal calendar//EN",
        "CALSCALE:GREGORIAN", `X-WR-CALNAME:${escapeText(name)}`];
    for (const event of events) {
        const updated = new Date(event.updatedAt || event.startsAt);
        lines.push("BEGIN:VEVENT", `UID:${escapeText(event.uid)}`, `SEQUENCE:${event.sequence || 0}`, `DTSTAMP:${icsUtc(updated)}`,
            `LAST-MODIFIED:${icsUtc(updated)}`,
            `DTSTART:${icsUtc(new Date(event.startsAt))}`, `DTEND:${icsUtc(new Date(event.endsAt))}`,
            `SUMMARY:${escapeText(event.title)}`, `DESCRIPTION:${escapeText(event.description)}`,
            `STATUS:${event.cancelled ? "CANCELLED" : "CONFIRMED"}`, "CLASS:PRIVATE");
        if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`);
        if (event.url) lines.push(`URL:${event.url}`);
        lines.push("END:VEVENT");
    }
    return [...lines, "END:VCALENDAR", ""].map(fold).join("\r\n");
}

function portalUrl() {
    const configured = process.env.FRONTEND_URL || process.env.CLIENT_URL;
    if (!configured) return undefined;
    try {
        const url = new URL(configured);
        if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) return url.origin + url.pathname;
    } catch { /* A portal link is optional. */ }
    return undefined;
}

function appointmentEvent(row) {
    return {
        uid: `appointment-${row._id}@linear`, title: "Advising appointment",
        startsAt: row.startsAt, endsAt: row.endsAt, location: row.location,
        description: "Open Linear to view this advising appointment.", url: portalUrl(),
        updatedAt: row.updatedAt, cancelled: row.status === "Cancelled", sequence: row.status === "Cancelled" ? 1 : 0,
    };
}

function applicationEvent(row, kind) {
    const job = row.job;
    if (!job) return null;
    const interview = kind === "interview";
    const startsAt = interview ? row.interview?.at : job.session?.startsAt;
    if (!startsAt || (!interview && !job.session?.endsAt)) return null;
    if (interview && !["Interview scheduled", "Accepted", "Rejected", "Withdrawn"].includes(row.status)) return null;
    if (!interview && row.status !== "Accepted") return null;
    const active = interview ? row.status === "Interview scheduled" : row.status === "Accepted";
    return {
        uid: `${kind}-${row._id}@linear`,
        title: interview ? `Interview: ${job.title}` : `Work session: ${job.title}`,
        description: "Open Linear to view your application.", url: portalUrl(),
        startsAt, endsAt: interview
            ? row.interview.endsAt || new Date(+new Date(startsAt) + 30 * 60_000)
            : job.session.endsAt,
        updatedAt: interview ? row.updatedAt : new Date(Math.max(+new Date(row.updatedAt || startsAt), +new Date(job.updatedAt || startsAt))),
        location: interview ? row.interview.location : job.session.location,
        sequence: (row.__v || 0) + (interview ? 0 : job.__v || 0),
        cancelled: !active && new Date(startsAt) > new Date()
    };
}

function officeHourEvents(calendar, now) {
    const blocked = new Set(calendar?.blockedDates);
    return (calendar?.hours || []).flatMap(hour => occurrences(hour)
        .filter(date => date >= localDate(now, hour.timeZone) && !blocked.has(date))
        .map(date => {
            const startsAt = wallTime(date, hour.startTime, hour.timeZone);
            const endsAt = wallTime(date, hour.endTime, hour.timeZone);
            return { uid: `office-hours-${hour._id}-${date}@linear`, title: "Advising office hours",
                startsAt, endsAt, location: hour.location, updatedAt: calendar.updatedAt, sequence: calendar.revision };
        }).filter(event => event.endsAt > now));
}

module.exports = { calendarFile, appointmentEvent, applicationEvent, officeHourEvents };
