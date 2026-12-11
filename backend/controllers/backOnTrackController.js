// Back on Track (Sprint 3 extra feature). See the use-case doc for UC numbers.
//
// Privacy rule: check-in answers, session notes, the root cause and the support
// plan are returned ONLY to the student and their current counselor (notes: only
// to the counselor who wrote them). Advisors, Coordinators and Administrators get
// referral statuses, recommendations and anonymous counts — enforced here, on the
// server, not just hidden in the UI.

const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const User = require("../models/User");
const Student = require("../models/Student");
const SupportCase = require("../models/SupportCase");
const SupportOffer = require("../models/SupportOffer");
const CounselingSession = require("../models/CounselingSession");
const CounselingNote = require("../models/CounselingNote");
const SupportResource = require("../models/SupportResource");
const SupportPlanItem = require("../models/SupportPlanItem");
const AdvisorRecommendation = require("../models/AdvisorRecommendation");
const AdvisingReasonClearance = require("../models/AdvisingReasonClearance");
const { TYPES, notifyUsers, notifyStudents, notifyCoordinators } = require("../services/notify");
const bot = require("../services/backOnTrack");
const { termGpas } = require("../services/backOnTrackRules");

const STAFF_DOMAIN = "@guc.edu.eg";
const STUDENT_DOMAIN = "@student.guc.edu.eg";
const CANCEL_LIMIT_MS = 2 * 60 * 60 * 1000;
const idOf = value => (value ? String(value._id || value) : null);
const isId = value => mongoose.isValidObjectId(value);

class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

const handler = fn => async (req, res) => {
    try {
        await fn(req, res);
    } catch (error) {
        if (error instanceof HttpError) return res.status(error.status).json({ success: false, error: error.message });
        if (error?.name === "ValidationError" || error?.name === "CastError") return res.status(400).json({ success: false, error: error.message });
        if (error?.code === 11000) return res.status(409).json({ success: false, error: "This was already done" });
        console.error("[back-on-track]", error);
        return res.status(500).json({ success: false, error: "Something went wrong" });
    }
};

async function myStudent(req) {
    const student = await Student.findOne({ user: req.user._id });
    if (!student) fail(404, "Student record not found");
    return student;
}

async function myOpenCase(student) {
    return SupportCase.findOne({ student: student._id, status: "open" });
}

async function counselorCase(req, caseId) {
    if (!isId(caseId)) fail(400, "Invalid case");
    const supportCase = await SupportCase.findById(caseId);
    if (!supportCase || idOf(supportCase.counselor) !== idOf(req.user._id)) fail(404, "Case not found");
    return supportCase;
}

function sessionView(session) {
    return {
        id: idOf(session._id), start: session.start, end: session.end, place: session.place, status: session.status,
        cancelledBy: session.cancelledBy || null
    };
}

function planView(item, resourcesById = new Map()) {
    const resource = item.resource ? resourcesById.get(idOf(item.resource)) : null;
    return {
        id: idOf(item._id), title: item.title, schedule: item.schedule, location: item.location, goal: item.goal,
        status: item.status, fromCatalog: Boolean(item.resource), noLongerOffered: Boolean(item.resource) && resource?.isActive === false
    };
}

async function planFor(supportCaseId) {
    const items = await SupportPlanItem.find({ supportCase: supportCaseId }).sort({ createdAt: 1 }).lean();
    const resources = await SupportResource.find({ _id: { $in: items.map(item => item.resource).filter(Boolean) } }).lean();
    const byId = new Map(resources.map(resource => [idOf(resource._id), resource]));
    return items.map(item => planView(item, byId));
}

const recommendationView = recommendation => ({
    id: idOf(recommendation._id), type: recommendation.type, reason: recommendation.reason, status: recommendation.status,
    reply: recommendation.reply, recipientRole: recommendation.recipientRole, createdAt: recommendation.createdAt,
    respondedAt: recommendation.respondedAt,
    student: recommendation.student?.studentId ? { id: idOf(recommendation.student._id), studentId: recommendation.student.studentId, name: recommendation.student.user?.fullName || null } : undefined,
    counselor: recommendation.counselor?.fullName ? { name: recommendation.counselor.fullName } : undefined
});

// ---------------------------------------------------------------- Administrator (UC-1, UC-2, UC-3)

const listCounselors = handler(async (req, res) => {
    const counselors = await User.find({ role: "counselor" }).select("fullName email enrollmentStatus").sort({ fullName: 1 }).lean();
    const loads = await SupportCase.aggregate([{ $match: { status: "open" } }, { $group: { _id: "$counselor", count: { $sum: 1 } } }]);
    const byId = new Map(loads.map(entry => [idOf(entry._id), entry.count]));
    res.json({
        success: true,
        counselors: counselors.map(c => ({ id: idOf(c._id), fullName: c.fullName, email: c.email, active: c.enrollmentStatus === "active", openCases: byId.get(idOf(c._id)) || 0 })),
        waitingForCounselor: byId.get(null) || 0
    });
});

