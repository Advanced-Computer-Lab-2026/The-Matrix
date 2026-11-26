// Normal-student whole-schedule swaps (Requirements 35-39).
//
//   35  createSwapRequest      POST   /api/student-schedules/:studentId/swaps
//   36  listOpenSwapRequests   GET    /api/student-schedules/:studentId/swaps/open
//   37  completeSwapRequest    POST   /api/student-schedules/:studentId/swaps/:swapId/complete
//   38  listMySwapRequests     GET    /api/student-schedules/:studentId/swaps
//   39  withdrawSwapRequest    DELETE /api/student-schedules/:studentId/swaps/:swapId

const mongoose = require("mongoose");
const Student = require("../models/Student");
const AcademicTerm = require("../models/AcademicTerm");
const Schedule = require("../models/Schedule");
const ScheduleTemplate = require("../models/ScheduleTemplate");
const SwapRequest = require("../models/SwapRequest");
const { assertBeforeDeadline, deadlineFor } = require("../services/termDeadlines");
const { validateScheduleItems } = require("../services/scheduleValidation");
const { formatScheduleCourses, buildWeeklyTimetable } = require("../utils/scheduleFormatter");
const { TYPES, notifyStudents } = require("../services/notify");

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

function sendError(res, error, fallback) {
    return res.status(error.status || 500).json({
        message: error.status ? error.message : fallback
    });
}

function idOf(value) {
    return value ? String(value._id || value) : null;
}

function templatePopulation(query) {
    return query.populate({
        path: "courses.courseOffering",
        populate: {
            path: "course",
            select: "code name creditHours recommendedSemester recommendedSemestersByMajor"
        }
    });
}

function templateCodes(template) {
    return template.courses
        .map(item => item.courseOffering?.course?.code)
        .filter(Boolean)
        .sort();
}

// Registered course codes of a schedule whose courses.course is populated.
function scheduleCodes(schedule) {
    const codes = schedule.courses.map(item => item.course?.code).filter(Boolean).sort();
    if (codes.length !== schedule.courses.length) {
        fail(409, "The schedule contains an invalid course reference");
    }
    return codes;
}

function courseSetKey(codes) {
    return codes.join("|");
}

function studyGroupNumber(studyGroup) {
    const match = /^G0*([1-9]\d*)$/.exec(String(studyGroup || "").trim());
    if (!match) fail(409, "The schedule group has an invalid study group name");
    return Number(match[1]);
}

function validateTemplate(template, term, student) {
    if (!template || !template.isPublished) {
        fail(409, "The selected schedule group is not published");
    }
    if (String(template.term) !== String(term._id)) {
        fail(409, "The selected schedule group belongs to another term");
    }
    if (template.major !== student.major || Number(template.semester) !== Number(student.currentSemester)) {
        fail(409, "The selected schedule group is not eligible for this student");
    }
    try {
        validateScheduleItems(template.courses.map(item => ({
            course: item.courseOffering?.course,
            offering: item.courseOffering,
            selectedSlots: item.selectedSlots
        })), {
            term: term._id,
            major: student.major,
            semester: student.currentSemester,
            requireComplete: true,
            requirePublished: true,
            errorStatus: 409
        });
    } catch (error) {
        throw error.status ? error : Object.assign(error, { status: 409 });
    }
}

// Group number plus its complete weekly schedule (no student information).
function groupDetails(template) {
    if (!template) return null;
    const summary = { id: template._id, studyGroup: template.studyGroup };
    try {
        const courses = formatScheduleCourses({
            courses: template.courses.map(item => ({
                course: item.courseOffering?.course,
                offering: item.courseOffering,
                selectedSlots: item.selectedSlots
            }))
        });
        return { ...summary, courses, weeklyTimetable: buildWeeklyTimetable(courses) };
    } catch (error) {
        return { ...summary, courses: [], weeklyTimetable: [] };
    }
}

async function loadStudentForOwner(studentId, userId, session = null) {
    const student = await Student.findOne({ studentId }).session(session);
    if (!student) fail(404, "Student not found");
    if (student.studentType !== "normal") {
        fail(403, "Whole-schedule swaps are only available to normal students");
    }
    if (String(student.user) !== String(userId)) {
        fail(403, "You can only manage your own swap requests");
    }
    return student;
}

