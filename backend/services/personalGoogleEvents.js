const Appointment = require("../models/AdvisingAppointment");
const JobApplication = require("../models/JobApplication");
const { appointmentEvent, applicationEvent } = require("./personalCalendar");
const { localDate, addDays } = require("./calendarEvents");

async function personalGoogleEvents(user, kind, id) {
    if (kind === "advisor" || kind === "appointment") {
        const filter = kind === "advisor"
            ? { advisor: user, endsAt: { $gte: new Date() }, status: { $in: ["Confirmed", "Cancelled"] } }
            : { _id: id, studentUser: user, status: "Confirmed" };
        return (await Appointment.find(filter).lean()).map(appointmentEvent);
    }
    const row = await JobApplication.findOne({ _id: id, user }).populate("job", "title session").lean();
    if (!row?.job) return [];
    if (kind === "application") {
        const date = localDate(row.submittedAt, "Africa/Cairo");
        return [{ uid: `application-${id}@linear`, title: `Applied: ${row.job.title}`, start: { date }, end: { date: addDays(date, 1) } }];
    }
    const event = applicationEvent(row, kind);
    return event && !event.cancelled && row.status === (kind === "interview" ? "Interview scheduled" : "Accepted") ? [event] : [];
}

module.exports = { personalGoogleEvents };
