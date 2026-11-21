const { TEACHING_PERIODS } = require("../services/teachingPeriods");
const { TEACHING_DAYS } = require("./scheduleFormatter");

function sessionDetails(session, period) {
    const details = [
        session.courseCode,
        [session.type, session.groupNumber && `Group ${session.groupNumber}`].filter(Boolean).join(" "),
        session.room && `Room ${session.room}`
    ];
    if (!period || session.startTime !== period.start || session.endTime !== period.end) {
        details.splice(1, 0, `${session.startTime} - ${session.endTime}`);
    }
    return details.filter(Boolean);
}

function drawWeeklyTimetable(doc, weeklyTimetable) {
    const sessionsByDay = new Map(weeklyTimetable.map(({ day, sessions }) => [day, sessions]));
    const outsideSlots = [];
    const rows = TEACHING_DAYS.map(day => {
        const sessions = sessionsByDay.get(day) || [];
        const cells = new Map(TEACHING_PERIODS.map(period => [period.number, []]));
        for (const session of sessions) {
            const period = TEACHING_PERIODS.find(({ start, end }) => session.startTime >= start && session.startTime < end)
                || TEACHING_PERIODS.find(({ legacyStart }) => session.startTime === legacyStart);
            if (period) {
                cells.get(period.number).push(sessionDetails(session, period).join("\n"));
            } else {
                outsideSlots.push([day, ...sessionDetails(session)].join(" | "));
            }
        }
        return [sessions.length ? day : `${day}\nDay off`, ...TEACHING_PERIODS.map(({ number }) => cells.get(number).join("\n\n"))];
    });

    doc.fontSize(16).text("Weekly Timetable").moveDown(0.5);
    doc.fontSize(9).table({
        columnStyles: [{ width: 69, font: { src: "Helvetica-Bold" }, backgroundColor: "#f3f5f8" }],
        rowStyles: index => index === 0
            ? { minHeight: 34, font: { src: "Helvetica-Bold" }, backgroundColor: "#152641", textColor: "#ffffff" }
            : { minHeight: 36 },
        defaultStyle: { padding: 7, border: 0.5, borderColor: "#cbd3df", align: "center", textColor: "#152641" },
        data: [
            ["Day", ...TEACHING_PERIODS.map(({ number, start, end }) => `Slot ${number}\n${start} - ${end}`)],
            ...rows
        ]
    });

    if (outsideSlots.length) {
        doc.moveDown().fontSize(12).text("Sessions outside standard teaching periods").moveDown(0.5);
        for (const session of outsideSlots) doc.fontSize(10).text(session);
    }
}

module.exports = { drawWeeklyTimetable };