const createCounselor = handler(async (req, res) => {
    const fullName = String(req.body?.fullName || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!fullName) fail(400, "Full name is required");
    if (!email.endsWith(STAFF_DOMAIN) || email.endsWith(STUDENT_DOMAIN)) fail(400, "Counselor email must end in @guc.edu.eg");
    if (password.length < 8) fail(400, "Initial password must be at least 8 characters");
    if (await User.exists({ email })) fail(409, "An account with this email already exists");
    const user = await User.create({ fullName, email, password: await bcrypt.hash(password, 10), role: "counselor" });
    res.status(201).json({ success: true, counselor: { id: idOf(user._id), fullName, email, active: true, openCases: 0 } });
});

const setCounselorStatus = handler(async (req, res) => {
    const active = req.body?.active;
    if (typeof active !== "boolean") fail(400, "active must be true or false");
    if (!isId(req.params.id)) fail(400, "Invalid counselor");
    const user = await User.findOneAndUpdate({ _id: req.params.id, role: "counselor" }, { $set: { enrollmentStatus: active ? "active" : "inactive" } }, { returnDocument: "after" });
    if (!user) fail(404, "Counselor not found");
    let unassigned = 0;
    if (!active) {
        // Their students show "No counselor assigned" until someone is reassigned.
        const result = await SupportCase.updateMany({ counselor: user._id, status: "open" }, { $set: { counselor: null } });
        unassigned = result.modifiedCount || 0;
        await CounselingSession.updateMany({ counselor: user._id, status: "available", start: { $gt: new Date() } }, { $set: { status: "removed" } });
    }
    res.json({ success: true, active, studentsUnassigned: unassigned });
});

// UC-2: assign or change a student's counselor. Opens a case if the student has none.
const assignCounselor = handler(async (req, res) => {
    const { studentId } = req.params;
    const counselorId = req.body?.counselorId;
    if (!isId(studentId) || !isId(counselorId)) fail(400, "Invalid student or counselor");
    const [student, counselor] = await Promise.all([
        Student.findById(studentId),
        User.findOne({ _id: counselorId, role: "counselor", enrollmentStatus: "active" }).lean()
    ]);
    if (!student) fail(404, "Student not found");
    if (!counselor) fail(404, "Active counselor not found");

    let supportCase = await myOpenCase(student);
    if (!supportCase) {
        supportCase = await bot.openCase({ student, source: "admin_assignment", counselorId: counselor._id });
    } else if (idOf(supportCase.counselor) !== idOf(counselor._id)) {
        const previous = supportCase.counselor;
        supportCase.counselor = counselor._id;
        await supportCase.save();
        // The old counselor's notes stay private to them; their upcoming slot with this student is cancelled.
        await CounselingSession.updateMany(
            { student: student._id, status: "booked" },
            { $set: { status: "available", student: null, supportCase: null, bookedAt: null, cancelledAt: new Date(), cancelledBy: "counselor" } }
        );
        if (previous) await notifyUsers([previous], { type: TYPES.COUNSELOR_ASSIGNED, title: "Student reassigned", message: `Student ${student.studentId} was reassigned to another counselor.`, relatedEntityType: "SupportCase", relatedEntityId: supportCase._id });
        await bot.notifyCounselorAssigned(supportCase, student);
    }
    res.json({ success: true, caseId: idOf(supportCase._id), counselor: { id: idOf(counselor._id), fullName: counselor.fullName } });
});

// Admin view of a student's counselor (no private data).
const studentCounselor = handler(async (req, res) => {
    if (!isId(req.params.studentId)) fail(400, "Invalid student");
    const supportCase = await SupportCase.findOne({ student: req.params.studentId, status: "open" }).populate("counselor", "fullName").lean();
    res.json({ success: true, counselor: supportCase?.counselor ? { id: idOf(supportCase.counselor._id), fullName: supportCase.counselor.fullName } : null, hasOpenCase: Boolean(supportCase) });
});

const listResources = handler(async (req, res) => {
    const filter = req.user.role === "administrator" && req.query.all === "true" ? {} : { isActive: true };
    const resources = await SupportResource.find(filter).sort({ type: 1, name: 1 }).lean();
    res.json({ success: true, resources: resources.map(r => ({ id: idOf(r._id), name: r.name, type: r.type, schedule: r.schedule, location: r.location, isActive: r.isActive })), types: SupportResource.RESOURCE_TYPES });
});

const createResource = handler(async (req, res) => {
    const { name, type, schedule, location } = req.body || {};
    const resource = await SupportResource.create({ name, type, schedule, location });
    res.status(201).json({ success: true, resource: { id: idOf(resource._id), name: resource.name, type: resource.type, schedule: resource.schedule, location: resource.location, isActive: true } });
});

