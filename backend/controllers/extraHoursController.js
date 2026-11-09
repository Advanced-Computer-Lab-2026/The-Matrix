const mongoose = require("mongoose");
const Student = require("../models/Student");
const User = require("../models/User");
const Course = require("../models/Course");
const AcademicRecord = require("../models/AcademicRecord");
const AcademicTerm = require("../models/AcademicTerm");
const Schedule = require("../models/Schedule");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const { assertCanAdvise } = require("../services/advisingAccess");
const { prepareExtraHours } = require("../services/extraHoursPolicy");
const { TYPES, notifyStudents } = require("../services/notify");
const idOf = value => String(value?._id || value);
function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function validId(id, label = "request") { if (typeof id !== "string" || !mongoose.isValidObjectId(id)) fail(400, `Invalid ${label} ID`); }
function handleError(res, error) { return res.status(error.status || 500).json({ message: error.status ? error.message : "Extra-hours operation failed" }); }
function staff(user) { if (!["advisor", "coordinator"].includes(user?.role)) fail(403, "Advisor or coordinator access required"); }
function viewer(user) { if (!["advisor", "coordinator", "advising_student"].includes(user?.role)) fail(403, "Access to extra-hours requests is restricted"); }
function populateRequest(query) {
    return query.populate({ path: "student", select: "studentId user major currentSemester", populate: { path: "user", select: "fullName" } })
        .populate("advisor", "fullName email role").populate("decidedBy", "fullName email")
        .populate("courses.course", "code name creditHours").populate("term", "season academicYear")
        .populate("statusHistory.changedBy", "fullName role");
}
async function transaction(work) {
    const session = await mongoose.startSession();
    try {
        let result;
        await session.withTransaction(async () => { result = await work(session); }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
        return result;
    } finally { await session.endSession(); }
}
async function lockStudent(studentId, session) {
    const student = await Student.findOneAndUpdate({ _id: studentId }, { $inc: { advisingRevision: 1 } }, { returnDocument: "after", session });
    if (!student) fail(404, "Student not found");
    return student;
}
async function termFor(termId, session) {
    if (termId) validId(idOf(termId), "term");
    const term = await (termId ? AcademicTerm.findById(termId) : AcademicTerm.findOne({ isActive: true })).session(session);
    if (!term) fail(404, "Academic term not found");
    return term;
}
async function prepare(student, term, inputCourses, session, excludeId, graduatingWithinOneYear = false) {
    const catalogue = await Course.find({}).session(session);
    const records = await AcademicRecord.find({ student: student._id }).session(session);
    const schedule = await Schedule.findOne({ student: student._id, term: term._id }).session(session);
    if (schedule?.status === "Processed") fail(409, "Reopen the processed schedule before requesting or approving extra hours");
    const reservations = await ExtraHoursRequest.find({ student: student._id, term: term._id,
        requestStatus: { $in: ["Pending", "Approved"] }, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }).session(session);
    return prepareExtraHours({ student, catalogue, records, schedule, reservations, inputCourses, graduatingWithinOneYear });
}
function history(status, user, note = "") { return { status, changedBy: user._id, note, changedAt: new Date() }; }

async function extraHoursContext(req, res) {
    try {
        staff(req.user); assertCanAdvise(req.user, req.student);
        const term = await termFor(req.query.term, null);
        const catalogue = await Course.find({ majors: req.student.major });
        const records = await AcademicRecord.find({ student: req.student._id });
        const schedule = await Schedule.findOne({ student: req.student._id, term: term._id }).populate("courses.course", "creditHours");
        const { creditAllowance } = require("../services/advisingDraft");
        const allowance = creditAllowance(req.student);
        const completed = new Set(records.filter(r => r.status === "completed").map(r => idOf(r.course)));
        const repeated = new Set(records.filter(r => ["failed", "unattended"].includes(r.status)).map(r => idOf(r.course)));
        const { companionCategory } = require("../services/bachelorProjectPolicy");
        return res.json({ term, allowance, bachelorProject: schedule?.bachelorProject || null, selectedHours: (schedule?.courses || []).reduce((sum, c) => sum + Number(c.course?.creditHours || 0), 0),
            courses: catalogue.filter(c => !completed.has(idOf(c)) && (!schedule?.bachelorProject || companionCategory(c))).map(c => ({ _id: c._id, code: c.code, name: c.name,
                creditHours: c.creditHours, courseCategory: repeated.has(idOf(c)) ? "repeated" : "new", pricePerHour: repeated.has(idOf(c)) ? 1000 : 800 })) });
    } catch (error) { return handleError(res, error); }
}

async function createExtraHoursRequest(req, res) {
    try {
        staff(req.user);
        if (req.user.role !== "advisor") fail(403, "Only the assigned advisor may submit extra-hours requests");
        const input = req.body?.courses;
        if (!Array.isArray(input) || input.some(item => !mongoose.isValidObjectId(item?.course))) fail(400, "Valid requested courses are required");
        const request = await transaction(async session => {
            if (!req.student) fail(404, "Student not found");
            const student = await lockStudent(req.student._id, session);
            assertCanAdvise(req.user, student);
            const term = await termFor(req.body.term, session);
            const prepared = await prepare(student, term, input, session, null, req.body.graduatingWithinOneYear ?? false);
            const [created] = await ExtraHoursRequest.create([{ student: student._id, advisor: req.user._id, term: term._id,
                ...prepared, requestStatus: "Pending", settlementStatus: "Pending",
                statusHistory: [history("Pending", req.user, "Submitted for coordinator review")] }], { session });
            return created;
        });
        return res.status(201).json({ message: "Extra-hours request submitted", request });
    } catch (error) { return handleError(res, error); }
}

async function listExtraHoursRequests(req, res) {
    try {
        viewer(req.user);
        const query = req.query || {};
        const filter = {};
        for (const key of ["studentId", "requester", "coordinator", "status", "settlementOption", "settlementStatus", "term", "page"]) {
            if (query[key] !== undefined && typeof query[key] !== "string") fail(400, `${key} must be text`);
        }
        if (query.studentId) {
            if (query.studentId.length > 100) fail(400, "Student ID search is too long");
            const escaped = query.studentId.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const students = await Student.find({ studentId: new RegExp(escaped, "i") }).select("_id");
            filter.student = { $in: students.map(s => s._id) };
        }
        for (const [key, field] of [["requester", "advisor"], ["coordinator", "decidedBy"], ["term", "term"]]) if (query[key]) {
            validId(query[key], key); filter[field] = query[key];
        }
        if (query.status) {
            if (!["Pending", "Approved", "Rejected", "Withdrawn"].includes(query.status)) fail(400, "Invalid request status");
            filter.requestStatus = query.status;
        }
        for (const [key, options] of [["settlementOption", ["None", "Pay Now", "Next Installment"]],
            ["settlementStatus", ["Pending", "Awaiting Payment Choice", "Paid", "Deferred to Next Installment", "Failed", "Cancelled", "Refunded"]]]) {
            if (query[key]) {
                if (!options.includes(query[key])) fail(400, `Invalid ${key}`);
                filter[key] = query[key];
            }
        }
        if (req.user.role === "advisor") filter.$and = [...(filter.$and || []), { advisor: req.user._id }];
        else if (req.user.role === "advising_student") {
            const student = await Student.findOne({ user: req.user._id });
            if (!student) fail(404, "Student not found");
            filter.$and = [...(filter.$and || []), { student: student._id }];
        }
        const page = Number(query.page || 1);
        if (!Number.isSafeInteger(page) || page < 1 || page > 100000) fail(400, "Invalid page");
        const [requests, total, requesters] = await Promise.all([
            populateRequest(ExtraHoursRequest.find(filter).sort({ submittedAt: -1, _id: -1 }).skip((page - 1) * 50).limit(50)).lean(),
            ExtraHoursRequest.countDocuments(filter),
            req.user.role === "coordinator" ? User.find({ role: "advisor" }).select("fullName email role").sort({ fullName: 1 }).lean() : []
        ]);
        return res.json({ requests, total, page, pageSize: 50, requesters });
    } catch (error) { return handleError(res, error); }
}

async function getExtraHoursRequest(req, res) {
    try {
        viewer(req.user); validId(req.params.requestId);
        const request = await populateRequest(ExtraHoursRequest.findById(req.params.requestId)).lean();
        if (!request) fail(404, "Extra-hours request not found");
        if (req.user.role === "advisor" && idOf(request.advisor) !== idOf(req.user)) fail(403, "You can only view your own requests");
        if (req.user.role === "advising_student" && idOf(request.student?.user) !== idOf(req.user)) fail(403, "You can only view your own requests");
        return res.json({ request });
    } catch (error) { return handleError(res, error); }
}

async function decideExtraHoursRequest(req, res) {
    try {
        if (req.user?.role !== "coordinator") fail(403, "Only coordinators may decide extra-hours requests");
        validId(req.params.requestId);
        const { status } = req.body || {};
        const responseNote = typeof req.body?.responseNote === "string" ? req.body.responseNote.trim() : "";
        if (!["Approved", "Rejected"].includes(status)) fail(400, "Choose Approved or Rejected");
        if (!responseNote || responseNote.length > 5000) fail(400, "A response note (up to 5000 characters) is required");
        const request = await transaction(async session => {
            const original = await ExtraHoursRequest.findById(req.params.requestId).session(session);
            if (!original) fail(404, "Extra-hours request not found");
            if (original.requestStatus !== "Pending" || original.settlementStatus !== "Pending") fail(409, "Only pending unsettled requests may be decided");
            const student = await lockStudent(original.student, session);
            const changes = { requestStatus: status, responseNote, decidedBy: req.user._id, decidedAt: new Date(),
                settlementStatus: status === "Approved" ? "Awaiting Payment Choice" : "Cancelled" };
            if (status === "Approved") {
                if (student.studentType !== "advising") fail(409, "An advising student is required");
                let prepared;
                try {
                    prepared = await prepare(student, await termFor(original.term, session), original.courses, session, original._id, original.eligibilityChecks.graduatingWithinOneYear);
                } catch (error) {
                    if (error.status === 400) fail(409, "Course hours or category changed; reject this request and submit a new one");
                    throw error;
                }
                if (prepared.totalCost !== original.totalCost || prepared.requestedHours !== original.requestedHours ||
                    prepared.courses.some((c, i) => c.subtotal !== original.courses[i].subtotal || c.pricePerHour !== original.courses[i].pricePerHour)) fail(409, "The itemized cost or hours have changed; submit a new request");
                Object.assign(changes, prepared);
            }
            const entries = [history(status, req.user, responseNote)];
            if (status === "Approved") entries.push(history("Awaiting Payment Choice", req.user, "Coordinator confirmed eligibility and itemized cost"));
            else entries.push(history("Cancelled", req.user, "Settlement cancelled after rejection"));
            const updated = await ExtraHoursRequest.findOneAndUpdate({ _id: original._id, requestStatus: "Pending", settlementStatus: "Pending" },
                { $set: changes, $push: { statusHistory: { $each: entries } } }, { returnDocument: "after", runValidators: true, session });
            if (!updated) fail(409, "The request has already changed");
            return updated;
        });
        // Requirement 117: tell the advising student about the Coordinator decision.
        await notifyStudents([request.student], {
            type: TYPES.EXTRA_HOURS_DECIDED,
            title: `Extra-hours request ${status.toLowerCase()}`,
            message: status === "Approved"
                ? `Your extra-hours request was approved (total ${request.totalCost}). Choose to pay now or add it to your next installment.`
                : `Your extra-hours request was rejected. Note: ${responseNote}`,
            relatedEntityType: "ExtraHoursRequest",
            relatedEntityId: request._id,
            dedupeKey: `extra-hours-decided:${request._id}`
        });
        return res.json({ message: `Extra-hours request ${status.toLowerCase()}`, request });
    } catch (error) { return handleError(res, error); }
}

async function withdrawExtraHoursRequest(req, res) {
    try {
        staff(req.user); validId(req.params.requestId);
        if (req.user.role !== "advisor") fail(403, "Only the requesting advisor may withdraw a request");
        const request = await transaction(async session => {
            const original = await ExtraHoursRequest.findById(req.params.requestId).session(session);
            if (!original) fail(404, "Extra-hours request not found");
            if (idOf(original.advisor) !== idOf(req.user)) fail(403, "Only the requesting advisor or coordinator may withdraw this request");
            if (original.requestStatus !== "Pending" || original.settlementStatus !== "Pending") fail(409, "Only pending unsettled requests can be withdrawn");
            await lockStudent(original.student, session);
            const updated = await ExtraHoursRequest.findOneAndUpdate({ _id: original._id, requestStatus: "Pending", settlementStatus: "Pending" },
                { $set: { requestStatus: "Withdrawn", settlementStatus: "Cancelled", withdrawnAt: new Date() },
                    $push: { statusHistory: { $each: [history("Withdrawn", req.user, "Withdrawn before coordinator approval"), history("Cancelled", req.user, "Settlement cancelled after withdrawal")] } } },
                { returnDocument: "after", runValidators: true, session });
            if (!updated) fail(409, "The request has already changed");
            return updated;
        });
        return res.json({ message: "Extra-hours request withdrawn", request });
    } catch (error) { return handleError(res, error); }
}

async function chooseExtraHoursSettlement(req, res) {
    try {
        if (req.user?.role !== "advising_student") fail(403, "Only the advising student can choose settlement");
        validId(req.params.requestId);
        const option = req.body?.settlementOption;
        if (!["Pay Now", "Next Installment"].includes(option)) fail(400, "Invalid settlement option");
        const request = await transaction(async session => {
            const original = await ExtraHoursRequest.findById(req.params.requestId).session(session);
            if (!original) fail(404, "Extra-hours request not found");
            const student = await lockStudent(original.student, session);
            if (idOf(student.user) !== idOf(req.user)) fail(403, "You can only settle your own request");
            if (original.requestStatus !== "Approved" || original.settlementStatus !== "Awaiting Payment Choice") fail(409, "The request is not awaiting a settlement choice");
            if (original.settlementOption === option) return original;
            const settlementStatus = option === "Next Installment" ? "Deferred to Next Installment" : "Awaiting Payment Choice";
            return ExtraHoursRequest.findOneAndUpdate({ _id: original._id, requestStatus: "Approved", settlementStatus: "Awaiting Payment Choice" },
                { $set: { settlementOption: option, settlementStatus }, $push: { statusHistory: history(settlementStatus, req.user, option) } },
                { returnDocument: "after", runValidators: true, session });
        });
        // Requirement 117: deferred charge created (paid-now notifications belong to the payment flow).
        if (request?.settlementStatus === "Deferred to Next Installment") {
            await notifyStudents([request.student], {
                type: TYPES.DEFERRED_CHARGE_CREATED,
                title: "Charge added to your next installment",
                message: `The extra-hours amount (${request.totalCost}) will be added to your next university installment.`,
                relatedEntityType: "ExtraHoursRequest",
                relatedEntityId: request._id,
                dedupeKey: `deferred-charge:${request._id}`
            });
        }
        return res.json({ message: "Settlement choice saved", request });
    } catch (error) { return handleError(res, error); }
}
module.exports = { extraHoursContext, createExtraHoursRequest, listExtraHoursRequests, getExtraHoursRequest, decideExtraHoursRequest, withdrawExtraHoursRequest, chooseExtraHoursSettlement };
