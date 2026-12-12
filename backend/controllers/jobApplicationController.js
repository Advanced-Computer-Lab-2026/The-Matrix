// Job application questions and applications.
//   Staff (administrator, coordinator) edit the question set of each job type,
//   review applicants, invite them to an interview or reject them.
//   Students answer the questions to apply, follow their status and may withdraw.
const mongoose = require("mongoose");
const JobPosting = require("../models/JobPosting");
const JobApplication = require("../models/JobApplication");
const JobQuestionSet = require("../models/JobQuestionSet");
const Student = require("../models/Student");
const AcademicRecord = require("../models/AcademicRecord");
const { defaultQuestions, normalizeQuestions, validateAnswers } = require("../services/jobQuestions");
const { TYPES, notifyUsers } = require("../services/notify");
const { startOfToday } = require("./jobController");
const { eligibilityForJobs, courseResult } = require("../services/jobEligibility");
const { wallTime } = require("../services/appointmentTimes");
const { universityTimeZone } = require("../services/calendarEvents");
const { loadTimetable, checkTimetable } = require("../services/jobSchedule");

const JOB_TYPES = JobPosting.JOB_TYPES;
const NOTE_LIMIT = 1000;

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
        return res.status(400).json({ message: first?.message || "The details are not valid" });
    }
    if (error?.code === 11000) return res.status(409).json({ message: "You have already applied to this job" });
    if (error instanceof mongoose.Error.VersionError) {
        return res.status(409).json({ message: "This application changed. Reload it before trying again." });
    }
    if (!error.status) console.error(fallback, error);
    return res.status(error.status || 500).json({ message: error.status ? error.message : fallback });
}

function recordChange(application, label, note, at = new Date()) {
    if (!application.history.length) {
        application.history.push({ label: "Application submitted", at: application.submittedAt });
        if (application.status !== "Pending") application.history.push({
            label: application.status, at: application.status === "Withdrawn" ? application.updatedAt || at : application.decidedAt || at,
            note: application.decisionNote
        });
    }
    application.history.push({ label, note, at });
}

function readNote(body) {
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    if (note.length > NOTE_LIMIT) fail(400, `The note must be at most ${NOTE_LIMIT} characters`);
    return note;
}

async function questionsFor(jobType) {
    const saved = await JobQuestionSet.findOne({ jobType });
    const questions = saved?.questions?.length ? saved.questions : defaultQuestions(jobType);
    return questions.map((q) => (q.toObject ? q.toObject() : q));
}

// GET /api/jobs/questions  (staff and students): the question set of each job type.
async function getQuestionSets(req, res) {
    try {
        const sets = {};
        for (const type of JOB_TYPES) sets[type] = await questionsFor(type);
        return res.status(200).json({ questions: sets });
    } catch (error) {
        return sendError(res, error, "Failed to load the application questions");
    }
}

// PUT /api/jobs/questions/:type  { questions: [...] }  (administrator, coordinator)
async function updateQuestionSet(req, res) {
    try {
        const jobType = req.params.type;
        if (!JOB_TYPES.includes(jobType)) fail(400, "Unknown job type");
        const questions = normalizeQuestions(req.body?.questions);
        const saved = await JobQuestionSet.findOneAndUpdate(
            { jobType },
            { $set: { questions, updatedBy: req.user._id } },
            { upsert: true, returnDocument: "after", runValidators: true }
        );
        return res.status(200).json({ message: "Application questions saved.", questions: saved.questions });
    } catch (error) {
        return sendError(res, error, "Failed to save the application questions");
    }
}

// DELETE /api/jobs/questions/:type  (administrator, coordinator): back to the default questions.
async function resetQuestionSet(req, res) {
    try {
        const jobType = req.params.type;
        if (!JOB_TYPES.includes(jobType)) fail(400, "Unknown job type");
        await JobQuestionSet.deleteOne({ jobType });
        return res.status(200).json({ message: "Default questions restored.", questions: defaultQuestions(jobType) });
    } catch (error) {
        return sendError(res, error, "Failed to restore the default questions");
    }
}

// POST /api/jobs/:id/apply  { answers: { questionId: value } }  (students)
async function applyToJob(req, res) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) fail(400, "Invalid job ID");
        const job = await JobPosting.findById(req.params.id);
        if (!job || job.status !== "Open") fail(404, "This job is not open for applications");
        if (job.deadline < startOfToday()) fail(409, "The application deadline for this job has passed");
        const student = await Student.findOne({ user: req.user._id });
        if (!student) fail(404, "Your student record was not found");
        const eligibility = (await eligibilityForJobs([job], req.user._id, student)).get(String(job._id));
        if (eligibility && eligibility.status !== "eligible") {
            return res.status(422).json({ message: "Your academic record does not meet all the required criteria.", eligibility });
        }

        const answers = validateAnswers(await questionsFor(job.type), req.body?.answers);
        const existing = await JobApplication.findOne({ job: job._id, user: req.user._id });
        if (existing && existing.status !== "Withdrawn") fail(409, "You have already applied to this job");

        let application;
        if (existing) {
            const submittedAt = new Date();
            recordChange(existing, "Application resubmitted", "", submittedAt);
            existing.set({
                answers, status: "Pending", submittedAt, interview: { at: null, location: "" },
                decisionNote: "", decidedBy: null, decidedAt: null
            });
            application = await existing.save();
        } else {
            application = await JobApplication.create({ job: job._id, student: student._id, user: req.user._id, answers,
                history: [{ label: "Application submitted", at: new Date() }] });
        }
        return res.status(201).json({ message: "Application sent.", application });
    } catch (error) {
        return sendError(res, error, "Failed to send the application");
    }
}