const removeResource = handler(async (req, res) => {
    if (!isId(req.params.id)) fail(400, "Invalid resource");
    const resource = await SupportResource.findByIdAndUpdate(req.params.id, { $set: { isActive: false } }, { returnDocument: "after" });
    if (!resource) fail(404, "Resource not found");
    res.json({ success: true });
});

// ---------------------------------------------------------------- AI monitoring (UC-4)

// Starts the run in the background (it can take minutes) and returns at once.
const runMonitoringNow = handler(async (req, res) => {
    const { started, status } = bot.startMonitoring({ startedBy: req.user.fullName || req.user.email });
    res.status(started ? 202 : 200).json({ success: true, started, status });
});

const monitoringStatusNow = handler(async (req, res) => {
    res.json({ success: true, status: bot.monitoringStatus() });
});

// ---------------------------------------------------------------- Advisor (UC-5, UC-16, UC-18, UC-14 transfer)

async function advisorStudent(req, studentId) {
    if (!isId(studentId)) fail(400, "Invalid student");
    const student = await Student.findById(studentId);
    if (!student) fail(404, "Student not found");
    if (req.user.role === "advisor" && idOf(student.assignedAdvisor) !== idOf(req.user._id)) fail(403, "This student is not assigned to you");
    return student;
}

const refer = handler(async (req, res) => {
    const student = await advisorStudent(req, req.body?.studentId);
    const reason = String(req.body?.reason || "").trim().slice(0, 500);
    if (await SupportCase.exists({ student: student._id, status: "open" })) fail(409, "This student already has a counselor");
    if (await SupportOffer.exists({ student: student._id, status: "pending" })) fail(409, "This student already has an open referral");
    const offer = await SupportOffer.create({ student: student._id, source: "advisor_referral", referredBy: req.user._id, reason });
    await notifyStudents([student], {
        type: TYPES.SUPPORT_OFFERED,
        title: "Your advisor suggested Back on Track",
        message: "Your advisor thinks a talk with a counselor could help. Open Back on Track to accept or decline.",
        relatedEntityType: "SupportOffer",
        relatedEntityId: offer._id
    });
    res.status(201).json({ success: true, referral: { id: idOf(offer._id), status: "Referred" } });
});

// UC-16: what staff may see about a student's counseling. Never private data.
const staffStudentStatus = handler(async (req, res) => {
    const student = await advisorStudent(req, req.params.studentId);
    const latestReferral = await SupportOffer.findOne({ student: student._id, source: "advisor_referral" }).sort({ createdAt: -1 }).lean();
    const openCase = await SupportCase.findOne({ student: student._id, status: "open" }).select("_id").lean();
    const pendingOffer = await SupportOffer.findOne({ student: student._id, status: "pending" }).select("source").lean();
    const recommendationFilter = { student: student._id };
    if (req.user.role === "advisor") recommendationFilter.advisor = req.user._id;
    const recommendations = await AdvisorRecommendation.find(recommendationFilter).sort({ createdAt: -1 }).populate("counselor", "fullName").lean();
    const statusText = latestReferral
        ? ({ pending: "Referred", accepted: "Accepted", declined: "Declined", dismissed: "Declined" }[latestReferral.status])
        : null;
    const transferCleared = await AdvisingReasonClearance.exists({ student: student._id, reason: "transfer" });
    res.json({
        success: true,
        referral: latestReferral ? { status: statusText, referredAt: latestReferral.createdAt } : null,
        canRefer: !openCase && !pendingOffer,
        pendingAiOffer: pendingOffer?.source === "ai_warning",
        hasCounselor: Boolean(openCase),
        recommendations: recommendations.map(recommendationView),
        transfer: (student.advisingReasons || []).includes("transfer") ? { cleared: Boolean(transferCleared) } : null
    });
});

const myRecommendations = handler(async (req, res) => {
    const filter = req.user.role === "advisor" ? { advisor: req.user._id, recipientRole: "advisor" } : { recipientRole: "coordinator" };
    if (req.query.status) filter.status = req.query.status;
    const list = await AdvisorRecommendation.find(filter).sort({ status: 1, createdAt: -1 })
        .populate({ path: "student", select: "studentId user", populate: { path: "user", select: "fullName" } })
        .populate("counselor", "fullName").lean();
    res.json({ success: true, recommendations: list.map(recommendationView), types: AdvisorRecommendation.RECOMMENDATION_TYPES });
});