function requireNormalStudent(req) {
    if (req.user?.role !== "normal_student") {
        fail(403, "Only normal students can use whole-schedule swaps");
    }
}

async function activeTerm(session = null) {
    const term = await AcademicTerm.findOne({ isActive: true }).session(session);
    if (!term) fail(404, "No active academic term found");
    return term;
}

async function processedSchedule(student, term, session = null) {
    return Schedule.findOne({
        student: student._id,
        term: term._id,
        scheduleType: "standard",
        status: "Processed"
    }).session(session).populate("courses.course", "code name creditHours");
}

/**
 * Marks every Open request of a term as Expired once the swap deadline has
 * passed, and tells each requester. Safe to call on every read and from the
 * scheduled job; returns the number of requests expired.
 */
async function expireOverdueSwaps(term, now = new Date()) {
    let deadline;
    try {
        deadline = deadlineFor(term, "swap");
    } catch (error) {
        return 0;
    }
    if (now < deadline) return 0;

    const overdue = await SwapRequest.find({ term: term._id, status: "Open" }).select("_id requester").lean();
    if (overdue.length === 0) return 0;

    await SwapRequest.updateMany(
        { _id: { $in: overdue.map(request => request._id) }, status: "Open" },
        { $set: { status: "Expired", expiredAt: now } }
    );

    for (const request of overdue) {
        await notifyStudents([request.requester], {
            type: TYPES.SWAP_EXPIRED,
            title: "Swap request expired",
            message: "The swap deadline has passed, so your open whole-schedule swap request has expired.",
            relatedEntityType: "SwapRequest",
            relatedEntityId: request._id,
            dedupeKey: `swap-expired:${request._id}`
        });
    }
    return overdue.length;
}

// Tell students who could complete a newly opened request (Requirement 117).
async function notifyEligibleCompleters(request, requester, key) {
    try {
        const schedules = await Schedule.find({
            term: request.term,
            scheduleType: "standard",
            status: "Processed",
            standardGroup: { $in: request.desiredGroups },
            student: { $ne: requester._id }
        }).populate("courses.course", "code").populate("student", "user studentType major currentSemester");

        const eligible = schedules
            .filter(schedule => schedule.student?.studentType === "normal")
            .filter(schedule => {
                try {
                    return courseSetKey(scheduleCodes(schedule)) === key;
                } catch (error) {
                    return false;
                }
            })
            .map(schedule => schedule.student);

        await notifyStudents(eligible, {
            type: TYPES.SWAP_AVAILABLE,
            title: "New swap request you can complete",
            message: "A student in another group wants to swap into your group. Open the swap center to view it.",
            relatedEntityType: "SwapRequest",
            relatedEntityId: request._id,
            dedupeKey: `swap-available:${request._id}`
        });
    } catch (error) {
        console.error("Swap availability notifications could not be created:", error.message);
    }
}