// GET /api/jobs/my-applications  (students)
async function getMyApplications(req, res) {
    try {
        const applications = await JobApplication.find({ user: req.user._id })
            .populate({ path: "job", select: "type title course eventName eventDate eventLocation deadline status session", populate: { path: "course", select: "code name" } })
            .sort({ submittedAt: -1 });
        const timed = applications.find(row => (row.status === "Interview scheduled" && row.interview?.at)
            || (row.status === "Accepted" && row.job?.session?.startsAt));
        const timetable = timed ? await loadTimetable(timed.student) : null;
        return res.status(200).json({ count: applications.length, applications: applications.map(row => ({
            ...(row.toObject ? row.toObject() : row),
            interviewConflict: row.status === "Interview scheduled" && row.interview?.at
                ? checkTimetable(timetable, { startsAt: row.interview.at, endsAt: row.interview.endsAt || new Date(+new Date(row.interview.at) + 30 * 60_000) })
                : null,
            sessionConflict: row.status === "Accepted" ? checkTimetable(timetable, row.job?.session) : null
        })) });
    } catch (error) {
        return sendError(res, error, "Failed to load your applications");
    }
}

// PATCH /api/jobs/applications/:id/withdraw  (the student who applied)
async function withdrawApplication(req, res) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) fail(400, "Invalid application ID");
        const application = await JobApplication.findById(req.params.id);
        if (!application || String(application.user) !== String(req.user._id)) fail(404, "Application not found");
        if (!JobApplication.ACTIVE_STATUSES.includes(application.status)) {
            fail(409, `This application is already ${application.status.toLowerCase()}`);
        }
        recordChange(application, "Application withdrawn");
        application.status = "Withdrawn";
        await application.save();
        return res.status(200).json({ message: "Application withdrawn.", application });
    } catch (error) {
        return sendError(res, error, "Failed to withdraw the application");
    }
}

// The student's best grade in the course from their academic record (GUC scale: lower is better).
async function recordedCourseGrade(studentId, courseId) {
    if (!courseId) return null;
    const records = await AcademicRecord.find({ student: studentId, course: courseId, status: "completed" }).select("grade");
    return courseResult(records).grade;
}

// GET /api/jobs/:id/applications  (administrator, coordinator)
async function listApplications(req, res) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) fail(400, "Invalid job ID");
        const job = await JobPosting.findById(req.params.id).populate("course", "code name");
        if (!job) fail(404, "Job not found");
        const applications = await JobApplication.find({ job: job._id })
            .populate({ path: "student", select: "studentId major currentSemester gpa" })
            .populate("user", "fullName email")
            .populate("decidedBy", "fullName")
            .sort({ submittedAt: 1 });
        // Staff see the system's own GPA and course grade next to the student's answers.
        const result = [];
        for (const application of applications) {
            const plain = application.toObject ? application.toObject() : application;
            plain.record = {
                gpa: application.student?.gpa ?? null,
                courseGrade: job.type === "junior_ta"
                    ? await recordedCourseGrade(application.student?._id || application.student, job.course?._id || job.course)
                    : null
            };
            result.push(plain);
        }
        return res.status(200).json({ job, count: result.length, applications: result });
    } catch (error) {
        return sendError(res, error, "Failed to load the applications");
    }
}