const answerRecommendation = handler(async (req, res) => {
    if (!isId(req.params.id)) fail(400, "Invalid recommendation");
    const status = req.body?.status;
    if (!["done", "not_possible"].includes(status)) fail(400, "Status must be done or not_possible");
    const recommendation = await AdvisorRecommendation.findById(req.params.id).populate("student", "studentId");
    if (!recommendation) fail(404, "Recommendation not found");
    const allowed = req.user.role === "advisor"
        ? recommendation.recipientRole === "advisor" && idOf(recommendation.advisor) === idOf(req.user._id)
        : recommendation.recipientRole === "coordinator";
    if (!allowed) fail(403, "This recommendation was not sent to you");
    if (recommendation.status !== "pending") fail(409, "This recommendation was already answered");
    recommendation.status = status;
    recommendation.reply = String(req.body?.reply || "").trim().slice(0, 500);
    recommendation.respondedBy = req.user._id;
    recommendation.respondedAt = new Date();
    await recommendation.save();
    await notifyUsers([recommendation.counselor], {
        type: TYPES.RECOMMENDATION_ANSWERED,
        title: "Your recommendation was answered",
        message: `${status === "done" ? "Done" : "Not possible"} for ${recommendation.student?.studentId || "your student"}${recommendation.reply ? `: ${recommendation.reply}` : "."}`,
        relatedEntityType: "AdvisorRecommendation",
        relatedEntityId: recommendation._id
    });
    res.json({ success: true, recommendation: recommendationView(recommendation) });
});

const clearTransfer = handler(async (req, res) => {
    const student = await advisorStudent(req, req.params.studentId);
    if (!(student.advisingReasons || []).includes("transfer")) fail(400, "Transfer is not one of this student's advising reasons");
    await AdvisingReasonClearance.updateOne(
        { student: student._id, reason: "transfer" },
        { $setOnInsert: { student: student._id, reason: "transfer", clearedBy: req.user._id, clearedAt: new Date() } },
        { upsert: true }
    );
    await bot.checkAllCleared(student);
    res.json({ success: true });
});

// ---------------------------------------------------------------- Student (UC-6, 7, 9, 10, 13, 14)

const studentOverview = handler(async (req, res) => {
    const student = await myStudent(req);
    const [offer, supportCase] = await Promise.all([
        SupportOffer.findOne({ student: student._id, status: "pending" }).populate("referredBy", "fullName").lean(),
        SupportCase.findOne({ student: student._id, status: "open" }).populate("counselor", "fullName email").lean()
    ]);
    const lastClosed = supportCase ? null : await SupportCase.findOne({ student: student._id, status: "closed" }).sort({ closedAt: -1 }).lean();
    const visibleCase = supportCase || lastClosed;
    const [session, plan, path] = await Promise.all([
        CounselingSession.findOne({ student: student._id, status: "booked" }).lean(),
        visibleCase ? planFor(visibleCase._id) : [],
        student.studentType === "advising" ? bot.pathFor(student) : null
    ]);
    if (path?.allCleared && supportCase) await bot.checkAllCleared(student);
    res.json({
        success: true,
        studentType: student.studentType,
        offer: offer ? {
            id: idOf(offer._id), source: offer.source, reason: offer.source === "advisor_referral" ? offer.reason : "",
            referredBy: offer.referredBy?.fullName || null, signals: offer.signals, createdAt: offer.createdAt
        } : null,
        supportCase: visibleCase ? {
            id: idOf(visibleCase._id), status: visibleCase.status,
            counselor: supportCase?.counselor ? { name: supportCase.counselor.fullName, email: supportCase.counselor.email } : null,
            checkIn: visibleCase.status === "open" ? visibleCase.checkIn : null,
            closeReason: visibleCase.closeReason
        } : null,
        upcomingSession: session ? sessionView(session) : null,
        plan,
        path,
        checkInCategories: SupportCase.CHECK_IN_CATEGORIES
    });
});

const respondToOffer = handler(async (req, res) => {
    const student = await myStudent(req);
    const decision = req.body?.decision;
    if (!["accept", "decline", "dismiss"].includes(decision)) fail(400, "Decision must be accept, decline or dismiss");
    if (!isId(req.params.id)) fail(400, "Invalid offer");
    const status = { accept: "accepted", decline: "declined", dismiss: "dismissed" }[decision];
    const offer = await SupportOffer.findOneAndUpdate(
        { _id: req.params.id, student: student._id, status: "pending" },
        { $set: { status, respondedAt: new Date() } },
        { returnDocument: "after" }
    );
    if (!offer) fail(404, "Offer not found or already answered");

    let supportCase = null;
    if (decision === "accept") {
        supportCase = await myOpenCase(student) || await bot.openCase({ student, source: offer.source, offer });
    }
    if (offer.source === "advisor_referral" && offer.referredBy) {
        await notifyUsers([offer.referredBy], {
            type: TYPES.SUPPORT_RESPONSE,
            title: "Referral answered",
            message: `Student ${student.studentId} ${decision === "accept" ? "accepted" : "declined"} your Back on Track referral.`,
            relatedEntityType: "SupportOffer",
            relatedEntityId: offer._id
        });
    }
    res.json({ success: true, status, caseId: supportCase ? idOf(supportCase._id) : null, waitingForCounselor: supportCase ? !supportCase.counselor : false });
});

