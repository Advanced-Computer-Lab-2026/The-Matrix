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
    if (!error.status) console.error(fallback, error);
    return res.status(error.status || 500).json({ message: error.status ? error.message : fallback });
}

function startOfToday(now = new Date()) {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    return day;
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

        const answers = validateAnswers(await questionsFor(job.type), req.body?.answers);
        const existing = await JobApplication.findOne({ job: job._id, user: req.user._id });
        if (existing && existing.status !== "Withdrawn") fail(409, "You have already applied to this job");

        let application;
        if (existing) {
            // A withdrawn application is replaced by the new one.
            existing.set({
                answers, status: "Pending", submittedAt: new Date(), interview: { at: null, location: "" },
                decisionNote: "", decidedBy: null, decidedAt: null
            });
            application = await existing.save();
        } else {
            application = await JobApplication.create({ job: job._id, student: student._id, user: req.user._id, answers });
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
            .populate({ path: "job", select: "type title course eventName eventDate eventLocation deadline status", populate: { path: "course", select: "code name" } })
            .sort({ submittedAt: -1 });
        return res.status(200).json({ count: applications.length, applications });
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
        if (!["Pending", "Interview scheduled"].includes(application.status)) {
            fail(409, `This application is already ${application.status.toLowerCase()}`);
        }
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
    const grades = records.map((r) => Number(r.grade)).filter(Number.isFinite);
    return grades.length ? Math.min(...grades) : null;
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
        const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
        if (note.length > NOTE_LIMIT) fail(400, `The note must be at most ${NOTE_LIMIT} characters`);
        if (!["interview", "reject"].includes(decision)) fail(400, "Choose to invite to an interview or reject");

        const application = await JobApplication.findById(req.params.id);
        if (!application) fail(404, "Application not found");
        if (!["Pending", "Interview scheduled"].includes(application.status)) {
            fail(409, `This application is already ${application.status.toLowerCase()}`);
        }
        const job = await JobPosting.findById(application.job);
        const jobTitle = job?.title || "the job";

        let notification;
        if (decision === "interview") {
            const at = new Date(req.body?.interviewAt);
            const location = typeof req.body?.location === "string" ? req.body.location.trim() : "";
            if (Number.isNaN(at.getTime())) fail(400, "Choose the interview date and time");
            if (at <= new Date()) fail(400, "The interview must be in the future");
            if (!location) fail(400, "Enter where on campus the interview takes place");
            if (location.length > 200) fail(400, "The location must be at most 200 characters");
            const rescheduled = application.status === "Interview scheduled";
            application.set({ status: "Interview scheduled", interview: { at, location } });
            const when = at.toLocaleString("en-GB", { dateStyle: "full", timeStyle: "short", timeZone: process.env.UNIVERSITY_TIMEZONE || "Africa/Cairo" });
            notification = {
                type: TYPES.JOB_INTERVIEW_SCHEDULED,
                title: rescheduled ? `Interview rescheduled: ${jobTitle}` : `Interview invitation: ${jobTitle}`,
                message: `Your interview for ${jobTitle} is on ${when} at ${location}.${note ? ` ${note}` : ""}`
            };
        } else {
            application.status = "Rejected";
            notification = {
                type: TYPES.JOB_APPLICATION_REJECTED,
                title: `Application not selected: ${jobTitle}`,
                message: `Your application for ${jobTitle} was not selected.${note ? ` ${note}` : ""}`
            };
        }
        application.set({ decisionNote: note, decidedBy: req.user._id, decidedAt: new Date() });
        await application.save();
        await notifyUsers(application.user, {
            ...notification, relatedEntityType: "JobApplication", relatedEntityId: application._id
        });
        return res.status(200).json({
            message: decision === "interview" ? "Interview scheduled and the student notified." : "Application rejected and the student notified.",
            application
        });
    } catch (error) {
        return sendError(res, error, "Failed to record the decision");
    }
}

module.exports = {
    getQuestionSets, updateQuestionSet, resetQuestionSet, applyToJob, getMyApplications, withdrawApplication,
    listApplications, decideApplication
};