// Requirement 35
async function createSwapRequest(req, res) {
    try {
        requireNormalStudent(req);
        const student = await loadStudentForOwner(req.params.studentId, req.user._id);
        const term = await activeTerm();
        await expireOverdueSwaps(term);
        assertBeforeDeadline(term, "swap");

        const schedule = await processedSchedule(student, term);
        if (!schedule || !schedule.standardGroup) {
            fail(409, "A processed standard schedule is required before requesting a swap");
        }

        const desiredIds = req.body?.desiredGroups;
        if (!Array.isArray(desiredIds) || desiredIds.length === 0 ||
            desiredIds.some(id => !mongoose.isValidObjectId(id))) {
            fail(400, "desiredGroups must contain at least one valid group ID");
        }
        const uniqueIds = [...new Set(desiredIds.map(String))];
        if (uniqueIds.includes(String(schedule.standardGroup))) {
            fail(400, "The current schedule group cannot be a swap destination");
        }

        const currentGroup = await templatePopulation(ScheduleTemplate.findById(schedule.standardGroup));
        validateTemplate(currentGroup, term, student);

        const registeredCodes = scheduleCodes(schedule);
        const key = courseSetKey(registeredCodes);

        const desiredGroups = await templatePopulation(
            ScheduleTemplate.find({
                _id: { $in: uniqueIds },
                term: term._id,
                major: student.major,
                semester: student.currentSemester,
                isPublished: true
            })
        );
        if (desiredGroups.length !== uniqueIds.length) {
            fail(409, "One or more requested destination groups are unavailable");
        }
        for (const template of desiredGroups) {
            validateTemplate(template, term, student);
            if (courseSetKey(templateCodes(template)) !== key) {
                fail(409, "Swap destinations must contain exactly the same subjects as your schedule");
            }
        }

        if (await SwapRequest.exists({ requester: student._id, term: term._id, status: "Open" })) {
            fail(409, "You already have an open swap request. Withdraw it before submitting a new one");
        }

        let request;
        try {
            request = await SwapRequest.create({
                requester: student._id,
                term: term._id,
                currentGroup: currentGroup._id,
                desiredGroups: desiredGroups.map(group => group._id),
                courseSetKey: key,
                status: "Open"
            });
        } catch (error) {
            // The unique index caught a second request submitted at the same moment.
            if (error?.code === 11000) fail(409, "You already have an open swap request. Withdraw it before submitting a new one");
            throw error;
        }

        await notifyStudents([student], {
            type: TYPES.SWAP_OPENED,
            title: "Swap request submitted",
            message: `Your swap request from ${currentGroup.studyGroup} to ${desiredGroups.map(g => g.studyGroup).join(", ")} is now open.`,
            relatedEntityType: "SwapRequest",
            relatedEntityId: request._id,
            dedupeKey: `swap-opened:${request._id}`
        });
        await notifyEligibleCompleters(request, student, key);

        return res.status(201).json({
            message: "Schedule swap request created successfully",
            swapRequest: {
                id: request._id,
                status: request.status,
                submittedAt: request.submittedAt,
                currentGroup: groupDetails(currentGroup),
                desiredGroups: desiredGroups.map(groupDetails)
            }
        });
    } catch (error) {
        return sendError(res, error, "Failed to create schedule swap request");
    }
}

// Requirement 36
async function listOpenSwapRequests(req, res) {
    try {
        requireNormalStudent(req);
        const student = await loadStudentForOwner(req.params.studentId, req.user._id);
        const term = await activeTerm();
        await expireOverdueSwaps(term);

        const mySchedule = await processedSchedule(student, term);
        if (!mySchedule || !mySchedule.standardGroup) {
            return res.status(200).json({
                message: "You need a processed standard schedule to view swap requests",
                swapRequests: []
            });
        }
        const myKey = courseSetKey(scheduleCodes(mySchedule));

        const candidates = await SwapRequest.find({
            term: term._id,
            status: "Open",
            desiredGroups: mySchedule.standardGroup,
            requester: { $ne: student._id }
        }).sort({ submittedAt: 1 });

        const requesterSchedules = await Schedule.find({
            student: { $in: candidates.map(request => request.requester) },
            term: term._id,
            scheduleType: "standard",
            status: "Processed"
        }).populate("courses.course", "code");
        const scheduleByStudent = new Map(requesterSchedules.map(schedule => [idOf(schedule.student), schedule]));

        const visible = candidates.filter(request => {
            const schedule = scheduleByStudent.get(idOf(request.requester));
            if (!schedule || idOf(schedule.standardGroup) !== idOf(request.currentGroup)) return false;
            try {
                return courseSetKey(scheduleCodes(schedule)) === myKey;
            } catch (error) {
                return false;
            }
        });

        const groupIds = [...new Set(visible.flatMap(r => [r.currentGroup, ...r.desiredGroups].map(idOf)))];
        const groups = await templatePopulation(ScheduleTemplate.find({ _id: { $in: groupIds } }));
        const groupById = new Map(groups.map(group => [idOf(group), group]));

        // The requester's identity is intentionally never included.
        const swapRequests = visible.map(request => ({
            id: request._id,
            submittedAt: request.submittedAt,
            currentGroup: groupDetails(groupById.get(idOf(request.currentGroup))),
            desiredGroups: request.desiredGroups.map(id => {
                const group = groupById.get(idOf(id));
                return { id, studyGroup: group?.studyGroup || null };
            })
        }));

        return res.status(200).json({
            message: "Open swap requests retrieved successfully",
            myGroup: groupById.get(idOf(mySchedule.standardGroup))?.studyGroup || null,
            swapDeadline: term.swapDeadline,
            swapRequests
        });
    } catch (error) {
        return sendError(res, error, "Failed to retrieve open swap requests");
    }
}