const saveCheckIn = handler(async (req, res) => {
    const student = await myStudent(req);
    const supportCase = await myOpenCase(student);
    if (!supportCase) fail(409, "Accept support first to fill in the check-in");
    const categories = Array.isArray(req.body?.categories) ? [...new Set(req.body.categories)] : [];
    if (!categories.length) fail(400, "Choose at least one option");
    if (categories.some(category => !SupportCase.CHECK_IN_CATEGORIES.includes(category))) fail(400, "Unknown check-in option");
    const note = String(req.body?.note || "");
    if (note.length > 1000) fail(400, "The note can be at most 1,000 characters");
    supportCase.checkIn = { categories, note: note.trim(), updatedAt: new Date() };
    await supportCase.save();
    res.json({ success: true, checkIn: supportCase.checkIn });
});

const availableSlots = handler(async (req, res) => {
    const student = await myStudent(req);
    const supportCase = await myOpenCase(student);
    if (!supportCase?.counselor) return res.json({ success: true, slots: [], reason: supportCase ? "no_counselor" : "no_case" });
    const slots = await CounselingSession.find({ counselor: supportCase.counselor, status: "available", start: { $gt: new Date() } }).sort({ start: 1 }).limit(60).lean();
    res.json({ success: true, slots: slots.map(sessionView) });
});

const bookSession = handler(async (req, res) => {
    const student = await myStudent(req);
    const supportCase = await myOpenCase(student);
    if (!supportCase?.counselor) fail(409, "You need a counselor before booking");
    if (await CounselingSession.exists({ student: student._id, status: "booked" })) fail(409, "You already have an upcoming session. Cancel it first.");
    if (!isId(req.params.id)) fail(400, "Invalid session");
    let session;
    try {
        // Only the first of two simultaneous bookings succeeds (UC-9).
        session = await CounselingSession.findOneAndUpdate(
            { _id: req.params.id, counselor: supportCase.counselor, status: "available", start: { $gt: new Date() } },
            { $set: { status: "booked", student: student._id, supportCase: supportCase._id, bookedAt: new Date(), cancelledAt: null, cancelledBy: null } },
            { returnDocument: "after" }
        );
    } catch (error) {
        if (error.code === 11000) fail(409, "You already have an upcoming session. Cancel it first.");
        throw error;
    }
    if (!session) fail(409, "This time was just taken");
    const when = session.start.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" });
    await notifyStudents([student], { type: TYPES.COUNSELING_SESSION_BOOKED, title: "Session booked", message: `Your counseling session is on ${when} (${session.place}).`, relatedEntityType: "CounselingSession", relatedEntityId: session._id });
    await notifyUsers([supportCase.counselor], { type: TYPES.COUNSELING_SESSION_BOOKED, title: "Session booked", message: `${student.studentId} booked ${when}.`, relatedEntityType: "CounselingSession", relatedEntityId: session._id });
    res.json({ success: true, session: sessionView(session) });
});

async function cancelSessionDoc(session, by) {
    const student = session.student;
    const caseId = session.supportCase;
    session.status = "available";
    session.student = null;
    session.supportCase = null;
    session.bookedAt = null;
    session.cancelledAt = new Date();
    session.cancelledBy = by;
    await session.save();
    const when = session.start.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" });
    const payload = { type: TYPES.COUNSELING_SESSION_CANCELLED, title: "Session cancelled", relatedEntityType: "SupportCase", relatedEntityId: caseId };
    if (by === "student") await notifyUsers([session.counselor], { ...payload, message: `A student cancelled the session on ${when}.` });
    else if (student) await notifyStudents([student], { ...payload, message: `Your counselor cancelled the session on ${when}. Please book another time.` });
}

const cancelSession = handler(async (req, res) => {
    if (!isId(req.params.id)) fail(400, "Invalid session");
    const session = await CounselingSession.findById(req.params.id);
    if (!session || session.status !== "booked") fail(404, "Booked session not found");
    if (req.user.role === "counselor") {
        if (idOf(session.counselor) !== idOf(req.user._id)) fail(404, "Booked session not found");
        await cancelSessionDoc(session, "counselor");
        return res.json({ success: true });
    }
    const student = await myStudent(req);
    if (idOf(session.student) !== idOf(student._id)) fail(404, "Booked session not found");
    if (session.start.getTime() - Date.now() < CANCEL_LIMIT_MS) fail(409, "Sessions can't be cancelled less than 2 hours before they start. Please contact your counselor.");
    await cancelSessionDoc(session, "student");
    res.json({ success: true });
});

const updateMyPlanItem = handler(async (req, res) => {
    const student = await myStudent(req);
    if (!isId(req.params.id)) fail(400, "Invalid plan item");
    const status = req.body?.status;
    if (!["not_started", "in_progress", "done"].includes(status)) fail(400, "Invalid status");
    const item = await SupportPlanItem.findOneAndUpdate({ _id: req.params.id, student: student._id }, { $set: { status } }, { returnDocument: "after" });
    if (!item) fail(404, "Plan item not found");
    res.json({ success: true, item: planView(item) });
});