// PATCH /api/jobs/applications/:id/decision  (administrator, coordinator)
//   { decision: "interview", interviewAt, location, note }  invite (or reschedule) an interview
//   { decision: "reject", note }                            reject the application
async function decideApplication(req, res) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) fail(400, "Invalid application ID");
        const { decision } = req.body || {};
        const note = readNote(req.body);
        if (!["interview", "reject", "review", "accept"].includes(decision)) fail(400, "Choose an application decision");

        const application = await JobApplication.findById(req.params.id);
        if (!application) fail(404, "Application not found");
        if (!JobApplication.ACTIVE_STATUSES.includes(application.status)) {
            fail(409, `This application is already ${application.status.toLowerCase()}`);
        }
        if (decision === "review" && application.status !== "Pending") fail(409, "Only a pending application can be moved to review");
        const job = await JobPosting.findById(application.job);
        const jobTitle = job?.title || "the job";

        let notification, message;
        if (decision === "interview") {
            const local = req.body?.interviewLocal;
            const parts = typeof local === "string" && /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(local);
            if (local !== undefined && !parts) fail(400, "Choose a valid interview date and time");
            const at = parts ? wallTime(parts[1], parts[2], universityTimeZone()) : new Date(req.body?.interviewAt);
            const duration = req.body?.duration ?? 30;
            if (!Number.isInteger(duration) || duration < 5 || duration > 120) fail(400, "Choose an interview duration of 5 to 120 minutes");
            const location = typeof req.body?.location === "string" ? req.body.location.trim() : "";
            if (Number.isNaN(at.getTime())) fail(400, "Choose the interview date and time");
            if (at <= new Date()) fail(400, "The interview must be in the future");
            if (!location) fail(400, "Enter where on campus the interview takes place");
            if (location.length > 200) fail(400, "The location must be at most 200 characters");
            const rescheduled = application.status === "Interview scheduled";
            recordChange(application, rescheduled ? "Interview rescheduled" : "Interview scheduled", note);
            application.set({ status: "Interview scheduled", interview: { at, location, endsAt: new Date(+at + duration * 60_000) } });
            const when = at.toLocaleString("en-GB", { dateStyle: "full", timeStyle: "short", timeZone: process.env.UNIVERSITY_TIMEZONE || "Africa/Cairo" });
            notification = {
                type: TYPES.JOB_INTERVIEW_SCHEDULED,
                title: rescheduled ? `Interview rescheduled: ${jobTitle}` : `Interview invitation: ${jobTitle}`,
                message: `Your interview for ${jobTitle} is on ${when} at ${location}.${note ? ` ${note}` : ""}`
            };
            message = "Interview scheduled and the student notified.";
        } else if (decision === "reject") {
            recordChange(application, "Application rejected", note);
            application.status = "Rejected";
            notification = {
                type: TYPES.JOB_APPLICATION_REJECTED,
                title: `Application not selected: ${jobTitle}`,
                message: `Your application for ${jobTitle} was not selected.${note ? ` ${note}` : ""}`
            };
            message = "Application rejected and the student notified.";
        } else {
            const label = decision === "accept" ? "Application accepted" : "Application under review";
            recordChange(application, label, note);
            application.status = decision === "accept" ? "Accepted" : "Under review";
            notification = { type: TYPES.JOB_APPLICATION_UPDATED, title: `${label}: ${jobTitle}`,
                message: note || `Your application for ${jobTitle} is ${application.status.toLowerCase()}.` };
            message = decision === "accept" ? "Application accepted." : "Application moved to review.";
        }
        application.set({ decisionNote: note, decidedBy: req.user._id, decidedAt: new Date() });
        await application.save();
        await notifyUsers(application.user, {
            ...notification, relatedEntityType: "JobApplication", relatedEntityId: application._id
        });
        return res.status(200).json({ message, application });
    } catch (error) {
        return sendError(res, error, "Failed to record the decision");
    }
}

async function respondToInterview(req, res) {
    try {
        if (!mongoose.isObjectIdOrHexString(req.params.id)) fail(400, "Invalid application ID");
        const { response } = req.body || {};
        const note = readNote(req.body);
        if (!["confirmed", "reschedule_requested"].includes(response)) fail(400, "Choose how to respond to the interview");
        if (response === "reschedule_requested" && !note) fail(400, "Tell staff which times work for you");
        const application = await JobApplication.findOne({ _id: req.params.id, user: req.user._id });
        if (!application) fail(404, "Application not found");
        if (application.status !== "Interview scheduled" || !application.interview.at || application.interview.at <= new Date()) {
            fail(409, "This interview is no longer open for responses");
        }
        if (+new Date(req.body?.interviewAt) !== +application.interview.at) {
            fail(409, "The interview time has changed. Reload the application and review the new time.");
        }
        if (application.interview.response === response) fail(409, "You already sent this response");
        const label = response === "confirmed" ? "Interview confirmed" : "Interview reschedule requested";
        recordChange(application, label, note);
        application.interview.response = response;
        application.interview.responseNote = note;
        await application.save();
        const job = await JobPosting.findById(application.job);
        await notifyUsers(application.decidedBy || job?.createdBy, {
            type: TYPES.JOB_APPLICATION_UPDATED, title: label, message: `${job?.title || "Job interview"}${note ? `: ${note}` : ""}`,
            relatedEntityType: "JobPosting", relatedEntityId: application.job
        });
        return res.json({ message: `${label}.`, application });
    } catch (error) { return sendError(res, error, "Failed to send the interview response"); }
}

module.exports = {
    getQuestionSets, updateQuestionSet, resetQuestionSet, applyToJob, getMyApplications, withdrawApplication,
    listApplications, decideApplication, respondToInterview
};
