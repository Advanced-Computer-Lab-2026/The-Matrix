const mongoose = require("mongoose");
const CampusEvent = require("../models/CampusEvent");
const EventFavorite = require("../models/EventFavorite");
const JobPosting = require("../models/JobPosting");
const { assertDeadlineNotPast, buildJobFields, startOfToday } = require("./jobController");
const { zonedTimeToUtc } = require("../services/calendarEvents");

const PUBLISHERS = ["administrator", "coordinator"];
const STUDENTS = ["normal_student", "advising_student"];
const PUBLIC_STATUSES = ["Published", "Cancelled"];
const STATUS_TRANSITIONS = {
    Draft: ["Published", "Archived"],
    Published: ["Cancelled", "Archived"],
    Cancelled: ["Archived"],
    Archived: [],
};
const TIME_ZONE = "Africa/Cairo";
const cairoClock = new Intl.DateTimeFormat("sv-SE", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

function readCairoTime(value, label) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
        fail(400, `Enter a valid ${label} time.`);
    }
    const [date, time] = value.split("T");
    const instant = zonedTimeToUtc(date, time, TIME_ZONE);
    if (!Number.isFinite(+instant) || cairoClock.format(instant).replace(" ", "T") !== value) {
        fail(400, `Enter a valid Cairo ${label} time.`);
    }
    return instant;
}

function readLink(value, label) {
    if (value == null || value === "") return "";
    if (typeof value !== "string" || !URL.canParse(value.trim())) fail(400, `Enter a valid ${label}.`);
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol)) {
        fail(400, `Enter a valid HTTP or HTTPS ${label}.`);
    }
    return url.href;
}

function eventFields(body) {
    const fields = {};
    for (const key of ["title", "description", "organizer", "location", "audience", "postLayout"]) {
        if (!Object.hasOwn(body, key)) continue;
        if (typeof body[key] !== "string") fail(400, `Enter a valid ${key}.`);
        fields[key] = body[key];
    }
    if (Object.hasOwn(body, "startsAtLocal")) fields.startsAt = readCairoTime(body.startsAtLocal, "start");
    if (Object.hasOwn(body, "endsAtLocal")) fields.endsAt = readCairoTime(body.endsAtLocal, "end");
    if (Object.hasOwn(body, "meetingUrl")) fields.meetingUrl = readLink(body.meetingUrl, "meeting link");
    if (Object.hasOwn(body, "registrationUrl")) fields.registrationUrl = readLink(body.registrationUrl, "registration link");
    if (Object.hasOwn(body, "usherJob")) fields.usherJob = body.usherJob === "" ? null : body.usherJob;
    return fields;
}

function publicFilter(role) {
    return {
        status: { $in: PUBLIC_STATUSES },
        audience: { $in: role === "advisor" ? ["everyone"] : ["everyone", "students"] },
    };
}

async function favoriteIds(user) {
    if (!STUDENTS.includes(user.role)) return new Set();
    const favorites = await EventFavorite.find({ student: user._id }).select("event").lean();
    return new Set(favorites.map(favorite => String(favorite.event)));
}

async function presentEvents(events, role, favorites = new Set()) {
    const staff = PUBLISHERS.includes(role);
    const canViewJobs = staff || STUDENTS.includes(role);
    const jobIds = canViewJobs ? events.map(event => event.usherJob).filter(Boolean) : [];
    const jobs = jobIds.length
        ? await JobPosting.find({ _id: { $in: jobIds }, type: "event_usher" }).select("title status deadline").lean()
        : [];
    const jobsById = new Map(jobs.map(job => [String(job._id), job]));
    const today = startOfToday();

    return events.map(event => {
        const { usherJob, poster, createdBy, updatedBy, __v, ...details } = event;
        const job = jobsById.get(String(usherJob));
        const open = Boolean(job && event.status === "Published" && job.status === "Open" && job.deadline >= today);
        return {
            ...details,
            isFavorite: favorites.has(String(event._id)),
            postLayout: details.postLayout ?? "poster_first",
            hasPoster: Boolean(poster?.contentType),
            ...(staff ? { usherJob } : {}),
            usherHiring: canViewJobs && usherJob ? {
                open,
                jobId: staff ? job?._id ?? null : open ? job._id : null,
                ...(staff && job ? { title: job.title } : {}),
            } : null,
        };
    });
}