// ---------------------------------------------------------------- Counselor (UC-8, 10, 11, 12, 17, 18, 19)

const mySlots = handler(async (req, res) => {
    const from = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const slots = await CounselingSession.find({ counselor: req.user._id, status: { $ne: "removed" }, start: { $gte: from } })
        .sort({ start: 1 }).populate({ path: "student", select: "studentId user", populate: { path: "user", select: "fullName" } }).lean();
    const notes = await CounselingNote.find({ author: req.user._id, session: { $in: slots.map(s => s._id) } }).select("session").lean();
    const withNotes = new Set(notes.map(note => idOf(note.session)));
    res.json({
        success: true,
        slots: slots.map(slot => ({
            ...sessionView(slot), caseId: idOf(slot.supportCase), hasNote: withNotes.has(idOf(slot._id)),
            student: slot.student ? { studentId: slot.student.studentId, name: slot.student.user?.fullName || null } : null
        }))
    });
});

const createSlot = handler(async (req, res) => {
    const start = new Date(req.body?.start);
    const place = String(req.body?.place || "").trim();
    if (Number.isNaN(start.getTime())) fail(400, "Pick a valid date and time");
    if (start <= new Date()) fail(400, "The time must be in the future");
    if (!place) fail(400, "Enter a place (an office or Online)");
    const end = new Date(start.getTime() + CounselingSession.SESSION_MINUTES * 60 * 1000);
    const overlap = await CounselingSession.exists({ counselor: req.user._id, status: { $in: ["available", "booked"] }, start: { $lt: end }, end: { $gt: start } });
    if (overlap) fail(409, "This time overlaps one of your existing slots");
    const slot = await CounselingSession.create({ counselor: req.user._id, start, end, place });
    res.status(201).json({ success: true, slot: sessionView(slot) });
});

const removeSlot = handler(async (req, res) => {
    if (!isId(req.params.id)) fail(400, "Invalid slot");
    const slot = await CounselingSession.findOne({ _id: req.params.id, counselor: req.user._id });
    if (!slot || !["available", "booked"].includes(slot.status)) fail(404, "Slot not found");
    if (slot.status === "booked") {
        if (req.query.confirm !== "true") fail(409, "This slot is booked. Confirm to cancel the session and remove it.");
        await cancelSessionDoc(slot, "counselor");
    }
    slot.status = "removed";
    await slot.save();
    res.json({ success: true });
});

const myCases = handler(async (req, res) => {
    const cases = await SupportCase.find({ counselor: req.user._id }).sort({ status: -1, updatedAt: -1 })
        .populate({ path: "student", select: "studentId studentType major currentSemester gpa academicStanding user", populate: { path: "user", select: "fullName" } }).lean();
    const sessions = await CounselingSession.find({ supportCase: { $in: cases.map(c => c._id) }, status: "booked" }).lean();
    const nextByCase = new Map(sessions.map(s => [idOf(s.supportCase), s]));
    res.json({
        success: true,
        cases: cases.map(c => ({
            id: idOf(c._id), status: c.status, source: c.source, openedAt: c.createdAt, closedAt: c.closedAt,
            student: { studentId: c.student?.studentId, name: c.student?.user?.fullName, type: c.student?.studentType, gpa: c.student?.gpa, standing: c.student?.academicStanding },
            hasCheckIn: Boolean(c.checkIn?.updatedAt),
            rootCauseKinds: [...new Set((c.rootCauses || []).map(cause => cause.kind))],
            nextSession: nextByCase.has(idOf(c._id)) ? sessionView(nextByCase.get(idOf(c._id))) : null
        }))
    });
});

const caseDetail = handler(async (req, res) => {
    const supportCase = await counselorCase(req, req.params.id);
    const student = await Student.findById(supportCase.student).populate("user", "fullName email").populate("assignedAdvisor", "fullName").lean();
    const [records, sessions, notes, plan, recommendations, path] = await Promise.all([
        bot.loadRecords(student._id),
        CounselingSession.find({ supportCase: supportCase._id }).sort({ start: -1 }).lean(),
        CounselingNote.find({ supportCase: supportCase._id, author: req.user._id }).lean(),
        planFor(supportCase._id),
        AdvisorRecommendation.find({ supportCase: supportCase._id }).sort({ createdAt: -1 }).lean(),
        student.studentType === "advising" ? bot.pathFor(student) : null
    ]);
    const notesBySession = new Map(notes.map(note => [idOf(note.session), note]));
    res.json({
        success: true,
        case: {
            id: idOf(supportCase._id), status: supportCase.status, source: supportCase.source, openedAt: supportCase.createdAt,
            closedAt: supportCase.closedAt, closeReason: supportCase.closeReason,
            checkIn: supportCase.checkIn, rootCauses: supportCase.rootCauses,
            rootCauseHistory: (supportCase.rootCauseHistory || []).map(entry => ({ causes: entry.causes, recordedAt: entry.recordedAt }))
        },
        student: {
            studentId: student.studentId, name: student.user?.fullName, type: student.studentType, major: student.major,
            semester: student.currentSemester, gpa: student.gpa, standing: student.academicStanding,
            completedHours: student.completedCreditHours, advisingReasons: student.advisingReasons,
            advisor: student.assignedAdvisor?.fullName || null
        },
        termGpas: termGpas(records).map(term => ({ label: term.label, gpa: term.gpa, failedCourses: term.failedCourses })),
        path,
        sessions: sessions.map(session => ({ ...sessionView(session), note: notesBySession.get(idOf(session._id))?.text || "" })),
        plan,
        recommendations: recommendations.map(recommendationView),
        options: {
            academicCauses: SupportCase.ACADEMIC_CAUSES,
            nonAcademicCauses: SupportCase.NON_ACADEMIC_CAUSES,
            recommendationTypes: AdvisorRecommendation.RECOMMENDATION_TYPES,
            recommendationGoesTo: student.assignedAdvisor ? "advisor" : "coordinator"
        }
    });
});

