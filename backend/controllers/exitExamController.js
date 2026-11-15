// Requirements 108, 109 and 115: exit-exam requests.
//   108  An Advisor requests an exit exam for a student who has exactly one
//        remaining failed course that cannot be repeated before graduation.
//   109  The Coordinator approves or rejects the request with a response note.
//   115  The advising student sees the status and the Coordinator's response.
const mongoose = require("mongoose");
const Student = require("../models/Student");
const ExitExamRequest = require("../models/ExitExamRequest");
const { assertCanAdvise } = require("../services/advisingAccess");
const { TYPES, notifyUsers, notifyStudents } = require("../services/notify");
const policy = require("../services/graduationPlanPolicy");

const { fail, idOf } = policy;
const NOTE_LIMIT = 2000;
const STATUSES = ["Pending", "Approved", "Rejected"];

function sendError(res, error, fallback) {
    if (!error.status) console.error(fallback, error);
    return res.status(error.status || 500).json({ message: error.status ? error.message : fallback });
}

const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function populateRequest(query) {
    return query
        .populate({ path: "student", select: "studentId user major", populate: { path: "user", select: "fullName email" } })
        .populate("course", "code name creditHours")
        .populate("advisor", "fullName email")
        .populate("coordinator", "fullName email");
}

// POST /api/exit-exams/student/:studentId  (Advisor) - Req 108
// loadAccessibleStudent has already put the student in req.student.
async function createExitExamRequest(req, res) {
    try {
        const student = req.student;
        assertCanAdvise(req.user, student);

        const { course } = req.body || {};
        const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
        if (!mongoose.isValidObjectId(course)) fail(400, "A valid course is required");
        if (!reason) fail(400, "Explain why the course cannot be placed in the next Winter, Spring or Summer term");
        if (reason.length > NOTE_LIMIT) fail(400, `The reason must be at most ${NOTE_LIMIT} characters`);

        // Exactly one remaining failed course, and it cannot be repeated before graduation.
        const eligibility = policy.exitExamEligibility(await policy.loadPlanningContext(student));
        if (!eligibility.eligible) fail(409, eligibility.reason);
        if (idOf(eligibility.course) !== String(course)) {
            fail(409, `The exit exam must be for the student's only remaining failed course, ${eligibility.course.code}`);
        }

        const existing = await ExitExamRequest.findOne({ student: student._id, course });
        if (existing) {
            fail(409, existing.status === "Rejected"
                ? "The coordinator rejected an exit exam for this course. Place the course in a valid term instead"
                : `An exit-exam request for this course is already ${existing.status.toLowerCase()}`);
        }

        // The model hook notifies the coordinators (Req 120).
        const request = await ExitExamRequest.create({
            student: student._id,
            advisor: req.user._id,
            course,
            reason,
            status: "Pending"
        });
        const populated = await populateRequest(ExitExamRequest.findById(request._id)).lean();
        return res.status(201).json({ message: "Exit-exam request sent to the coordinator", exitExamRequest: populated });
    } catch (error) {
        return sendError(res, error, "Failed to create the exit-exam request");
    }
}

// GET /api/exit-exams?status=&search=  (Advisor, Coordinator)
// A Coordinator sees every request; an Advisor sees only the requests they sent.
async function listExitExamRequests(req, res) {
    try {
        const { status, search } = req.query || {};
        const filter = {};
        if (req.user.role === "advisor") filter.advisor = req.user._id;
        if (status !== undefined) {
            if (!STATUSES.includes(status)) fail(400, `Invalid status. Use one of: ${STATUSES.join(", ")}`);
            filter.status = status;
        }
        if (typeof search === "string" && search.trim()) {
            if (search.length > 100) fail(400, "Search must be at most 100 characters");
            const students = await Student.find({ studentId: new RegExp(escapeRegex(search.trim()), "i") }).select("_id");
            filter.student = { $in: students.map(student => student._id) };
        }
        const requests = await populateRequest(ExitExamRequest.find(filter).sort({ submittedAt: -1, _id: -1 })).lean();
        return res.json({ requests });
    } catch (error) {
        return sendError(res, error, "Failed to load exit-exam requests");
    }
}

// GET /api/exit-exams/my  (Advising Student) - Req 115
async function getMyExitExamRequests(req, res) {
    try {
        const student = await Student.findOne({ user: req.user._id }).select("_id studentType");
        if (!student) fail(404, "Student profile not found");
        if (student.studentType !== "advising") fail(403, "Exit-exam requests are only available to advising students");

        const requests = await ExitExamRequest.find({ student: student._id })
            .sort({ submittedAt: -1, _id: -1 })
            .populate("course", "code name creditHours")
            .populate("advisor", "fullName")
            .populate("coordinator", "fullName")
            .lean();
        return res.json({ requests });
    } catch (error) {
        return sendError(res, error, "Failed to load your exit-exam requests");
    }
}

// PATCH /api/exit-exams/:id/decision  (Coordinator) - Req 109
async function decideExitExamRequest(req, res) {
    try {
        const { decision } = req.body || {};
        const note = typeof req.body?.responseNote === "string" ? req.body.responseNote.trim() : "";
        if (!["Approved", "Rejected"].includes(decision)) fail(400, "Decision must be Approved or Rejected");
        if (!note) fail(400, "A response note is required");
        if (note.length > NOTE_LIMIT) fail(400, `The response note must be at most ${NOTE_LIMIT} characters`);
        if (!mongoose.isValidObjectId(req.params.id)) fail(400, "Invalid exit-exam request ID");

        // Matching on Pending makes concurrent decisions safe: only one wins.
        const decided = await ExitExamRequest.findOneAndUpdate(
            { _id: req.params.id, status: "Pending" },
            { $set: { status: decision, coordinator: req.user._id, responseNote: note, decidedAt: new Date() } },
            { returnDocument: "after" }
        );
        if (!decided) {
            const exists = await ExitExamRequest.exists({ _id: req.params.id });
            fail(exists ? 409 : 404, exists ? "This request was already decided" : "Exit-exam request not found");
        }

        const populated = await populateRequest(ExitExamRequest.findById(decided._id)).lean();
        const code = populated.course?.code || "the course";
        const outcome = decision === "Approved" ? "approved" : "rejected";
        const payload = {
            type: TYPES.EXIT_EXAM_DECIDED,
            title: `Exit-exam request ${outcome}`,
            message: `The coordinator ${outcome} the exit-exam request for ${code}. Note: ${note}`,
            relatedEntityType: "ExitExamRequest",
            relatedEntityId: decided._id,
            dedupeKey: `exit-exam-decided:${decided._id}`
        };
        // Neither call throws, so a notification problem never undoes the decision.
        await notifyUsers(decided.advisor, payload);
        await notifyStudents(decided.student, payload);

        return res.json({ message: `Exit-exam request ${outcome}`, exitExamRequest: populated });
    } catch (error) {
        return sendError(res, error, "Failed to record the decision");
    }
}

module.exports = {
    createExitExamRequest,
    listExitExamRequests,
    getMyExitExamRequests,
    decideExitExamRequest
};