function sendError(res, error) {
    if (error instanceof mongoose.Error.ValidationError) {
        return res.status(400).json({ message: Object.values(error.errors)[0].message });
    }
    if (error instanceof mongoose.Error.VersionError) {
        return res.status(409).json({ message: "This event changed. Refresh the page and try again." });
    }
    if (error.status) return res.status(error.status).json({ message: error.message });
    console.error("Event request failed", error);
    return res.status(500).json({ message: "The event request could not be completed." });
}

async function listEvents(req, res) {
    try {
        const view = req.query.view ?? "upcoming";
        if (!["upcoming", "past", "favorites", "manage"].includes(view)) fail(400, "Choose a valid events view.");
        if (view === "manage" && !PUBLISHERS.includes(req.user.role)) fail(403, "You cannot manage events.");
        if (view === "favorites" && !STUDENTS.includes(req.user.role)) fail(403, "Only students can save favorite events.");
        const favorites = await favoriteIds(req.user);
        const filter = view === "manage" ? {} : {
            ...publicFilter(req.user.role),
            ...(view === "favorites"
                ? { _id: { $in: [...favorites] } }
                : { endsAt: view === "past" ? { $lt: new Date() } : { $gte: new Date() } }),
        };
        const events = await CampusEvent.find(filter).sort({ startsAt: view === "past" ? -1 : 1, _id: 1 }).lean();
        res.json({ events: await presentEvents(events, req.user.role, favorites) });
    } catch (error) {
        return sendError(res, error);
    }
}

async function getEvent(req, res) {
    try {
        if (!mongoose.isObjectIdOrHexString(req.params.id)) fail(400, "Invalid event ID.");
        const filter = PUBLISHERS.includes(req.user.role) ? {} : publicFilter(req.user.role);
        const event = await CampusEvent.findOne({ _id: req.params.id, ...filter }).lean();
        if (!event) fail(404, "Event not found.");
        const [result] = await presentEvents([event], req.user.role, await favoriteIds(req.user));
        res.json({ event: result });
    } catch (error) {
        return sendError(res, error);
    }
}

async function setFavorite(req, res) {
    try {
        const { id } = req.params;
        if (!mongoose.isObjectIdOrHexString(id)) fail(400, "Invalid event ID.");
        const filter = { student: req.user._id, event: id };
        const isFavorite = req.method === "PUT";
        if (isFavorite) {
            const event = await CampusEvent.exists({ _id: id, ...publicFilter(req.user.role) });
            if (!event) fail(404, "Event not found.");
            try {
                await EventFavorite.updateOne(filter, { $setOnInsert: filter }, { upsert: true });
            } catch (error) {
                // Concurrent saves of the same student/event pair are already satisfied.
                if (error.code !== 11000) throw error;
            }
        } else {
            // Also allow students to remove a saved event that has since been archived.
            await EventFavorite.deleteOne(filter);
        }
        res.json({ eventId: id, isFavorite });
    } catch (error) {
        return sendError(res, error);
    }
}

async function getPoster(req, res) {
    try {
        if (!mongoose.isObjectIdOrHexString(req.params.id)) fail(400, "Invalid event ID.");
        const visibility = PUBLISHERS.includes(req.user.role) ? {} : publicFilter(req.user.role);
        const event = await CampusEvent.findOne({ _id: req.params.id, ...visibility })
            .select("poster.contentType +poster.data");
        if (!event?.poster?.data) fail(404, "Poster not found.");
        res.set({
            "Content-Type": event.poster.contentType,
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        }).send(event.poster.data);
    } catch (error) {
        return sendError(res, error);
    }
}