// Requirement 37
async function completeSwapRequest(req, res) {
    let session;
    try {
        requireNormalStudent(req);
        if (!mongoose.isValidObjectId(req.params.swapId)) fail(400, "Invalid swap request ID");
        {
            const term = await activeTerm();
            await expireOverdueSwaps(term);
        }

        session = await mongoose.startSession();
        let result;
        await session.withTransaction(async () => {
            const completer = await loadStudentForOwner(req.params.studentId, req.user._id, session);
            const term = await activeTerm(session);
            assertBeforeDeadline(term, "swap");

            const request = await SwapRequest.findById(req.params.swapId).session(session);
            if (!request || String(request.term) !== String(term._id)) fail(404, "Swap request not found");
            if (request.status !== "Open") fail(409, "This swap request is no longer open");
            if (String(request.requester) === String(completer._id)) fail(400, "You cannot complete your own swap request");

            const requester = await Student.findById(request.requester).session(session);
            if (!requester || requester.studentType !== "normal") fail(409, "The requesting student is no longer eligible for a swap");

            // Operations inside one transaction run one after another (a session is not parallel-safe).
            const requesterSchedule = await processedSchedule(requester, term, session);
            const completerSchedule = await processedSchedule(completer, term, session);
            if (!completerSchedule || !completerSchedule.standardGroup) fail(409, "You need a processed standard schedule to complete a swap");
            if (!requesterSchedule || idOf(requesterSchedule.standardGroup) !== idOf(request.currentGroup)) {
                fail(409, "The requester's schedule has changed, so this request can no longer be completed");
            }
            if (!request.desiredGroups.some(group => idOf(group) === idOf(completerSchedule.standardGroup))) {
                fail(409, "Your group is not one of the groups this student asked for");
            }
            if (courseSetKey(scheduleCodes(requesterSchedule)) !== courseSetKey(scheduleCodes(completerSchedule))) {
                fail(409, "Both students must be registered in exactly the same subjects");
            }

            const requesterGroup = await ScheduleTemplate.findById(requesterSchedule.standardGroup).session(session);
            const completerGroup = await ScheduleTemplate.findById(completerSchedule.standardGroup).session(session);
            if (!requesterGroup || !completerGroup) fail(409, "A schedule group no longer exists");
            for (const group of [requesterGroup, completerGroup]) {
                if (!group.isPublished || String(group.term) !== String(term._id)) fail(409, "Both schedule groups must be published for this term");
            }

            // Claim the request first: only the first valid completion can match "Open".
            const now = new Date();
            const claimed = await SwapRequest.findOneAndUpdate(
                { _id: request._id, status: "Open" },
                { $set: { status: "Completed", completedWith: completer._id, completedIntoGroup: completerGroup._id, completedAt: now } },
                { session, returnDocument: "after" }
            );
            if (!claimed) fail(409, "This swap request has already been completed or withdrawn");

            // Exchange both group assignments and every lecture, tutorial and lab slot.
            // The version and group guards make the swap fail if either schedule changed meanwhile.
            const plainCourses = schedule => schedule.courses.map(item => ({
                _id: item._id,
                course: idOf(item.course),
                offering: idOf(item.offering),
                selectedSlots: item.selectedSlots.map(idOf),
                mandatory: item.mandatory,
                extraHours: item.extraHours
            }));
            const requesterCourses = plainCourses(requesterSchedule);
            const completerCourses = plainCourses(completerSchedule);

            const updates = [
                await Schedule.updateOne(
                    { _id: requesterSchedule._id, version: requesterSchedule.version, status: "Processed", standardGroup: requesterGroup._id },
                    { $set: { standardGroup: completerGroup._id, courses: completerCourses }, $inc: { version: 1 } },
                    { session }
                ),
                await Schedule.updateOne(
                    { _id: completerSchedule._id, version: completerSchedule.version, status: "Processed", standardGroup: completerGroup._id },
                    { $set: { standardGroup: requesterGroup._id, courses: requesterCourses }, $inc: { version: 1 } },
                    { session }
                )
            ];
            if (updates.some(update => update.modifiedCount !== 1)) {
                fail(409, "One of the schedules changed while completing the swap. Please try again");
            }

            await Student.updateOne({ _id: requester._id }, { $set: { studyGroup: studyGroupNumber(completerGroup.studyGroup), workflowLastUpdated: now } }, { session });
            await Student.updateOne({ _id: completer._id }, { $set: { studyGroup: studyGroupNumber(requesterGroup.studyGroup), workflowLastUpdated: now } }, { session });

            // The completer's own open request was for their old group, so it no longer applies.
            const ownOpen = await SwapRequest.findOneAndUpdate(
                { requester: completer._id, term: term._id, status: "Open" },
                { $set: {
                    status: "Withdrawn",
                    withdrawnAt: now,
                    withdrawalReason: "Withdrawn automatically because your group changed after completing another swap"
                } },
                { session, returnDocument: "after" }
            );

            result = { claimed, requester, completer, requesterGroup, completerGroup, ownOpen };
        });

        const { claimed, requester, completer, requesterGroup, completerGroup, ownOpen } = result;
        await notifyStudents([requester], {
            type: TYPES.SWAP_COMPLETED,
            title: "Swap request completed",
            message: `Your swap request was completed. You are now in ${completerGroup.studyGroup} and your schedule has been updated.`,
            relatedEntityType: "SwapRequest",
            relatedEntityId: claimed._id,
            dedupeKey: `swap-completed:${claimed._id}`
        });
        await notifyStudents([completer], {
            type: TYPES.SWAP_COMPLETED,
            title: "Swap completed",
            message: `You moved from ${completerGroup.studyGroup} to ${requesterGroup.studyGroup}. Your schedule has been updated.`
                + (ownOpen ? " Your own open swap request was withdrawn because your group changed." : ""),
            relatedEntityType: "SwapRequest",
            relatedEntityId: claimed._id,
            dedupeKey: `swap-completed-by:${claimed._id}`
        });

        return res.status(200).json({
            message: `Swap completed. You are now in ${requesterGroup.studyGroup}`,
            swapRequest: {
                id: claimed._id,
                status: claimed.status,
                completedAt: claimed.completedAt,
                movedFrom: completerGroup.studyGroup,
                movedTo: requesterGroup.studyGroup
            },
            withdrawnOwnRequest: ownOpen ? ownOpen._id : null
        });
    } catch (error) {
        return sendError(res, error, "Failed to complete swap request");
    } finally {
        if (session) await session.endSession();
    }
}

