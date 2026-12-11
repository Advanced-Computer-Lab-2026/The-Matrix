const express = require("express");
const { createHash, randomBytes } = require("node:crypto");
const mongoose = require("mongoose");
const { protect, authorize } = require("../middleware/auth");
const User = require("../models/User");
const Appointment = require("../models/AdvisingAppointment");
const AdvisingCalendar = require("../models/AdvisingCalendar");
const JobApplication = require("../models/JobApplication");
const Subscription = require("../models/PersonalCalendarSubscription");
const { calendarFile, appointmentEvent, applicationEvent, officeHourEvents } = require("../services/personalCalendar");

const router = express.Router();
const roles = ["advisor", "normal_student", "advising_student"];
const digest = token => createHash("sha256").update(token).digest("hex");
const owner = user => user.role === "advisor" ? { advisor: user._id } : { studentUser: user._id };
const withJob = query => query.populate("job", "title session updatedAt __v").lean();
const missing = res => res.status(404).json({ message: "Calendar or event not found." });
const handle = work => async (req, res) => {
    try { await work(req, res); }
    catch {
        res.status(500).json({ message: "The calendar request could not be completed." });
    }
};

router.use((_req, res, next) => {
    res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" });
    next();
});

router.get("/feed/:file", handle(async (req, res) => {
    const token = /^([A-Za-z0-9_-]{43})\.ics$/.exec(req.params.file)?.[1];
    if (!token) return missing(res);
    const subscription = await Subscription.findOne({ digest: digest(token) }).lean();
    if (!subscription) return missing(res);
    const user = await User.findOne({ _id: subscription.user, enrollmentStatus: "active", role: { $in: roles } })
        .select("_id role").lean();
    if (!user) return missing(res);
    const now = new Date();
    const since = new Date(+now - 30 * 24 * 60 * 60_000);
    const [appointments, applications, calendar] = await Promise.all([
        Appointment.find({ ...owner(user), endsAt: { $gte: since } })
            .select("startsAt endsAt location status updatedAt").lean(),
        user.role === "advisor" ? [] : withJob(JobApplication.find({ user: user._id,
            $or: [{ "interview.at": { $gte: since } }, { status: "Accepted" }] })
            .select("job status interview updatedAt __v")),
        user.role === "advisor" && subscription.officeHours
            ? AdvisingCalendar.findById(user._id).select("hours blockedDates updatedAt revision").lean()
            : null
    ]);
    const events = [...appointments.map(appointmentEvent), ...officeHourEvents(calendar, now)];
    for (const row of applications) {
        for (const kind of ["interview", "session"]) {
            const event = applicationEvent(row, kind);
            if (event && new Date(event.endsAt) >= since) events.push(event);
        }
    }
    res.type("text/calendar").send(calendarFile(events));
}));

router.use(protect, authorize(...roles));
router.get("/subscription", handle(async (req, res) => {
    const row = await Subscription.findOne({ user: req.user._id }).select("officeHours").lean();
    res.json({ enabled: Boolean(row), officeHours: Boolean(row?.officeHours) });
}));
router.post("/subscription", handle(async (req, res) => {
    const token = randomBytes(32).toString("base64url");
    const officeHours = req.user.role === "advisor" && req.body?.officeHours === true;
    const filter = { user: req.user._id };
    const update = { $set: { digest: digest(token), officeHours } };
    try { await Subscription.updateOne(filter, update, { upsert: true }); }
    catch (error) {
        if (error.code !== 11000 || !(await Subscription.updateOne(filter, update)).matchedCount) throw error;
    }
    res.status(201).json({ path: `/api/personal-calendar/feed/${token}.ics`, officeHours });
}));
router.delete("/subscription", handle(async (req, res) => {
    await Subscription.deleteOne({ user: req.user._id });
    res.status(204).end();
}));

router.get("/:kind/:id", handle(async (req, res) => {
    const { kind, id } = req.params;
    if (!mongoose.isObjectIdOrHexString(id)) return missing(res);
    let event;
    if (kind === "appointment") {
        const row = await Appointment.findOne({ _id: id, ...owner(req.user), status: { $in: ["Confirmed", "Completed"] } })
            .select("startsAt endsAt location status updatedAt").lean();
        if (row) event = appointmentEvent(row);
    } else if (req.user.role !== "advisor" && ["interview", "session"].includes(kind)) {
        const row = await withJob(JobApplication.findOne({ _id: id, user: req.user._id,
            status: kind === "interview" ? "Interview scheduled" : "Accepted" }).select("job status interview updatedAt __v"));
        if (row) event = applicationEvent(row, kind);
    }
    if (!event) return missing(res);
    if (req.query.format === "ics") {
        return res.type("text/calendar").attachment("linear-event.ics").send(calendarFile([event]));
    }
    res.json({ event });
}));

module.exports = router;
