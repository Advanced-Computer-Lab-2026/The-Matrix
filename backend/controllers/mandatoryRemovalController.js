const mongoose = require("mongoose");
const Student = require("../models/Student");
const User = require("../models/User");
const Course = require("../models/Course");
const AcademicRecord = require("../models/AcademicRecord");
const AcademicTerm = require("../models/AcademicTerm");
const MandatoryRemovalRequest = require("../models/MandatoryRemovalRequest");
const Schedule = require("../models/Schedule");
const { assertCanAdvise } = require("../services/advisingAccess");
const { removalCases, secondMakeupSelection, secondMakeupEligibility } = require("../services/mandatoryRemovalPolicy");
const { idOf, loadDraftContext } = require("../services/advisingDraft");
const { refreshDraftSeats } = require("../services/draftSeats");
const { restrictedPairCourses } = require("../services/restrictedCoursePairs");
const coordinatorAlerts = require("../services/coordinatorNotifications");

function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function handleError(res, error) {
    const status = error.code === 11000 ? 409 : error.status || 500;
    return res.status(status).json({ message: error.code === 11000 ? "A pending request already exists" :
        error.status ? error.message : "Mandatory removal operation failed" });
}
async function resolveTerm(termId, session = null) {
    if (termId) {
        if (!mongoose.isValidObjectId(termId)) fail(400, "Invalid term ID");
        const term = await AcademicTerm.findById(termId).session(session);
        if (!term) fail(404, "Academic term not found");
        return term;
    }
    const terms = await AcademicTerm.find({ isActive: true }).session(session);
    if (terms.length !== 1) fail(409, "Select an academic term explicitly");
    return terms[0];
}

async function createMandatoryRemovalRequest(req, res) {
    if (req.user?.role !== "advisor") return res.status(403).json({ message: "Only advisors may submit removal requests" });
    try {
        const student = req.student || await Student.findOne({ studentId: req.params.studentId });
        if (!student) fail(404, "Student not found");
        assertCanAdvise(req.user, student);
        const { course, removalCase } = req.body || {};
        // This endpoint deliberately accepts one subject at a time. Never
        // silently accept a bulk payload that could bypass selection validation.
        if (req.body?.courses !== undefined || Array.isArray(course)) fail(400, "Submit one course per removal request. Second Makeup allows at most two subjects per student and term.");
        const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
        if (!mongoose.isValidObjectId(course) || !reason || reason.length > 5000) fail(400, "A valid course and reason (up to 5000 characters) are required");
        const term = await resolveTerm(req.body.term);
        if (!await Course.exists({ _id: course })) fail(404, "Course not found");
        const records = await AcademicRecord.find({ student: student._id }).populate("term", "academicYear season");
        const approved = await MandatoryRemovalRequest.exists({ student: student._id, course, status: "Approved",
            $or: [{ term: term._id }, { term: null }] });
        if (approved) fail(409, "This course already has an approved removal for this term");
        if (await MandatoryRemovalRequest.exists({ student: student._id, course, status: "Pending",
            $or: [{ term: term._id }, { term: null }] })) fail(409, "A pending request already exists for this course");
        let pairedCourse = null;
        const pairs = removalCase === "restricted_pair"
            ? restrictedPairCourses(await loadDraftContext(student, term), course) : [];
        if (removalCase === "restricted_pair") {
            pairedCourse = pairs.find(pair => pair._id === String(req.body.pairedCourse))?._id;
            if (!pairedCourse) fail(409, "Choose a restricted partner from this term's mandatory courses or saved draft. Save draft changes and reload before requesting removal. Physics III theory and practical are allowed together.");
        }
        const cases = removalCases(student, course, records, pairs);
        if (removalCase === "second_makeup" && !secondMakeupEligibility(student, course, records).eligible) {
            fail(409, secondMakeupEligibility(student, course, records).message);
        }
        if (!cases.includes(removalCase)) fail(409, "The selected reason does not match the student's academic records. Reload the draft to see the available removal reasons.");
        const values = { student: student._id, course, term: term._id,
            advisor: req.user._id, reason, removalCase, pairedCourse, status: "Pending" };
        let request;
        if (removalCase === "second_makeup") {
            const session = await mongoose.startSession();
            try {
                await session.withTransaction(async () => {
                    // Serialize simultaneous submissions with each other and
                    // approvals: two browser tabs must not reserve a third slot.
                    const currentStudent = await Student.findOneAndUpdate({ _id: student._id },
                        { $inc: { makeupSelectionRevision: 1 } }, { returnDocument: "after", session });
                    if (!currentStudent) fail(404, "Student not found");
                    assertCanAdvise(req.user, currentStudent);
                    const currentRecords = await AcademicRecord.find({ student: student._id }).populate("term", "academicYear season").session(session);
                    if (!removalCases(currentStudent, course, currentRecords).includes("second_makeup")) {
                        fail(409, secondMakeupEligibility(currentStudent, course, currentRecords).message);
                    }
                    const active = await MandatoryRemovalRequest.find({ student: student._id, status: { $in: ["Pending", "Approved"] },
                        $or: [{ term: term._id }, { term: null }] }).session(session);
                    if (active.some(item => idOf(item.course) === idOf(course))) fail(409, "A pending or approved removal already exists for this course");
                    if (secondMakeupSelection(active).remaining === 0) fail(409, "Second Makeup allows at most two subjects per student and term. Two subjects are already pending or approved.");
                    [request] = await MandatoryRemovalRequest.create([values], { session });
                });
            } finally { await session.endSession(); }
        } else request = await MandatoryRemovalRequest.create(values);
        // Notify once after persistence/transaction commit, never from a retryable
        // transaction callback. Notification failure must not turn a saved request
        // into an error response that encourages the caller to submit it again.
        try {
            await coordinatorAlerts.mandatoryRemovalRequested({ _id: request._id, student, advisor: req.user, course });
        } catch (error) {
            console.error("Mandatory removal coordinator notification failed:", error.message);
        }
        return res.status(201).json({ message: "Removal request submitted", request });
    } catch (error) { return handleError(res, error); }
}