// Requirement 38
async function listMySwapRequests(req, res) {
    try {
        requireNormalStudent(req);
        const student = await loadStudentForOwner(req.params.studentId, req.user._id);
        const term = await activeTerm();
        await expireOverdueSwaps(term);

        const requests = await SwapRequest.find({
            term: term._id,
            $or: [{ requester: student._id }, { completedWith: student._id }]
        }).sort({ submittedAt: -1 });

        // The student's current group number, shown read-only on the request form (Requirement 35).
        const mySchedule = await processedSchedule(student, term);
        const myGroup = mySchedule?.standardGroup
            ? (await ScheduleTemplate.findById(mySchedule.standardGroup).select("studyGroup").lean())?.studyGroup || null
            : null;

        const groupIds = [...new Set(requests.flatMap(r =>
            [r.currentGroup, r.completedIntoGroup, ...r.desiredGroups].filter(Boolean).map(idOf)))];
        const groups = await templatePopulation(ScheduleTemplate.find({ _id: { $in: groupIds } }));
        const groupById = new Map(groups.map(group => [idOf(group), group]));
        const group = id => groupDetails(groupById.get(idOf(id)));

        const swapRequests = requests.map(request => {
            const submittedByMe = idOf(request.requester) === idOf(student);
            const item = {
                id: request._id,
                myRole: submittedByMe ? "requester" : "completer",
                status: request.status,
                submittedAt: request.submittedAt,
                completedAt: request.completedAt,
                withdrawnAt: request.withdrawnAt,
                expiredAt: request.expiredAt,
                withdrawalReason: request.withdrawalReason,
                currentGroup: group(request.currentGroup),
                desiredGroups: request.desiredGroups.map(group),
                canWithdraw: submittedByMe && request.status === "Open"
            };
            if (request.status === "Completed") {
                const requesterGroup = groupById.get(idOf(request.currentGroup))?.studyGroup || null;
                const completerGroup = groupById.get(idOf(request.completedIntoGroup))?.studyGroup || null;
                item.movedFrom = submittedByMe ? requesterGroup : completerGroup;
                item.movedTo = submittedByMe ? completerGroup : requesterGroup;
            }
            return item;
        });

        return res.status(200).json({
            message: "Swap requests retrieved successfully",
            myGroup,
            swapDeadline: term.swapDeadline,
            swapRequests
        });
    } catch (error) {
        return sendError(res, error, "Failed to retrieve swap requests");
    }
}