const saveSessionNote = handler(async (req, res) => {
    if (!isId(req.params.id)) fail(400, "Invalid session");
    const session = await CounselingSession.findOne({ _id: req.params.id, counselor: req.user._id });
    if (!session || !session.supportCase || !["booked", "completed", "missed"].includes(session.status)) fail(404, "Session not found");
    if (session.start > new Date()) fail(409, "Notes can be written once the session has started");
    const attendance = req.body?.attendance;
    if (attendance === "missed") {
        session.status = "missed";
        await session.save();
        return res.json({ success: true, session: sessionView(session) });
    }
    const text = String(req.body?.text || "").trim();
    if (!text) fail(400, "Write a note, or mark the session as missed");
    await CounselingNote.findOneAndUpdate(
        { session: session._id, author: req.user._id },
        { $set: { text, supportCase: session.supportCase } },
        { upsert: true, runValidators: true }
    );
    session.status = "completed";
    await session.save();
    res.json({ success: true, session: sessionView(session) });
});

const saveRootCause = handler(async (req, res) => {
    const supportCase = await counselorCase(req, req.params.id);
    if (supportCase.status !== "open") fail(409, "This case is closed");
    const causes = Array.isArray(req.body?.causes) ? req.body.causes : [];
    if (!causes.length) fail(400, "Record at least one cause");
    for (const cause of causes) {
        const list = cause?.kind === "academic" ? SupportCase.ACADEMIC_CAUSES : cause?.kind === "non_academic" ? SupportCase.NON_ACADEMIC_CAUSES : null;
        if (!list || !list.includes(cause.category)) fail(400, "Each cause needs a valid kind and category");
    }
    const clean = causes.map(cause => ({ kind: cause.kind, category: cause.category }));
    supportCase.rootCauses = clean;
    supportCase.rootCauseHistory.push({ causes: clean, recordedBy: req.user._id, recordedAt: new Date() });
    await supportCase.save();
    res.json({ success: true, rootCauses: supportCase.rootCauses });
});

const addPlanItem = handler(async (req, res) => {
    const supportCase = await counselorCase(req, req.params.id);
    if (supportCase.status !== "open") fail(409, "This case is closed");
    const goal = String(req.body?.goal || "").trim().slice(0, 300);
    let fields;
    if (req.body?.resourceId) {
        if (!isId(req.body.resourceId)) fail(400, "Invalid resource");
        const resource = await SupportResource.findOne({ _id: req.body.resourceId, isActive: true }).lean();
        if (!resource) fail(404, "This resource is no longer offered");
        fields = { resource: resource._id, title: resource.name, schedule: resource.schedule, location: resource.location };
    } else {
        const title = String(req.body?.title || "").trim();
        if (!title) fail(400, "Pick a catalog resource or write a custom goal");
        fields = { title: title.slice(0, 160) };
    }
    const item = await SupportPlanItem.create({ ...fields, goal, supportCase: supportCase._id, student: supportCase.student, addedBy: req.user._id });
    await notifyStudents([supportCase.student], { type: TYPES.SUPPORT_PLAN_UPDATED, title: "Your support plan was updated", message: `Added: ${item.title}.`, relatedEntityType: "SupportCase", relatedEntityId: supportCase._id });
    res.status(201).json({ success: true, item: planView(item) });
});

const removePlanItem = handler(async (req, res) => {
    const supportCase = await counselorCase(req, req.params.id);
    if (!isId(req.params.itemId)) fail(400, "Invalid plan item");
    const removed = await SupportPlanItem.findOneAndDelete({ _id: req.params.itemId, supportCase: supportCase._id });
    if (!removed) fail(404, "Plan item not found");
    res.json({ success: true });
});

