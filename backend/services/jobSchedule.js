const AcademicTerm = require("../models/AcademicTerm");
const Schedule = require("../models/Schedule");
const { formatScheduleCourses } = require("../utils/scheduleFormatter");
const { localDate, addDays, universityTimeZone, zonedTimeToUtc } = require("./calendarEvents");
const { overlaps } = require("./appointmentTimes");

async function loadTimetable(student) {
    if (!student) return null;
    const term = await AcademicTerm.findOne({ isActive: true }).select("teachingStart teachingEnd").lean();
    if (!term?.teachingStart || !term.teachingEnd) return null;
    const schedule = await Schedule.findOne({ student, term: term._id, status: "Processed" })
        .populate("courses.course", "code name").populate("courses.offering", "slots").lean();
    if (!schedule) return null;
    const zone = universityTimeZone();
    return { from: localDate(term.teachingStart, zone), to: localDate(term.teachingEnd, zone), zone,
        courses: formatScheduleCourses(schedule, { allowMissingReferences: true }),
        incomplete: schedule.courses.some(course => !course.course || !course.offering) };
}

function checkTimetable(timetable, session) {
    if (!session?.startsAt || !session.endsAt) return null;
    if (!timetable) return { status: "unknown", courses: [] };
    const { from, to, zone, courses, incomplete } = timetable;
    const first = localDate(session.startsAt, zone);
    const last = localDate(new Date(+new Date(session.endsAt) - 1), zone);
    if (first < from || last > to) return { status: "unknown", courses: [] };
    const conflicts = new Set();
    for (let date = first; date <= last; date = addDays(date, 1)) {
        const day = new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
        for (const course of courses) {
            for (const slot of course.slots.filter(item => item.day === day)) {
                const start = zonedTimeToUtc(date, slot.startTime, zone);
                const end = zonedTimeToUtc(date, slot.endTime, zone);
                if (overlaps(session, { startsAt: start, endsAt: end })) conflicts.add(course.courseCode);
            }
        }
    }
    return { status: conflicts.size ? "conflict" : incomplete ? "unknown" : "clear", courses: [...conflicts] };
}

module.exports = { loadTimetable, checkTimetable };