// Requirement 39
async function withdrawSwapRequest(req, res) {
    try {
        requireNormalStudent(req);
        const student = await loadStudentForOwner(req.params.studentId, req.user._id);
        const term = await activeTerm();
        await expireOverdueSwaps(term);
        if (!mongoose.isValidObjectId(req.params.swapId)) fail(400, "Invalid swap request ID");

        const existing = await SwapRequest.findOne({ _id: req.params.swapId, requester: student._id, term: term._id });
        if (!existing) fail(404, "Swap request not found");
        if (existing.status !== "Open") {
            fail(409, `A ${existing.status.toLowerCase()} swap request cannot be withdrawn`);
        }
        assertBeforeDeadline(term, "swap");

        const request = await SwapRequest.findOneAndUpdate(
            { _id: existing._id, status: "Open" },
            { $set: { status: "Withdrawn", withdrawnAt: new Date() } },
            { returnDocument: "after" }
        );
        if (!request) fail(409, "This swap request was completed or changed and can no longer be withdrawn");

        return res.status(200).json({
            message: "Schedule swap request withdrawn successfully",
            swapRequest: { id: request._id, status: request.status, withdrawnAt: request.withdrawnAt }
        });
    } catch (error) {
        return sendError(res, error, "Failed to withdraw schedule swap request");
    }
}

// Staff tool: mark an open request as Expired. Completing a swap is only
// possible through Requirement 37, which actually moves both students.
async function updateSwapStatus(req, res) {
    try {
        if (!["coordinator", "administrator"].includes(req.user?.role)) {
            fail(403, "Coordinator or administrator access is required");
        }
        if (req.body?.status !== "Expired") {
            fail(400, "Staff can only mark a swap request as Expired. Swaps are completed by students");
        }
        if (!mongoose.isValidObjectId(req.params.swapId)) fail(400, "Invalid swap request ID");

        const request = await SwapRequest.findOneAndUpdate(
            { _id: req.params.swapId, status: "Open" },
            { $set: { status: "Expired", expiredAt: new Date() } },
            { returnDocument: "after" }
        );
        if (!request) fail(409, "Only an open swap request can be expired");

        await notifyStudents([request.requester], {
            type: TYPES.SWAP_EXPIRED,
            title: "Swap request expired",
            message: "Your open whole-schedule swap request has been marked as expired.",
            relatedEntityType: "SwapRequest",
            relatedEntityId: request._id,
            dedupeKey: `swap-expired:${request._id}`
        });

        return res.status(200).json({ message: "Swap request expired successfully", swapRequest: request });
    } catch (error) {
        return sendError(res, error, "Failed to update swap request");
    }
}

module.exports = {
    createSwapRequest,
    listOpenSwapRequests,
    completeSwapRequest,
    listMySwapRequests,
    withdrawSwapRequest,
    updateSwapStatus,
    expireOverdueSwaps
};