function readPoster(file) {
    const data = file.buffer;
    let contentType;
    if (data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") contentType = "image/png";
    else if (data.subarray(0, 3).toString("hex") === "ffd8ff") contentType = "image/jpeg";
    else if (data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") {
        contentType = "image/webp";
    }
    if (!contentType) fail(400, "Choose a PNG, JPEG, or WebP poster.");
    return { contentType, data };
}

async function validateJobLink(jobId) {
    if (jobId === null || jobId === undefined) return;
    if (!mongoose.isObjectIdOrHexString(jobId)
        || !await JobPosting.exists({ _id: jobId, type: "event_usher" })) {
        fail(400, "Choose an existing Event usher job.");
    }
}

async function saveEvent(req, res) {
    try {
        const body = req.body ?? {};
        const fields = eventFields(body);
        if (req.file) fields.poster = readPoster(req.file);
        else if (body.removePoster === true || body.removePoster === "true") fields.poster = undefined;
        await validateJobLink(fields.usherJob);
        const id = req.params.id;
        if (!id) {
            const event = await CampusEvent.create({ ...fields, createdBy: req.user._id });
            return res.status(201).json({ message: "Event draft saved.", eventId: event._id });
        }
        if (!mongoose.isObjectIdOrHexString(id)) fail(400, "Invalid event ID.");
        const event = await CampusEvent.findById(id);
        if (!event) fail(404, "Event not found.");
        if (event.status === "Archived") fail(409, "Archived events cannot be edited.");
        event.set({ ...fields, updatedBy: req.user._id });
        await event.save();
        return res.json({ message: "Event updated." });
    } catch (error) {
        return sendError(res, error);
    }
}

async function postUsherJob(req, res) {
    try {
        const { id } = req.params;
        if (!mongoose.isObjectIdOrHexString(id)) fail(400, "Invalid event ID.");
        const { title, description, deadline, eventLocation } = req.body ?? {};
        if (typeof deadline !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
            fail(400, "Enter a valid application deadline.");
        }
        const deadlineDate = new Date(deadline);
        if (!Number.isFinite(+deadlineDate) || deadlineDate.toISOString().slice(0, 10) !== deadline) {
            fail(400, "Enter a valid application deadline.");
        }

        const jobId = await mongoose.connection.transaction(async (session) => {
            const event = await CampusEvent.findById(id).session(session);
            if (!event) fail(404, "Event not found.");
            if (!["Draft", "Published"].includes(event.status)) {
                fail(409, "Only draft or published events can have a new usher job.");
            }
            if (event.usherJob) fail(409, "This event already has a linked job.");

            const fields = buildJobFields({
                type: "event_usher", title, description, deadline: deadlineDate,
                eventName: event.title, eventDate: cairoClock.format(event.startsAt).slice(0, 10),
                eventLocation: eventLocation ?? (event.location || "Online"),
                ...(Object.hasOwn(req.body ?? {}, "session") ? { session: req.body.session } : {}),
            });
            assertDeadlineNotPast(fields.deadline);
            const job = new JobPosting({ ...fields, status: "Open", createdBy: req.user._id });
            await job.save({ session });
            event.set({ usherJob: job._id, updatedBy: req.user._id });
            await event.save({ session });
            return job._id;
        });

        return res.status(201).json({ message: "Usher job posted and linked to the event.", jobId });
    } catch (error) {
        return sendError(res, error);
    }
}

async function setEventStatus(req, res) {
    try {
        if (!mongoose.isObjectIdOrHexString(req.params.id)) fail(400, "Invalid event ID.");
        const event = await CampusEvent.findById(req.params.id);
        if (!event) fail(404, "Event not found.");
        const status = req.body?.status;
        if (!STATUS_TRANSITIONS[event.status].includes(status)) fail(409, "That status change is unavailable.");
        if (status === "Published") await validateJobLink(event.usherJob);
        event.set({ status, updatedBy: req.user._id });
        await event.save();
        res.json({ message: `Event ${status.toLowerCase()}.` });
    } catch (error) {
        return sendError(res, error);
    }
}

module.exports = { PUBLISHERS, STUDENTS, listEvents, getEvent, getPoster, saveEvent, postUsherJob, setEventStatus, setFavorite };