const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
async function requestFilter(query) {
    const filter = {};
    for (const key of ["search", "advisor", "status", "from", "to", "term"]) {
        if (query[key] !== undefined && typeof query[key] !== "string") fail(400, `${key} must be text`);
    }
    if (query.status) {
        if (!["Pending", "Approved", "Rejected"].includes(query.status)) fail(400, "Invalid request status");
        filter.status = query.status;
    }
    for (const key of ["advisor", "term"]) if (query[key]) {
        if (!mongoose.isValidObjectId(query[key])) fail(400, `Invalid ${key} ID`);
        filter[key] = query[key];
    }
    const dates = {};
    for (const key of ["from", "to"]) if (query[key]) {
        const date = new Date(`${query[key]}T00:00:00.000Z`);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(query[key]) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== query[key]) fail(400, "Dates must be valid YYYY-MM-DD values (UTC)");
        dates[key] = date;
    }
    if (dates.from && dates.to && dates.from > dates.to) fail(400, "Submission start date must precede end date");
    if (dates.from || dates.to) {
        filter.submittedAt = {};
        if (dates.from) filter.submittedAt.$gte = dates.from;
        if (dates.to) filter.submittedAt.$lt = new Date(dates.to.getTime() + 86400000);
    }
    if (query.search?.trim()) {
        if (query.search.length > 200) fail(400, "Search must be at most 200 characters");
        const pattern = new RegExp(escapeRegex(query.search.trim()), "i");
        const [students, courses, advisors] = await Promise.all([
            Student.find({ studentId: pattern }).select("_id"),
            Course.find({ code: pattern }).select("_id"),
            User.find({ role: "advisor", $or: [{ fullName: pattern }, { email: pattern }] }).select("_id")
        ]);
        filter.$or = [{ student: { $in: students.map(s => s._id) } },
            { course: { $in: courses.map(c => c._id) } }, { advisor: { $in: advisors.map(a => a._id) } }];
    }
    return filter;
}
function populateRequest(query) {
    return query.populate("student", "studentId major currentSemester")
        .populate("course", "code name creditHours").populate("advisor", "fullName email")
        .populate("coordinator", "fullName email").populate("term", "season academicYear")
        .populate("pairedCourse", "code name");
}
async function listMandatoryRemovalRequests(req, res) {
    if (req.user?.role !== "coordinator") return res.status(403).json({ message: "Coordinator access required" });
    try {
        const filter = await requestFilter(req.query);
        const page = Number(req.query.page || 1);
        if (!Number.isSafeInteger(page) || page < 1 || page > 100000) fail(400, "Invalid page");
        const [requests, total, advisors] = await Promise.all([
            populateRequest(MandatoryRemovalRequest.find(filter).sort({ submittedAt: -1, _id: -1 }).skip((page - 1) * 50).limit(50)).lean(),
            MandatoryRemovalRequest.countDocuments(filter),
            User.find({ role: "advisor" }).select("fullName email").sort({ fullName: 1 }).lean()
        ]);
        return res.json({ requests, total, page, pageSize: 50, advisors });
    } catch (error) { return handleError(res, error); }
}
async function getMandatoryRemovalRequest(req, res) {
    if (req.user?.role !== "coordinator") return res.status(403).json({ message: "Coordinator access required" });
    try {
        if (!mongoose.isValidObjectId(req.params.requestId)) fail(400, "Invalid request ID");
        const request = await populateRequest(MandatoryRemovalRequest.findById(req.params.requestId)).lean();
        if (!request) fail(404, "Removal request not found");
        return res.json({ request });
    } catch (error) { return handleError(res, error); }
}

