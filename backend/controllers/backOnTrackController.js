// Back on Track (Sprint 3 extra feature). See the use-case doc for UC numbers.
//
// The student's Back on Track advisor owns the case: an advising student's own
// advisor, otherwise the active advisor with the fewest open cases. Meetings use the
// shared Advising appointments calendar.
//
// Privacy rule: check-in answers, meeting notes, root causes and the plan are
// returned ONLY to the student and their case advisor (notes: only to the advisor
// who wrote them). Coordinators and Administrators get statuses and anonymous counts.
// This is enforced here, on the server, not just hidden in the UI.

const mongoose = require("mongoose");
const User = require("../models/User");
const Student = require("../models/Student");
const SupportCase = require("../models/SupportCase");
const SupportOffer = require("../models/SupportOffer");
const SupportMeetingNote = require("../models/SupportMeetingNote");
const SupportResource = require("../models/SupportResource");
const SupportPlanItem = require("../models/SupportPlanItem");
const AdvisingAppointment = require("../models/AdvisingAppointment");
const AdvisingReasonClearance = require("../models/AdvisingReasonClearance");
const { TYPES, notifyUsers, notifyStudents } = require("../services/notify");
const bot = require("../services/backOnTrack");
const { termGpas } = require("../services/backOnTrackRules");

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

const openCaseOf = studentId => SupportCase.findOne({ student: studentId, status: "open" });

async function advisorCase(req, caseId) {
    if (!isId(caseId)) fail(400, "Invalid case");
    const supportCase = await SupportCase.findById(caseId);
    if (!supportCase || idOf(supportCase.advisor) !== idOf(req.user._id)) fail(404, "Case not found");
    return supportCase;
}

const meetingView = (appointment, note = null) => ({
    id: idOf(appointment._id), start: appointment.startsAt, end: appointment.endsAt, location: appointment.location,
    reason: appointment.reason, status: appointment.status, past: appointment.startsAt <= new Date(),
    attendance: note?.attendance || null, note: note?.text || ""
});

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

// Appointments with the case advisor from the day the case opened (until it closed).
function caseMeetingsFilter(supportCase) {
    const startsAt = { $gte: supportCase.createdAt };
    if (supportCase.closedAt) startsAt.$lte = supportCase.closedAt;
    return { advisor: supportCase.advisor, student: supportCase.student, startsAt };
}

// ---------------------------------------------------------------- Staff: advisors and assignment (UC-2)

const listAdvisors = handler(async (req, res) => {
    const advisors = await User.find(bot.LIVE_ADVISOR).select("fullName email").sort({ fullName: 1 }).lean();
    const loads = await SupportCase.aggregate([{ $match: { status: "open" } }, { $group: { _id: "$advisor", count: { $sum: 1 } } }]);
    const byId = new Map(loads.map(entry => [idOf(entry._id), entry.count]));
    res.json({
        success: true,
        advisors: advisors.map(a => ({ id: idOf(a._id), fullName: a.fullName, email: a.email, openCases: byId.get(idOf(a._id)) || 0 })),
        waitingForAdvisor: byId.get(null) || 0
    });
});