const sendRecommendation = handler(async (req, res) => {
    const supportCase = await counselorCase(req, req.params.id);
    if (supportCase.status !== "open") fail(409, "This case is closed");
    // UC-17: only an academic cause can lead to a recommendation.
    if (!(supportCase.rootCauses || []).some(cause => cause.kind === "academic")) fail(409, "Record an academic root cause first. Non-academic causes stay between you and the student.");
    const type = req.body?.type;
    const reason = String(req.body?.reason || "").trim();
    if (!AdvisorRecommendation.RECOMMENDATION_TYPES.includes(type)) fail(400, "Pick a recommendation type");
    if (!reason) fail(400, "Write a short reason with no private details");
    const student = await Student.findById(supportCase.student).select("studentId assignedAdvisor").lean();
    const toAdvisor = Boolean(student.assignedAdvisor);
    const recommendation = await AdvisorRecommendation.create({
        supportCase: supportCase._id, student: student._id, counselor: req.user._id,
        advisor: toAdvisor ? student.assignedAdvisor : null, recipientRole: toAdvisor ? "advisor" : "coordinator",
        type, reason: reason.slice(0, 500)
    });
    const payload = {
        type: TYPES.COUNSELOR_RECOMMENDATION,
        title: "New counselor recommendation",
        message: `A counselor recommends for ${student.studentId}: ${reason.slice(0, 160)}`,
        relatedEntityType: "AdvisorRecommendation",
        relatedEntityId: recommendation._id
    };
    if (toAdvisor) await notifyUsers([student.assignedAdvisor], payload);
    else await notifyCoordinators(payload);
    res.status(201).json({ success: true, recommendation: recommendationView(recommendation) });
});

const closeCase = handler(async (req, res) => {
    const supportCase = await counselorCase(req, req.params.id);
    if (supportCase.status !== "open") fail(409, "This case is already closed");
    const reason = req.body?.reason;
    if (!["goals_met", "left_advising_status", "stopped_attending"].includes(reason)) fail(400, "Pick a reason for closing");
    supportCase.status = "closed";
    supportCase.closeReason = reason;
    supportCase.closedAt = new Date();
    await supportCase.save();
    const upcoming = await CounselingSession.findOne({ supportCase: supportCase._id, status: "booked" });
    if (upcoming) await cancelSessionDoc(upcoming, "counselor");
    await notifyStudents([supportCase.student], { type: TYPES.SUPPORT_CASE_CLOSED, title: "Back on Track support finished", message: "Your counselor closed your support case. You can still read your plan. If you need help again, you can be referred again.", relatedEntityType: "SupportCase", relatedEntityId: supportCase._id });
    res.json({ success: true });
});

// ---------------------------------------------------------------- Statistics (UC-15)

const statistics = handler(async (req, res) => {
    const from = req.query.from ? new Date(req.query.from) : new Date(0);
    const to = req.query.to ? new Date(req.query.to) : new Date();
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) fail(400, "Invalid date range");
    const range = { $gte: from, $lte: to };
    const mask = count => (count > 0 && count < 3 ? "fewer than 3" : count);

    const [aiOffers, referrals, accepted, sessionsHeld, checkIns, cleared] = await Promise.all([
        SupportOffer.countDocuments({ source: "ai_warning", createdAt: range }),
        SupportOffer.countDocuments({ source: "advisor_referral", createdAt: range }),
        SupportOffer.countDocuments({ status: "accepted", respondedAt: range }),
        CounselingSession.countDocuments({ status: "completed", start: range }),
        SupportCase.aggregate([{ $match: { "checkIn.updatedAt": range } }, { $unwind: "$checkIn.categories" }, { $group: { _id: "$checkIn.categories", count: { $sum: 1 } } }]),
        SupportCase.countDocuments({ $or: [{ clearedAllReasonsAt: range }, { closeReason: "left_advising_status", closedAt: range }] })
    ]);
    res.json({
        success: true,
        statistics: {
            aiWarningsSent: mask(aiOffers),
            advisorReferrals: mask(referrals),
            offersAccepted: mask(accepted),
            sessionsHeld: mask(sessionsHeld),
            leftAdvisingStatus: mask(cleared),
            checkInCategories: Object.fromEntries(SupportCase.CHECK_IN_CATEGORIES.map(category => [category, mask(checkIns.find(entry => entry._id === category)?.count || 0)]))
        }
    });
});

module.exports = {
    listCounselors, createCounselor, setCounselorStatus, assignCounselor, studentCounselor,
    listResources, createResource, removeResource, runMonitoringNow, monitoringStatusNow,
    refer, staffStudentStatus, myRecommendations, answerRecommendation, clearTransfer,
    studentOverview, respondToOffer, saveCheckIn, availableSlots, bookSession, cancelSession, updateMyPlanItem,
    mySlots, createSlot, removeSlot, myCases, caseDetail, saveSessionNote, saveRootCause, addPlanItem, removePlanItem,
    sendRecommendation, closeCase, statistics
};