async function decideMandatoryRemovalRequest(req, res) {
    if (req.user?.role !== "coordinator") return res.status(403).json({ message: "Only coordinators can decide removal requests" });
    let session;
    try {
        if (!mongoose.isValidObjectId(req.params.requestId)) fail(400, "Invalid request ID");
        const status = req.body?.status;
        const responseNote = typeof req.body?.responseNote === "string" ? req.body.responseNote.trim() : "";
        if (!["Approved", "Rejected"].includes(status)) fail(400, "Choose Approved or Rejected");
        if (!responseNote || responseNote.length > 5000) fail(400, "A response note (up to 5000 characters) is required");
        session = await mongoose.startSession();
        let result;
        await session.withTransaction(async () => {
            const original = await MandatoryRemovalRequest.findById(req.params.requestId).session(session);
            if (!original) fail(404, "Removal request not found");
            if (original.status !== "Pending") fail(409, "Only pending requests may be decided");
            // Legacy requests have no term: require an explicit selection rather
            // than silently changing every term or guessing the current one.
            if (!original.term && !req.body.term) fail(409, "Select the applicable term for this legacy request");
            const term = await resolveTerm(original.term || req.body.term, session);
            if (status === "Approved" && original.removalCase === "second_makeup") {
                const currentStudent = await Student.findOneAndUpdate({ _id: original.student },
                    { $inc: { makeupSelectionRevision: 1 } }, { returnDocument: "after", session });
                if (!currentStudent) fail(404, "Student not found");
                const currentRecords = await AcademicRecord.find({ student: original.student }).populate("term", "academicYear season").session(session);
                if (!removalCases(currentStudent, original.course, currentRecords).includes("second_makeup")) fail(409, secondMakeupEligibility(currentStudent, original.course, currentRecords).message + " Reject the stale request.");
                const active = await MandatoryRemovalRequest.find({ student: original.student, removalCase: "second_makeup",
                    status: { $in: ["Pending", "Approved"] }, $or: [{ term: term._id }, { term: null }] }).session(session);
                if (secondMakeupSelection(active).count > 2) fail(409, "Second Makeup allows at most two subjects. Reject excess pending requests before approval.");
            }
            if (status === "Approved" && original.removalCase === "restricted_pair") {
                const currentStudent = await Student.findById(original.student).session(session);
                if (!currentStudent) fail(404, "Student not found");
                await Student.updateOne({ _id: currentStudent._id }, { $inc: { advisingRevision: 1 } }, { session });
                const currentContext = await loadDraftContext(currentStudent, term, session);
                if (!restrictedPairCourses(currentContext, original.course).some(pair => pair._id === idOf(original.pairedCourse))) {
                    fail(409, "This restricted pair no longer applies to the selected term. Reject this request or ask the Advisor to submit a new one.");
                }
            }
            result = await MandatoryRemovalRequest.findOneAndUpdate({ _id: original._id, status: "Pending" },
                { $set: { status, responseNote, term: term._id, coordinator: req.user._id, decidedAt: new Date() } },
                { returnDocument: "after", runValidators: true, session });
            if (!result) fail(409, "This request has already been decided");
            if (status === "Rejected") return;
            const student = await Student.findById(original.student).session(session);
            if (!student) fail(404, "Student not found");
            // Shared write with every draft save prevents write skew even when
            // approval finds no schedule or the course isn't selected yet.
            await Student.updateOne({ _id: student._id }, { $inc: { advisingRevision: 1 } }, { session });
            const context = await loadDraftContext(student, term, session);
            const schedule = context.schedule;
            if (!schedule || schedule.scheduleType !== "advising" || schedule.status === "Processed") return;
            const retained = schedule.courses.filter(item => idOf(item.course) !== idOf(original.course));
            const courseMap = new Map(context.catalogue.map(c => [idOf(c), c]));
            let selectedCreditHours = 0, approvedExtra = 0;
            const courses = retained.map(item => {
                const course = courseMap.get(idOf(item.course));
                if (!course) fail(409, "A draft course no longer exists");
                selectedCreditHours += Number(course.creditHours);
                approvedExtra += Math.min(Number(course.creditHours), context.policy.extraByCourse.get(idOf(course)) || 0);
                return { course: course._id, offering: item.offering, selectedSlots: item.selectedSlots,
                    mandatory: context.policy.mandatory.has(idOf(course)), extraHours: context.policy.extraByCourse.has(idOf(course)) };
            });
            const allowedCreditHours = Math.min((schedule.bachelorProject ? 0 : context.policy.allowed) + approvedExtra, context.policy.maximumApprovedTotal);
            courses.forEach(item => { item.extraHours = Boolean(schedule.bachelorProject) || (selectedCreditHours > context.policy.allowed && context.policy.extraByCourse.has(idOf(item.course))); });
            const updated = await Schedule.findOneAndUpdate({ _id: schedule._id, version: schedule.version, status: { $ne: "Processed" } },
                { $set: { courses, status: "Draft", processedAt: null, selectedCreditHours, allowedCreditHours,
                    extraCreditHours: schedule.bachelorProject ? selectedCreditHours : Math.max(0, selectedCreditHours - context.policy.allowed) }, $inc: { version: 1 } },
                { returnDocument: "after", runValidators: true, session });
            if (!updated) fail(409, "The draft changed during approval");
            await refreshDraftSeats(schedule.courses.map(item => item.offering), session);
            await Student.updateOne({ _id: student._id }, { $set: { workflowStatus: "Draft",
                blockingStep: "Advisor action required", workflowLastUpdated: new Date() } }, { session });
        }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
        return res.json({ message: `Removal request ${status.toLowerCase()}`, request: result });
    } catch (error) { return handleError(res, error); }
    finally { if (session) await session.endSession(); }
}

module.exports = { createMandatoryRemovalRequest, decideMandatoryRemovalRequest,
    listMandatoryRemovalRequests, getMandatoryRemovalRequest, requestFilter };