// Administrator: assign or change a student's Back on Track advisor. Opens a case if needed.
const assignAdvisor = handler(async (req, res) => {
    const { studentId } = req.params;
    const advisorId = req.body?.advisorId;
    if (!isId(studentId) || !isId(advisorId)) fail(400, "Invalid student or advisor");
    const [student, advisor] = await Promise.all([
        Student.findById(studentId),
        User.findOne({ _id: advisorId, ...bot.LIVE_ADVISOR }).lean()
    ]);
    if (!student) fail(404, "Student not found");
    if (!advisor) fail(404, "Active advisor not found");

    let supportCase = await openCaseOf(student._id);
    if (!supportCase) {
        supportCase = await bot.openCase({ student, source: "admin_assignment", advisorId: advisor._id });
    } else if (idOf(supportCase.advisor) !== idOf(advisor._id)) {
        const previous = supportCase.advisor;
        supportCase.advisor = advisor._id;
        await supportCase.save();
        // The previous advisor's notes stay private to them. Booked appointments are
        // kept; that advisor can cancel them from Advising appointments.
        if (previous) await notifyUsers([previous], { type: TYPES.SUPPORT_ADVISOR_ASSIGNED, title: "Back on Track student reassigned", message: `Student ${student.studentId} was moved to another advisor's Back on Track cases.`, relatedEntityType: "SupportCase", relatedEntityId: supportCase._id });
        await bot.notifyAdvisorAssigned(supportCase, student);
    }
    res.json({ success: true, caseId: idOf(supportCase._id), advisor: { id: idOf(advisor._id), fullName: advisor.fullName } });
});

// ---------------------------------------------------------------- Support catalog (UC-3)

const resourceView = r => ({ id: idOf(r._id), name: r.name, type: r.type, schedule: r.schedule, location: r.location, isActive: r.isActive });

const listResources = handler(async (req, res) => {
    const filter = req.user.role === "administrator" && req.query.all === "true" ? {} : { isActive: true };
    const resources = await SupportResource.find(filter).sort({ type: 1, name: 1 }).lean();
    res.json({ success: true, resources: resources.map(resourceView), types: SupportResource.RESOURCE_TYPES });
});

