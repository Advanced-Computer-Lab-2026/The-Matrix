// Student jobs: Junior TA positions and event ushers.
//   Administrators and coordinators post, edit, close and reopen jobs.
//   Students see open jobs whose application deadline has not passed.
const mongoose = require("mongoose");
const JobPosting = require("../models/JobPosting");
const Course = require("../models/Course");
const JobApplication = require("../models/JobApplication");

const { JOB_TYPES, JOB_STATUSES } = JobPosting;
const STAFF_ROLES = new Set(["administrator", "coordinator"]);
const EDITABLE_FIELDS = [
    "type", "title", "description", "course", "eventName", "eventDate", "eventLocation",
    "deadline"
];

class RequestError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
const fail = (status, message) => { throw new RequestError(status, message); };

function sendError(res, error, fallback) {
    if (error instanceof mongoose.Error.ValidationError) {
        const first = Object.values(error.errors)[0];
        return res.status(400).json({ message: first?.message || "The job details are not valid" });
    }
    if (error instanceof mongoose.Error.CastError) {
        return res.status(400).json({ message: `Invalid value for ${error.path}` });
    }
    if (!error.status) console.error(fallback, error);
    return res.status(error.status || 500).json({ message: error.status ? error.message : fallback });
}

// A deadline is a whole day: a job stays open until that day ends.
function startOfToday(now = new Date()) {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    return day;
}

// Keeps only the fields that belong to the job type, so a Junior TA job never
// carries event details and an usher job never carries a course.
function buildJobFields(body, existing = {}) {
    const fields = {};
    for (const field of EDITABLE_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(body || {}, field)) fields[field] = body[field];
    }
    const type = fields.type ?? existing.type;
    if (!JOB_TYPES.includes(type)) fail(400, "Choose Junior TA or Event usher as the job type");
    for (const field of ["title", "description", "eventName", "eventLocation"]) {
        if (typeof fields[field] === "string") fields[field] = fields[field].trim();
    }
    if (fields.course === "") fields.course = null;
    if (fields.course != null && !mongoose.isValidObjectId(fields.course)) fail(400, "Choose a valid course");
    if (fields.eventDate === "") fields.eventDate = null;

    if (type === "junior_ta") Object.assign(fields, { eventName: "", eventDate: null, eventLocation: "" });
    else fields.course = null;
    return fields;
}

function assertDeadlineNotPast(deadline, now = new Date()) {
    if (deadline && new Date(deadline) < startOfToday(now)) fail(400, "The application deadline cannot be in the past");
}

async function assertCourseExists(courseId) {
    if (courseId && !(await Course.exists({ _id: courseId }))) fail(404, "The selected course was not found");
}

function populateJob(query) {
    return query
        .populate("course", "code name")
        .populate("createdBy", "fullName role")
        .populate("updatedBy", "fullName role");
}

// GET /api/jobs  (staff: every job; students: open jobs before their deadline)
async function listJobs(req, res) {
    try {
        const { type, status } = req.query || {};
        const filter = {};
        if (type) {
            if (!JOB_TYPES.includes(type)) fail(400, "Unknown job type");
            filter.type = type;
        }
        if (STAFF_ROLES.has(req.user.role)) {
            if (status) {
                if (!JOB_STATUSES.includes(status)) fail(400, "Unknown job status");
                filter.status = status;
            }
            const jobs = await populateJob(JobPosting.find(filter).sort({ createdAt: -1 }));
            // Applicant counts per job (withdrawn applications are not counted).
            const applications = await JobApplication.find({ job: { $in: jobs.map((j) => j._id) }, status: { $ne: "Withdrawn" } })
                .select("job status");
            const counts = {};
            for (const a of applications) {
                const c = counts[String(a.job)] ??= { total: 0, pending: 0 };
                c.total += 1;
                if (a.status === "Pending") c.pending += 1;
            }
            const withCounts = jobs.map((job) => ({
                ...(job.toObject ? job.toObject() : job),
                applicants: counts[String(job._id)] || { total: 0, pending: 0 }
            }));
            return res.status(200).json({ count: jobs.length, jobs: withCounts });
        }
        Object.assign(filter, { status: "Open", deadline: { $gte: startOfToday() } });
        const jobs = await JobPosting.find(filter)
            .select("-createdBy -updatedBy")
            .populate("course", "code name")
            .sort({ deadline: 1 });
        // Tell the student which of these jobs they already applied to.
        const mine = await JobApplication.find({ user: req.user._id, job: { $in: jobs.map((j) => j._id) } })
            .select("job status");
        const statusByJob = new Map(mine.map((a) => [String(a.job), a.status]));
        const withStatus = jobs.map((job) => ({
            ...(job.toObject ? job.toObject() : job),
            myApplicationStatus: statusByJob.get(String(job._id)) || null
        }));
        return res.status(200).json({ count: jobs.length, jobs: withStatus });
    } catch (error) {
        return sendError(res, error, "Failed to retrieve jobs");
    }
}

// POST /api/jobs  (administrator, coordinator)
async function createJob(req, res) {
    try {
        const fields = buildJobFields(req.body);
        assertDeadlineNotPast(fields.deadline);
        await assertCourseExists(fields.course);
        const job = await JobPosting.create({ ...fields, status: "Open", createdBy: req.user._id });
        const saved = await populateJob(JobPosting.findById(job._id));
        return res.status(201).json({ message: "Job posted.", job: saved });
    } catch (error) {
        return sendError(res, error, "Failed to post the job");
    }
}

// PUT /api/jobs/:id  (administrator, coordinator; any staff member may edit any job)
async function updateJob(req, res) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) fail(400, "Invalid job ID");
        const job = await JobPosting.findById(req.params.id);
        if (!job) fail(404, "Job not found");
        const fields = buildJobFields(req.body, job);
        if (fields.deadline !== undefined && String(new Date(fields.deadline)) !== String(job.deadline)) {
            assertDeadlineNotPast(fields.deadline);
        }
        if (fields.course && String(fields.course) !== String(job.course)) await assertCourseExists(fields.course);
        job.set(fields);
        job.updatedBy = req.user._id;
        await job.save();
        const saved = await populateJob(JobPosting.findById(job._id));
        return res.status(200).json({ message: "Job updated.", job: saved });
    } catch (error) {
        return sendError(res, error, "Failed to update the job");
    }
}

// PATCH /api/jobs/:id/status  { status: "Open" | "Closed" }  (administrator, coordinator)
async function setJobStatus(req, res) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) fail(400, "Invalid job ID");
        const status = req.body?.status;
        if (!JOB_STATUSES.includes(status)) fail(400, "Status must be Open or Closed");
        const job = await JobPosting.findById(req.params.id);
        if (!job) fail(404, "Job not found");
        if (job.status === status) fail(409, `This job is already ${status.toLowerCase()}`);
        if (status === "Open") assertDeadlineNotPast(job.deadline);
        job.status = status;
        job.updatedBy = req.user._id;
        await job.save();
        const saved = await populateJob(JobPosting.findById(job._id));
        return res.status(200).json({ message: status === "Open" ? "Job reopened." : "Job closed.", job: saved });
    } catch (error) {
        return sendError(res, error, "Failed to change the job status");
    }
}

module.exports = { listJobs, createJob, updateJob, setJobStatus, assertDeadlineNotPast, buildJobFields, startOfToday };