const createResource = handler(async (req, res) => {
    const { name, type, schedule, location } = req.body || {};
    const resource = await SupportResource.create({ name, type, schedule, location });
    res.status(201).json({ success: true, resource: resourceView(resource) });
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

// ---------------------------------------------------------------- Staff view of one student (UC-5, UC-14, UC-16)

async function staffStudent(req, studentId) {
    if (!isId(studentId)) fail(400, "Invalid student");
    const student = await Student.findById(studentId);
    if (!student) fail(404, "Student not found");
    if (req.user.role === "advisor" && idOf(student.assignedAdvisor) !== idOf(req.user._id)) fail(403, "This student is not assigned to you");
    return student;
}

// UC-5: an advisor offers Back on Track to one of their advising students.
const refer = handler(async (req, res) => {
    const student = await staffStudent(req, req.body?.studentId);
    const reason = String(req.body?.reason || "").trim().slice(0, 500);
    if (await SupportCase.exists({ student: student._id, status: "open" })) fail(409, "This student is already in Back on Track");
    if (await SupportOffer.exists({ student: student._id, status: "pending" })) fail(409, "This student already has an offer waiting");
    const offer = await SupportOffer.create({ student: student._id, source: "advisor_referral", referredBy: req.user._id, reason });
    await notifyStudents([student], {
        type: TYPES.SUPPORT_OFFERED,
        title: "Your advisor offered you Back on Track",
        message: "Your advisor would like to support you with regular meetings and a study plan. Open Back on Track to accept or decline.",
        relatedEntityType: "SupportOffer",
        relatedEntityId: offer._id
    });
    res.status(201).json({ success: true, referral: { id: idOf(offer._id), status: "Offered" } });
});

// UC-16: what staff may see. Never check-in answers, notes, root causes or the plan.
const staffStudentStatus = handler(async (req, res) => {
    const student = await staffStudent(req, req.params.studentId);
    const [latestOffer, openCase, pendingOffer, transferCleared] = await Promise.all([
        SupportOffer.findOne({ student: student._id, source: "advisor_referral" }).sort({ createdAt: -1 }).lean(),
        SupportCase.findOne({ student: student._id, status: "open" }).populate("advisor", "fullName").lean(),
        SupportOffer.findOne({ student: student._id, status: "pending" }).select("source").lean(),
        AdvisingReasonClearance.exists({ student: student._id, reason: "transfer" })
    ]);
    const statusText = latestOffer
        ? ({ pending: "Offered, waiting for the student", accepted: "Accepted", declined: "Declined", dismissed: "Declined" }[latestOffer.status])
        : null;
    res.json({
        success: true,
        referral: latestOffer ? { status: statusText, referredAt: latestOffer.createdAt } : null,
        canRefer: !openCase && !pendingOffer,
        pendingAiOffer: pendingOffer?.source === "ai_warning",
        supportCase: openCase ? {
            id: idOf(openCase._id),
            openedAt: openCase.createdAt,
            advisor: openCase.advisor ? { id: idOf(openCase.advisor._id), fullName: openCase.advisor.fullName } : null,
            isMine: idOf(openCase.advisor) === idOf(req.user._id)
        } : null,
        transfer: (student.advisingReasons || []).includes("transfer") ? { cleared: Boolean(transferCleared) } : null
    });
});

const clearTransfer = handler(async (req, res) => {
    const student = await staffStudent(req, req.params.studentId);
    if (!(student.advisingReasons || []).includes("transfer")) fail(400, "Transfer is not one of this student's advising reasons");
    await AdvisingReasonClearance.updateOne(
        { student: student._id, reason: "transfer" },
        { $setOnInsert: { student: student._id, reason: "transfer", clearedBy: req.user._id, clearedAt: new Date() } },
        { upsert: true }
    );
    await bot.checkAllCleared(student);
    res.json({ success: true });
});

// ---------------------------------------------------------------- Student (UC-6, 7, 9, 13, 14)

const studentOverview = handler(async (req, res) => {
    const student = await myStudent(req);
    const [offer, supportCase] = await Promise.all([
        SupportOffer.findOne({ student: student._id, status: "pending" }).populate("referredBy", "fullName").lean(),
        SupportCase.findOne({ student: student._id, status: "open" }).populate("advisor", "fullName email").lean()
    ]);
    const lastClosed = supportCase ? null : await SupportCase.findOne({ student: student._id, status: "closed" }).sort({ closedAt: -1 }).lean();
    const visibleCase = supportCase || lastClosed;
    const [meetings, plan, path] = await Promise.all([
        supportCase?.advisor
            ? AdvisingAppointment.find({ ...caseMeetingsFilter({ ...supportCase, advisor: supportCase.advisor._id }), status: { $ne: "Cancelled" } }).sort({ startsAt: 1 }).lean()
            : [],
        visibleCase ? planFor(visibleCase._id) : [],
        student.studentType === "advising" ? bot.pathFor(student) : null
    ]);
    if (path?.allCleared && supportCase) await bot.checkAllCleared(student);
    const now = new Date();
    const upcoming = meetings.filter(m => m.status === "Confirmed" && m.endsAt > now);
    res.json({
        success: true,
        studentType: student.studentType,
        offer: offer ? {
            id: idOf(offer._id), source: offer.source, reason: offer.source === "advisor_referral" ? offer.reason : "",
            referredBy: offer.referredBy?.fullName || null, signals: offer.signals, createdAt: offer.createdAt
        } : null,
        supportCase: visibleCase ? {
            id: idOf(visibleCase._id), status: visibleCase.status, openedAt: visibleCase.createdAt,
            advisor: supportCase?.advisor ? { name: supportCase.advisor.fullName, email: supportCase.advisor.email } : null,
            checkIn: visibleCase.status === "open" ? visibleCase.checkIn : null,
            closeReason: visibleCase.closeReason
        } : null,
        nextMeeting: upcoming[0] ? meetingView(upcoming[0]) : null,
        meetingsHeld: meetings.filter(m => m.endsAt <= now).length,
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
        supportCase = await openCaseOf(student._id) || await bot.openCase({ student, source: offer.source, offer });
    }
    if (offer.source === "advisor_referral" && offer.referredBy) {
        await notifyUsers([offer.referredBy], {
            type: TYPES.SUPPORT_RESPONSE,
            title: "Back on Track offer answered",
            message: `Student ${student.studentId} ${decision === "accept" ? "accepted" : "declined"} your Back on Track offer.`,
            relatedEntityType: "SupportOffer",
            relatedEntityId: offer._id
        });
    }
    res.json({ success: true, status, caseId: supportCase ? idOf(supportCase._id) : null, waitingForAdvisor: supportCase ? !supportCase.advisor : false });
});

const saveCheckIn = handler(async (req, res) => {
    const student = await myStudent(req);
    const supportCase = await openCaseOf(student._id);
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

const updateMyPlanItem = handler(async (req, res) => {
    const student = await myStudent(req);
    if (!isId(req.params.id)) fail(400, "Invalid plan item");
    const status = req.body?.status;
    if (!["not_started", "in_progress", "done"].includes(status)) fail(400, "Invalid status");
    const item = await SupportPlanItem.findOneAndUpdate({ _id: req.params.id, student: student._id }, { $set: { status } }, { returnDocument: "after" });
    if (!item) fail(404, "Plan item not found");
    res.json({ success: true, item: planView(item) });
});

// ---------------------------------------------------------------- Case advisor (UC-8, 11, 12, 17, 19)

const myCases = handler(async (req, res) => {
    const cases = await SupportCase.find({ advisor: req.user._id }).sort({ status: -1, updatedAt: -1 })
        .populate({ path: "student", select: "studentId studentType major currentSemester gpa academicStanding user", populate: { path: "user", select: "fullName" } }).lean();
    const openCases = cases.filter(c => c.status === "open");
    const upcoming = await AdvisingAppointment.find({
        advisor: req.user._id, status: "Confirmed", endsAt: { $gt: new Date() },
        student: { $in: openCases.map(c => c.student?._id).filter(Boolean) }
    }).sort({ startsAt: 1 }).lean();
    const caseIds = cases.map(c => c._id);
    const [held, planned] = await Promise.all([
        SupportMeetingNote.aggregate([{ $match: { supportCase: { $in: caseIds }, author: req.user._id, attendance: "attended" } }, { $group: { _id: "$supportCase", count: { $sum: 1 } } }]),
        SupportPlanItem.aggregate([{ $match: { supportCase: { $in: caseIds } } }, { $group: { _id: "$supportCase", count: { $sum: 1 } } }])
    ]);
    const heldByCase = new Map(held.map(entry => [idOf(entry._id), entry.count]));
    const planByCase = new Map(planned.map(entry => [idOf(entry._id), entry.count]));
    const nextByStudent = new Map();
    for (const appointment of upcoming) if (!nextByStudent.has(idOf(appointment.student))) nextByStudent.set(idOf(appointment.student), appointment);
    res.json({
        success: true,
        cases: cases.map(c => {
            const next = c.status === "open" ? nextByStudent.get(idOf(c.student?._id)) : null;
            return {
                id: idOf(c._id), status: c.status, source: c.source, openedAt: c.createdAt, closedAt: c.closedAt, closeReason: c.closeReason,
                student: { studentId: c.student?.studentId, name: c.student?.user?.fullName, type: c.student?.studentType, gpa: c.student?.gpa, standing: c.student?.academicStanding },
                hasCheckIn: Boolean(c.checkIn?.updatedAt),
                hasRootCause: Boolean(c.rootCauses?.length),
                meetingsHeld: heldByCase.get(idOf(c._id)) || 0,
                planItems: planByCase.get(idOf(c._id)) || 0,
                nextMeeting: next ? meetingView(next) : null
            };
        })
    });
});

const caseDetail = handler(async (req, res) => {
    const supportCase = await advisorCase(req, req.params.id);
    const student = await Student.findById(supportCase.student).populate("user", "fullName email").populate("assignedAdvisor", "fullName").lean();
    const [records, meetings, notes, plan, path] = await Promise.all([
        bot.loadRecords(student._id),
        AdvisingAppointment.find(caseMeetingsFilter(supportCase)).sort({ startsAt: -1 }).lean(),
        SupportMeetingNote.find({ supportCase: supportCase._id, author: req.user._id }).lean(),
        planFor(supportCase._id),
        student.studentType === "advising" ? bot.pathFor(student) : null
    ]);
    const notesByMeeting = new Map(notes.map(note => [idOf(note.appointment), note]));
    res.json({
        success: true,
        case: {
            id: idOf(supportCase._id), status: supportCase.status, source: supportCase.source, openedAt: supportCase.createdAt,
            closedAt: supportCase.closedAt, closeReason: supportCase.closeReason,
            checkIn: supportCase.checkIn, rootCauses: supportCase.rootCauses,
            rootCauseHistory: (supportCase.rootCauseHistory || []).map(entry => ({ causes: entry.causes, recordedAt: entry.recordedAt }))
        },
        student: {
            id: idOf(student._id), studentId: student.studentId, name: student.user?.fullName, email: student.user?.email,
            type: student.studentType, major: student.major, semester: student.currentSemester, gpa: student.gpa,
            standing: student.academicStanding, completedHours: student.completedCreditHours,
            advisingReasons: student.advisingReasons, assignedAdvisor: student.assignedAdvisor?.fullName || null
        },
        termGpas: termGpas(records).map(term => ({ label: term.label, gpa: term.gpa, failedCourses: term.failedCourses })),
        path,
        meetings: meetings.map(m => meetingView(m, notesByMeeting.get(idOf(m._id)))),
        plan,
        options: { rootCauses: SupportCase.ROOT_CAUSES }
    });
});

// UC-11: after a meeting, the advisor records attendance and a private note.
const saveMeetingNote = handler(async (req, res) => {
    if (!isId(req.params.id)) fail(400, "Invalid meeting");
    const appointment = await AdvisingAppointment.findOne({ _id: req.params.id, advisor: req.user._id }).lean();
    if (!appointment || appointment.status === "Cancelled") fail(404, "Meeting not found");
    if (appointment.startsAt > new Date()) fail(409, "Notes can be written once the meeting has started");
    const supportCase = await SupportCase.findOne({ student: appointment.student, advisor: req.user._id, status: "open" }).lean();
    if (!supportCase || appointment.startsAt < supportCase.createdAt) fail(404, "This meeting is not part of an open Back on Track case");
    const attendance = req.body?.attendance;
    if (!["attended", "missed"].includes(attendance)) fail(400, "Choose whether the student attended");
    const text = String(req.body?.text || "").trim();
    if (attendance === "attended" && !text) fail(400, "Write a short note about the meeting");
    const note = await SupportMeetingNote.findOneAndUpdate(
        { appointment: appointment._id, author: req.user._id },
        { $set: { attendance, text, supportCase: supportCase._id } },
        { upsert: true, runValidators: true, returnDocument: "after" }
    );
    res.json({ success: true, meeting: meetingView(appointment, note) });
});

const saveRootCause = handler(async (req, res) => {
    const supportCase = await advisorCase(req, req.params.id);
    if (supportCase.status !== "open") fail(409, "This case is closed");
    const causes = Array.isArray(req.body?.causes) ? [...new Set(req.body.causes)] : [];
    if (!causes.length) fail(400, "Choose at least one cause");
    if (causes.some(cause => !SupportCase.ROOT_CAUSES.includes(cause))) fail(400, "Unknown cause");
    supportCase.rootCauses = causes;
    supportCase.rootCauseHistory.push({ causes, recordedBy: req.user._id, recordedAt: new Date() });
    await supportCase.save();
    res.json({ success: true, rootCauses: supportCase.rootCauses });
});

const addPlanItem = handler(async (req, res) => {
    const supportCase = await advisorCase(req, req.params.id);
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
        if (!title) fail(400, "Pick a catalog resource or write a custom step");
        fields = { title: title.slice(0, 160) };
    }
    const item = await SupportPlanItem.create({ ...fields, goal, supportCase: supportCase._id, student: supportCase.student, addedBy: req.user._id });
    await notifyStudents([supportCase.student], { type: TYPES.SUPPORT_PLAN_UPDATED, title: "Your Back on Track plan was updated", message: `Added: ${item.title}.`, relatedEntityType: "SupportCase", relatedEntityId: supportCase._id });
    res.status(201).json({ success: true, item: planView(item) });
});

const removePlanItem = handler(async (req, res) => {
    const supportCase = await advisorCase(req, req.params.id);
    if (!isId(req.params.itemId)) fail(400, "Invalid plan item");
    const removed = await SupportPlanItem.findOneAndDelete({ _id: req.params.itemId, supportCase: supportCase._id });
    if (!removed) fail(404, "Plan item not found");
    res.json({ success: true });
});

const closeCase = handler(async (req, res) => {
    const supportCase = await advisorCase(req, req.params.id);
    if (supportCase.status !== "open") fail(409, "This case is already closed");
    const reason = req.body?.reason;
    if (!["goals_met", "left_advising_status", "stopped_attending"].includes(reason)) fail(400, "Pick a reason for closing");
    supportCase.status = "closed";
    supportCase.closeReason = reason;
    supportCase.closedAt = new Date();
    await supportCase.save();
    await notifyStudents([supportCase.student], { type: TYPES.SUPPORT_CASE_CLOSED, title: "Back on Track support finished", message: "Your advisor closed your Back on Track case. You can still read your plan. If you need help again, you can be offered support again.", relatedEntityType: "SupportCase", relatedEntityId: supportCase._id });
    res.json({ success: true });
});

// ---------------------------------------------------------------- Statistics (UC-15)

const statistics = handler(async (req, res) => {
    const from = req.query.from ? new Date(req.query.from) : new Date(0);
    const to = req.query.to ? new Date(req.query.to) : new Date();
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) fail(400, "Invalid date range");
    const range = { $gte: from, $lte: to };
    const mask = count => (count > 0 && count < 3 ? "fewer than 3" : count);

    const [aiOffers, referrals, accepted, meetingsHeld, openCases, checkIns, cleared] = await Promise.all([
        SupportOffer.countDocuments({ source: "ai_warning", createdAt: range }),
        SupportOffer.countDocuments({ source: "advisor_referral", createdAt: range }),
        SupportOffer.countDocuments({ status: "accepted", respondedAt: range }),
        SupportMeetingNote.countDocuments({ attendance: "attended", createdAt: range }),
        SupportCase.countDocuments({ status: "open" }),
        SupportCase.aggregate([{ $match: { "checkIn.updatedAt": range } }, { $unwind: "$checkIn.categories" }, { $group: { _id: "$checkIn.categories", count: { $sum: 1 } } }]),
        SupportCase.countDocuments({ $or: [{ clearedAllReasonsAt: range }, { closeReason: "left_advising_status", closedAt: range }] })
    ]);
    res.json({
        success: true,
        statistics: {
            aiWarningsSent: mask(aiOffers),
            advisorReferrals: mask(referrals),
            offersAccepted: mask(accepted),
            meetingsHeld: mask(meetingsHeld),
            openCases: mask(openCases),
            leftAdvisingStatus: mask(cleared),
            checkInCategories: Object.fromEntries(SupportCase.CHECK_IN_CATEGORIES.map(category => [category, mask(checkIns.find(entry => entry._id === category)?.count || 0)]))
        }
    });
});

module.exports = {
    listAdvisors, assignAdvisor,
    listResources, createResource, removeResource, runMonitoringNow, monitoringStatusNow,
    refer, staffStudentStatus, clearTransfer,
    studentOverview, respondToOffer, saveCheckIn, updateMyPlanItem,
    myCases, caseDetail, saveMeetingNote, saveRootCause, addPlanItem, removePlanItem, closeCase,
    statistics
};
