const mongoose = require("mongoose");
const Student = require("../models/Student");
const User = require("../models/User");
const Course = require("../models/Course");
const Schedule = require("../models/Schedule");
const AcademicTerm = require("../models/AcademicTerm");
const CourseOffering = require("../models/CourseOffering");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const { assertBeforeDeadline } = require("../services/termDeadlines");
const { validateScheduleItems, timeToMinutes } = require("../services/scheduleValidation");
const { TYPES, notifyStudents, notifyAssignedAdvisor } = require("../services/notify");

const DECISION_ROLES = ["advisor", "coordinator"];
const VIEW_ROLES = ["advising_student", "advisor", "coordinator"];

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

function validId(value) {
    return typeof value === "string" && mongoose.isValidObjectId(value);
}

function idOf(value) {
    return value == null ? "" : String(value._id || value);
}

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findSlot(offering, slotId) {
    const slots = offering?.slots || [];
    if (typeof slots.id === "function") {
        const found = slots.id(slotId);
        if (found) return found;
    }
    return slots.find(s => idOf(s) === idOf(slotId)) || null;
}

function formatSlot(slot) {
    if (!slot) return null;
    const maximumCapacity = Number(slot.maximumCapacity || 0);
    const assignedStudentCount = Number(slot.assignedStudentCount || 0);
    const remainingCapacity = Math.max(0, maximumCapacity - assignedStudentCount);
    return {
        _id: slot._id,
        type: slot.type,
        groupNumber: slot.groupNumber,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room,
        maximumCapacity,
        assignedStudentCount,
        remainingCapacity,
        remainingSeats: remainingCapacity,
        available: remainingCapacity > 0
    };
}

function compareSlotAlternatives({ request, schedule, offering }) {
    const slots = offering?.slots || [];
    const currentRaw = findSlot(offering, request.currentSlot);
    const currentSlot = formatSlot(currentRaw);
    const targetCourseId = idOf(request.course);
    const targetOfferingId = idOf(offering || request.courseOffering);

    const alternatives = slots
        .filter(s => s.type === request.componentType && idOf(s) !== idOf(request.currentSlot))
        .map(candidate => {
            const sameGroupAsCurrent = currentRaw && String(candidate.groupNumber) === String(currentRaw.groupNumber);
            const candidateGroupSlots = sameGroupAsCurrent
                ? [candidate]
                : slots.filter(s => s.type === request.componentType && String(s.groupNumber) === String(candidate.groupNumber));

            const replacedIds = new Set(
                sameGroupAsCurrent
                    ? [idOf(request.currentSlot)]
                    : slots
                        .filter(s => s.type === request.componentType && String(s.groupNumber) === String(currentRaw?.groupNumber))
                        .map(idOf)
            );
            replacedIds.add(idOf(request.currentSlot));

            const clashes = [];
            for (const item of schedule?.courses || []) {
                const itemCourseId = idOf(item.course);
                const itemOffering = item.offering?.slots
                    ? item.offering
                    : (idOf(item.offering) === targetOfferingId ? offering : null);
                const courseCode = item.course?.code || (itemCourseId === targetCourseId ? request.course?.code : "") || "Course";
                const courseName = item.course?.name || (itemCourseId === targetCourseId ? request.course?.name : "") || "";

                for (const selectedId of item.selectedSlots || []) {
                    if (itemCourseId === targetCourseId && replacedIds.has(idOf(selectedId))) continue;
                    const otherSlot = findSlot(itemOffering, selectedId);
                    if (!otherSlot) continue;
                    const otherStart = timeToMinutes(otherSlot.startTime);
                    const otherEnd = timeToMinutes(otherSlot.endTime);
                    if (otherStart == null || otherEnd == null) continue;

                    for (const candSlot of candidateGroupSlots) {
                        if (candSlot.day !== otherSlot.day) continue;
                        const candStart = timeToMinutes(candSlot.startTime);
                        const candEnd = timeToMinutes(candSlot.endTime);
                        if (candStart != null && candEnd != null && candStart < otherEnd && otherStart < candEnd) {
                            const message = `${courseCode} ${otherSlot.type} (G${otherSlot.groupNumber}) on ${otherSlot.day} ${otherSlot.startTime}–${otherSlot.endTime}`;
                            if (!clashes.some(c => c.message === message)) {
                                clashes.push({
                                    courseCode,
                                    courseName,
                                    type: otherSlot.type,
                                    groupNumber: otherSlot.groupNumber,
                                    day: otherSlot.day,
                                    startTime: otherSlot.startTime,
                                    endTime: otherSlot.endTime,
                                    room: otherSlot.room,
                                    message
                                });
                            }
                        }
                    }
                }
            }

            const formatted = formatSlot(candidate);
            const groupHasSeats = candidateGroupSlots.every(
                s => Math.max(0, Number(s.maximumCapacity || 0) - Number(s.assignedStudentCount || 0)) > 0
            );
            const hasClash = clashes.length > 0;
            const eligible =
                formatted.remainingCapacity > 0 &&
                groupHasSeats &&
                !hasClash &&
                Boolean(offering?.isPublished) &&
                (!schedule || schedule.status === "Ready for Student Review");

            return {
                ...formatted,
                available: formatted.remainingCapacity > 0 && groupHasSeats,
                clashes,
                hasClash,
                eligible
            };
        });

    return {
        currentSlot,
        alternatives
    };
}

function serializeRequest(doc) {
    const raw = doc?.toObject ? doc.toObject() : { ...doc };
    const offeringSlots = raw.courseOffering?.slots || [];
    const currentSlotDetails = formatSlot(offeringSlots.find(s => idOf(s) === idOf(raw.currentSlot)));
    const replacementSlotDetails = raw.replacementSlot
        ? formatSlot(offeringSlots.find(s => idOf(s) === idOf(raw.replacementSlot)))
        : null;

    return {
        ...raw,
        currentSlotDetails,
        replacementSlotDetails
    };
}

function populateRequest(query) {
    return query
        .populate({
            path: "student",
            select: "studentId user major currentSemester assignedAdvisor studentType",
            populate: [
                { path: "user", select: "fullName email" },
                { path: "assignedAdvisor", select: "fullName email" }
            ]
        })
        .populate("advisor", "fullName email")
        .populate("term", "season academicYear advisingDeadline")
        .populate("schedule", "status version term")
        .populate("course", "code name creditHours")
        .populate({
            path: "courseOffering",
            select: "course term sectionNumber isPublished slots",
            populate: { path: "term", select: "season academicYear advisingDeadline" }
        })
        .populate("decidedBy", "fullName email role");
}

function parseUtcDate(value, label = "date") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        fail(400, `Invalid ${label}. Use YYYY-MM-DD format`);
    }
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
        fail(400, `Invalid ${label}. Use a valid calendar date in YYYY-MM-DD format`);
    }
    return date;
}

async function resolveStudentParam(studentParam, user, session = null) {
    if (studentParam === "me" || !studentParam) {
        return Student.findOne({ user: user._id }).session(session);
    }
    if (/^\d{2}-\d{4,5}$/.test(studentParam)) {
        return Student.findOne({ studentId: studentParam }).session(session);
    }
    if (validId(studentParam)) {
        const byId = await Student.findById(studentParam).session(session);
        if (byId) return byId;
    }
    return Student.findOne({ studentId: studentParam }).session(session);
}

// Requirement 40: Advising student requests a slot change before processing.
async function createSlotChangeRequest(req, res) {
    let session;
    try {
        if (req.user?.role !== "advising_student") {
            fail(403, "Only advising students can request slot changes");
        }
        const {
            schedule,
            course,
            courseOffering,
            componentType,
            currentSlot,
            preferenceNote = ""
        } = req.body || {};

        if (
            ![courseOffering, currentSlot].every(validId) ||
            (schedule !== undefined && schedule !== null && schedule !== "" && !validId(schedule)) ||
            (course !== undefined && course !== null && course !== "" && !validId(course)) ||
            !["lecture", "tutorial", "lab"].includes(componentType)
        ) {
            fail(400, "Invalid schedule, course, offering, slot, or component type");
        }
        if (preferenceNote !== undefined && preferenceNote !== null && typeof preferenceNote !== "string") {
            fail(400, "preferenceNote must be text");
        }
        const trimmedPreference = typeof preferenceNote === "string" ? preferenceNote.trim() : "";
        if (trimmedPreference.length > 2000) {
            fail(400, "preferenceNote must be at most 2000 characters");
        }

        session = await mongoose.startSession();
        let request;
        await session.withTransaction(async () => {
            const student = await resolveStudentParam(req.params.studentId, req.user, session);
            if (!student) fail(404, "Student not found");
            if (student.studentType !== "advising") {
                fail(403, "Only advising students can request slot changes");
            }
            if (idOf(student.user) !== idOf(req.user)) {
                fail(403, "You can only request changes to your own schedule");
            }

            const term = await AcademicTerm.findOne({ isActive: true }).session(session);
            if (!term) fail(404, "No active academic term found");
            assertBeforeDeadline(term, "advising");

            const scheduleFilter = {
                student: student._id,
                term: term._id,
                status: "Ready for Student Review"
            };
            if (schedule) scheduleFilter._id = schedule;

            const currentSchedule = await Schedule.findOne(scheduleFilter).session(session);
            if (!currentSchedule) {
                fail(409, "Slot-change requests are only allowed while the schedule is Ready for Student Review");
            }

            const offering = await CourseOffering.findById(courseOffering).session(session);
            if (!offering || !offering.isPublished) {
                fail(409, "Slot changes require a published course offering");
            }
            const resolvedCourseId = course || idOf(offering.course);
            if (idOf(offering.term) !== idOf(term) || idOf(offering.course) !== String(resolvedCourseId)) {
                fail(400, "Course offering does not match the course and active term");
            }

            const item = (currentSchedule.courses || []).find(
                entry => idOf(entry.course) === String(resolvedCourseId) && idOf(entry.offering) === String(courseOffering)
            );
            if (!item || !(item.selectedSlots || []).some(slotId => idOf(slotId) === String(currentSlot))) {
                fail(409, "The selected slot is not part of the student's schedule");
            }

            const slot = findSlot(offering, currentSlot);
            if (!slot || slot.type !== componentType) {
                fail(400, "The selected slot does not match the component");
            }

            const duplicateQuery = {
                student: student._id,
                schedule: currentSchedule._id,
                currentSlot,
                status: "Pending"
            };
            const existingDuplicate = typeof SlotChangeRequest.exists === "function"
                ? await SlotChangeRequest.exists(duplicateQuery).session(session)
                : await SlotChangeRequest.findOne(duplicateQuery).session(session);

            if (existingDuplicate) {
                fail(409, "A pending slot-change request already exists for this slot");
            }

            // Share a schedule write with processing so a request cannot sneak in
            // between the pending-request check and finalization.
            currentSchedule.version = Number(currentSchedule.version || 1) + 1;
            if (typeof currentSchedule.save === "function") {
                await currentSchedule.save({ session });
            }

            [request] = await SlotChangeRequest.create(
                [
                    {
                        student: student._id,
                        advisor: student.assignedAdvisor ? idOf(student.assignedAdvisor) : null,
                        term: term._id,
                        schedule: currentSchedule._id,
                        course: resolvedCourseId,
                        courseOffering,
                        componentType,
                        currentSlot,
                        preferenceNote: trimmedPreference
                    }
                ],
                { session }
            );
        });

        // Requirement 119: tell the assigned Advisor (after the request is saved).
        await notifyAssignedAdvisor(request.student, {
            type: TYPES.SLOT_CHANGE_SUBMITTED,
            title: "New slot-change request",
            message: `Student ${req.params.studentId} requested a change to one ${componentType} slot.`,
            relatedEntityType: "SlotChangeRequest",
            relatedEntityId: request._id,
            dedupeKey: `slot-change-submitted:${request._id}`
        });

        return res.status(201).json({
            message: "Slot-change request created successfully",
            request
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to create slot-change request"
        });
    } finally {
        if (session) await session.endSession();
    }
}

// Helper for building the search and filter query (Requirements 43, 44, 45).
async function buildRequestFilter(query = {}, user, params = {}) {
    const textKeys = ["search", "q", "studentId", "status", "advisor", "course", "date", "submittedDate", "from", "to", "page"];
    for (const key of textKeys) {
        if (query[key] !== undefined && typeof query[key] !== "string") {
            fail(400, `${key} must be text`);
        }
    }

    const clauses = [];

    if (query.status) {
        if (!["Pending", "Approved", "Rejected", "Withdrawn"].includes(query.status)) {
            fail(400, "Invalid request status");
        }
        clauses.push({ status: query.status });
    }

    if (query.advisor) {
        if (!validId(query.advisor)) fail(400, "Invalid advisor ID");
    }

    if (query.course) {
        const trimmedCourse = query.course.trim();
        if (validId(trimmedCourse)) {
            clauses.push({ course: trimmedCourse });
        } else if (trimmedCourse.length > 0 && trimmedCourse.length <= 50) {
            const matchedCourses = await Course.find({
                code: new RegExp(`^${escapeRegex(trimmedCourse)}$`, "i")
            }).select("_id");
            clauses.push({ course: { $in: matchedCourses.map(c => c._id) } });
        } else {
            fail(400, "Invalid course filter");
        }
    }

    const singleDateStr = query.date || query.submittedDate;
    const fromDate = query.from ? parseUtcDate(query.from, "from date") : null;
    const toDate = query.to ? parseUtcDate(query.to, "to date") : null;
    if (fromDate && toDate && fromDate > toDate) {
        fail(400, "Submission start date must precede end date");
    }
    if (singleDateStr) {
        const day = parseUtcDate(singleDateStr, "submission date");
        clauses.push({
            submittedAt: {
                $gte: day,
                $lt: new Date(day.getTime() + 86400000)
            }
        });
    } else if (fromDate || toDate) {
        const submittedAt = {};
        if (fromDate) submittedAt.$gte = fromDate;
        if (toDate) submittedAt.$lt = new Date(toDate.getTime() + 86400000);
        clauses.push({ submittedAt });
    }

    let allowedStudents = [];
    let ownStudent = null;

    if (user.role === "advising_student") {
        ownStudent = await Student.findOne({ user: user._id });
        if (!ownStudent) fail(404, "Student not found");
        if (ownStudent.studentType !== "advising") {
            fail(403, "Slot-change requests are only available for advising students");
        }
        const targetParam = params.studentId || query.studentId;
        if (
            targetParam &&
            targetParam !== "me" &&
            targetParam !== ownStudent.studentId &&
            String(targetParam) !== String(ownStudent._id)
        ) {
            fail(403, "You can only view your own slot-change requests");
        }
        allowedStudents = [ownStudent];
        clauses.push({ student: ownStudent._id });
    } else {
        const studentQuery = { studentType: "advising" };
        if (user.role === "advisor") {
            if (query.advisor && String(query.advisor) !== String(user._id)) {
                studentQuery._id = { $in: [] };
            } else {
                studentQuery.assignedAdvisor = user._id;
            }
        } else if (query.advisor) {
            studentQuery.assignedAdvisor = query.advisor;
        }

        const studentSelector = params.studentId || query.studentId;
        if (studentSelector) {
            if (studentSelector.length > 100) fail(400, "Student ID filter is too long");
            if (validId(studentSelector)) {
                studentQuery._id = studentSelector;
            } else {
                studentQuery.studentId = new RegExp(escapeRegex(studentSelector.trim()), "i");
            }
        }
        allowedStudents = await Student.find(studentQuery).select("_id studentId user assignedAdvisor");
        const allowedIds = allowedStudents.map(s => s._id);
        if (user.role === "coordinator" && query.advisor) {
            clauses.push({
                $or: [
                    { advisor: query.advisor },
                    { student: { $in: allowedIds } }
                ]
            });
        } else if (user.role === "advisor" || studentSelector) {
            clauses.push({ student: { $in: allowedIds } });
        }
    }

    const searchRaw = (query.search ?? query.q ?? "").trim();
    if (searchRaw) {
        if (searchRaw.length > 200) fail(400, "Search must be at most 200 characters");
        const pattern = new RegExp(escapeRegex(searchRaw), "i");
        const [matchingUsers, matchingCourses] = await Promise.all([
            User.find({ $or: [{ fullName: pattern }, { email: pattern }] }).select("_id"),
            Course.find({ $or: [{ code: pattern }, { name: pattern }] }).select("_id")
        ]);
        const userIds = new Set(matchingUsers.map(u => idOf(u)));
        const matchedStudentIds = allowedStudents
            .filter(s => pattern.test(s.studentId || "") || userIds.has(idOf(s.user)))
            .map(s => s._id);

        clauses.push({
            $or: [
                { student: { $in: matchedStudentIds } },
                { course: { $in: matchingCourses.map(c => c._id) } }
            ]
        });
    }

    const filter = clauses.length ? { $and: clauses } : {};
    return { filter, ownStudent, allowedStudents };
}

// Requirements 41, 43, 44, 45: View, search, and filter slot-change requests.
async function listSlotChangeRequests(req, res) {
    try {
        if (!VIEW_ROLES.includes(req.user?.role)) {
            return res.status(403).json({ message: "Access to slot-change requests is restricted" });
        }

        const query = req.query || {};
        const page = Number(query.page || 1);
        if (!Number.isSafeInteger(page) || page < 1 || page > 100000) {
            fail(400, "Invalid page");
        }

        const { filter, ownStudent } = await buildRequestFilter(query, req.user, req.params);

        let activeSchedule = null;
        if (req.user.role === "advising_student" && ownStudent) {
            const activeTerm = await AcademicTerm.findOne({ isActive: true });
            if (activeTerm) {
                const sched = await Schedule.findOne({
                    student: ownStudent._id,
                    term: activeTerm._id
                })
                    .populate("courses.course", "code name creditHours")
                    .populate("courses.offering");

                if (sched && ["Ready for Student Review", "Ready to Process", "Processed"].includes(sched.status)) {
                    activeSchedule = {
                        _id: sched._id,
                        status: sched.status,
                        term: {
                            _id: activeTerm._id,
                            season: activeTerm.season,
                            academicYear: activeTerm.academicYear,
                            advisingDeadline: activeTerm.advisingDeadline
                        },
                        courses: (sched.courses || [])
                            .filter(item => item.course && item.offering)
                            .map(item => {
                                const assignedSlots = (item.offering.slots || [])
                                    .filter(s => (item.selectedSlots || []).some(id => idOf(id) === idOf(s)))
                                    .map(formatSlot);
                                return {
                                    courseId: item.course._id,
                                    courseCode: item.course.code,
                                    courseName: item.course.name,
                                    offeringId: item.offering._id,
                                    sectionNumber: item.offering.sectionNumber || 1,
                                    slots: assignedSlots,
                                    course: {
                                        _id: item.course._id,
                                        code: item.course.code,
                                        name: item.course.name,
                                        creditHours: item.course.creditHours
                                    },
                                    courseOffering: item.offering._id,
                                    assignedSlots
                                };
                            })
                    };
                }
            }
        }

        const [rawRequests, total, advisors, courses] = await Promise.all([
            populateRequest(
                SlotChangeRequest.find(filter)
                    .sort({ submittedAt: -1, _id: -1 })
                    .skip((page - 1) * 10)
                    .limit(10)
            ).lean(),
            SlotChangeRequest.countDocuments(filter),
            DECISION_ROLES.includes(req.user.role)
                ? User.find(req.user.role === "advisor" ? { _id: req.user._id } : { role: "advisor" })
                    .select("fullName email")
                    .sort({ fullName: 1 })
                    .lean()
                : [],
            DECISION_ROLES.includes(req.user.role)
                ? Course.find({}).select("code name").sort({ code: 1 }).lean()
                : []
        ]);

        const requests = rawRequests.map(serializeRequest);

        return res.status(200).json({
            requests,
            total,
            page,
            pageSize: 10,
            advisors,
            courses,
            ...(req.user.role === "advising_student" ? { activeSchedule } : {})
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to retrieve slot-change requests"
        });
    }
}

// Requirements 41, 46, 47: View slot-change request details and compare alternatives, seats, and clashes.
async function getSlotChangeRequest(req, res) {
    try {
        if (!VIEW_ROLES.includes(req.user?.role)) {
            return res.status(403).json({ message: "Access to slot-change requests is restricted" });
        }

        const param = req.params.requestId;
        if (param === "me" || /^\d{2}-\d{4,5}$/.test(param || "")) {
            req.params.studentId = param;
            return listSlotChangeRequests(req, res);
        }
        if (!validId(param)) {
            fail(400, "Invalid slot-change request ID");
        }

        const rawRequest = await populateRequest(SlotChangeRequest.findById(param)).lean();
        if (!rawRequest) {
            fail(404, "Slot-change request not found");
        }

        if (req.user.role === "advising_student") {
            if (idOf(rawRequest.student?.user) !== idOf(req.user)) {
                fail(403, "You can only view your own slot-change requests");
            }
        } else if (req.user.role === "advisor") {
            if (idOf(rawRequest.student?.assignedAdvisor) !== idOf(req.user)) {
                fail(403, "You can only view slot-change requests from your assigned advising students");
            }
        }

        const scheduleDoc = rawRequest.schedule?._id || rawRequest.schedule
            ? await Schedule.findById(idOf(rawRequest.schedule))
                .populate("courses.course", "code name creditHours")
                .populate("courses.offering")
                .lean()
            : null;

        const offeringDoc = rawRequest.courseOffering?.slots
            ? rawRequest.courseOffering
            : await CourseOffering.findById(idOf(rawRequest.courseOffering)).lean();

        const comparison = compareSlotAlternatives({
            request: rawRequest,
            schedule: scheduleDoc,
            offering: offeringDoc
        });

        const request = {
            ...serializeRequest(rawRequest),
            comparison
        };

        return res.status(200).json({
            request,
            comparison,
            currentSlot: comparison.currentSlot,
            alternatives: comparison.alternatives
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to retrieve slot-change request details"
        });
    }
}

// Requirement 42: Advising student withdraws their own pending slot-change request.
async function withdrawSlotChangeRequest(req, res) {
    let session;
    let studentLabel;
    try {
        if (req.user?.role !== "advising_student") {
            return res.status(403).json({ message: "Only advising students can withdraw slot-change requests" });
        }
        if (!validId(req.params.requestId)) {
            fail(400, "Invalid slot-change request ID");
        }

        session = await mongoose.startSession();
        let updated;
        await session.withTransaction(async () => {
            const existing = await SlotChangeRequest.findById(req.params.requestId).session(session);
            if (!existing) fail(404, "Slot-change request not found");

            const student = await Student.findById(idOf(existing.student)).session(session);
            if (!student) fail(404, "Student not found");
            if (idOf(student.user) !== idOf(req.user)) {
                fail(403, "You can only withdraw your own slot-change requests");
            }
            studentLabel = `${req.user.fullName || "Student"} (${student.studentId})`;
            if (existing.status !== "Pending") {
                fail(409, "Only a Pending slot-change request may be withdrawn");
            }

            if (typeof SlotChangeRequest.findOneAndUpdate === "function") {
                updated = await SlotChangeRequest.findOneAndUpdate(
                    { _id: existing._id, status: "Pending" },
                    { $set: { status: "Withdrawn", withdrawnAt: new Date() } },
                    { returnDocument: "after", runValidators: true, session }
                );
                if (!updated) fail(409, "Only a Pending slot-change request may be withdrawn");
            } else {
                existing.status = "Withdrawn";
                existing.withdrawnAt = new Date();
                await existing.save({ session });
                updated = existing;
            }
        });

        // Requirement 119: tell the assigned Advisor (after the withdrawal is saved).
        await notifyAssignedAdvisor(updated.student, {
            type: TYPES.SLOT_CHANGE_WITHDRAWN,
            title: "Slot-change request withdrawn",
            message: `${studentLabel} withdrew their ${updated.componentType} slot-change request.`,
            relatedEntityType: "SlotChangeRequest",
            relatedEntityId: updated._id,
            dedupeKey: `slot-change-withdrawn:${updated._id}`
        });

        return res.status(200).json({
            message: "Slot-change request withdrawn successfully",
            request: updated
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to withdraw slot-change request"
        });
    } finally {
        if (session) await session.endSession();
    }
}

// Requirement 48: Advisor or Coordinator approves or rejects a slot-change request atomically.
async function updateSlotChangeRequest(req, res) {
    if (!DECISION_ROLES.includes(req.user?.role)) {
        return res.status(403).json({ message: "Only an Advisor or Coordinator can decide slot-change requests" });
    }
    if (req.user.role === "advisor" && req.user.isInAdvisingSystem === false) {
        return res.status(403).json({ message: "Only an active Advisor in the advising system can decide slot-change requests" });
    }

    const { status, responseNote = "", replacementSlot } = req.body || {};
    if (!["Approved", "Rejected"].includes(status)) {
        return res.status(400).json({ message: "status must be Approved or Rejected" });
    }
    if (responseNote !== undefined && responseNote !== null && typeof responseNote !== "string") {
        return res.status(400).json({ message: "responseNote must be text" });
    }
    const trimmedNote = typeof responseNote === "string" ? responseNote.trim() : "";
    if (trimmedNote.length > 5000) {
        return res.status(400).json({ message: "responseNote must be at most 5000 characters" });
    }

    let session;
    try {
        if (!validId(req.params.requestId)) fail(400, "Invalid slot-change request ID");
        if (status === "Approved" && !validId(replacementSlot)) {
            return res.status(400).json({ message: "replacementSlot is required when approving a request" });
        }

        session = await mongoose.startSession();
        let decidedRequest;

        await session.withTransaction(async () => {
            const request = await SlotChangeRequest.findById(req.params.requestId).session(session);
            if (!request) fail(404, "Slot-change request not found");
            if (request.status !== "Pending") fail(409, "Only a pending request can be resolved");

            const student = await Student.findById(idOf(request.student)).session(session);
            if (student) {
                if (
                    req.user.role === "advisor" &&
                    idOf(student.assignedAdvisor) !== idOf(req.user)
                ) {
                    fail(403, "You can only decide slot-change requests from your assigned advising students");
                }
                if (typeof Student.updateOne === "function") {
                    await Student.updateOne({ _id: student._id }, { $inc: { advisingRevision: 1 } }, { session });
                } else if (typeof Student.findOneAndUpdate === "function") {
                    await Student.findOneAndUpdate(
                        { _id: student._id },
                        { $inc: { advisingRevision: 1 } },
                        { session }
                    );
                }
            }

            if (status === "Approved") {
                if (String(replacementSlot) === idOf(request.currentSlot)) {
                    fail(400, "replacementSlot must be different from the current slot");
                }

                const offering = await CourseOffering.findById(idOf(request.courseOffering)).session(session);
                if (!offering || !offering.isPublished) {
                    fail(409, "Approved slot changes require a published course offering");
                }
                const newSlot = findSlot(offering, replacementSlot);
                if (!newSlot || newSlot.type !== request.componentType) {
                    fail(400, "replacementSlot must be a slot for the requested component");
                }
                const oldSlot = findSlot(offering, request.currentSlot);
                if (!oldSlot) {
                    fail(409, "The current slot no longer exists in the course offering");
                }

                const schedule = request.schedule
                    ? await Schedule.findById(idOf(request.schedule))
                        .populate("courses.course")
                        .populate("courses.offering")
                        .session(session)
                    : null;

                if (
                    !schedule ||
                    (schedule.scheduleType && schedule.scheduleType !== "advising") ||
                    schedule.status !== "Ready for Student Review"
                ) {
                    fail(409, "The student's schedule must remain Ready for Student Review to approve a slot change");
                }

                const term = schedule.term
                    ? await AcademicTerm.findById(idOf(schedule.term)).session(session)
                    : await AcademicTerm.findOne({ isActive: true }).session(session);
                if (term) {
                    assertBeforeDeadline(term, "advising");
                }

                const courseItem = (schedule.courses || []).find(
                    c => idOf(c.course) === idOf(request.course) && idOf(c.offering) === idOf(request.courseOffering)
                );
                if (!courseItem || !(courseItem.selectedSlots || []).some(s => idOf(s) === idOf(request.currentSlot))) {
                    fail(409, "The requested current slot is no longer part of the student's schedule");
                }

                const sameGroup = String(newSlot.groupNumber) === String(oldSlot.groupNumber);
                const slotsToRemove = sameGroup
                    ? [idOf(request.currentSlot)]
                    : courseItem.selectedSlots
                        .map(idOf)
                        .filter(id => findSlot(offering, id)?.type === request.componentType);
                const slotsToAdd = sameGroup
                    ? [idOf(newSlot._id)]
                    : (offering.slots || [])
                        .filter(s => s.type === request.componentType && String(s.groupNumber) === String(newSlot.groupNumber))
                        .map(s => idOf(s._id));

                for (const remId of slotsToRemove) {
                    const sourceSlot = findSlot(offering, remId);
                    if (!sourceSlot || Number(sourceSlot.assignedStudentCount || 0) < 1) {
                        fail(409, "Current slot seat count cannot be decremented");
                    }
                }
                for (const addId of slotsToAdd) {
                    if (!slotsToRemove.includes(addId)) {
                        const targetSlot = findSlot(offering, addId);
                        if (!targetSlot || Number(targetSlot.assignedStudentCount || 0) >= Number(targetSlot.maximumCapacity)) {
                            fail(409, "The selected replacement slot has no remaining capacity");
                        }
                    }
                }

                courseItem.selectedSlots = [
                    ...courseItem.selectedSlots.map(idOf).filter(id => !slotsToRemove.includes(id)),
                    ...slotsToAdd
                ];

                validateScheduleItems(
                    schedule.courses.map(c => ({
                        course: c.course,
                        offering: idOf(c.offering) === idOf(offering) ? offering : c.offering,
                        selectedSlots: c.selectedSlots
                    })),
                    {
                        term: schedule.term,
                        major: student?.major,
                        semester: student?.currentSemester,
                        requireComplete: true,
                        requirePublished: true,
                        errorStatus: 409
                    }
                );

                if (typeof CourseOffering.updateOne === "function") {
                    for (const remId of slotsToRemove) {
                        const decResult = await CourseOffering.updateOne(
                            {
                                _id: offering._id,
                                slots: { $elemMatch: { _id: remId, assignedStudentCount: { $gte: 1 } } }
                            },
                            { $inc: { "slots.$.assignedStudentCount": -1 } },
                            { session }
                        );
                        if (!decResult || decResult.modifiedCount !== 1) {
                            fail(409, "Failed to release seat on the current slot");
                        }
                    }
                    for (const addId of slotsToAdd) {
                        const targetSlot = findSlot(offering, addId);
                        const incResult = await CourseOffering.updateOne(
                            {
                                _id: offering._id,
                                slots: {
                                    $elemMatch: {
                                        _id: addId,
                                        assignedStudentCount: { $lt: Number(targetSlot.maximumCapacity) }
                                    }
                                }
                            },
                            { $inc: { "slots.$.assignedStudentCount": 1 } },
                            { session }
                        );
                        if (!incResult || incResult.modifiedCount !== 1) {
                            fail(409, "The selected replacement slot no longer has remaining capacity");
                        }
                    }
                } else {
                    for (const remId of slotsToRemove) {
                        findSlot(offering, remId).assignedStudentCount -= 1;
                    }
                    for (const addId of slotsToAdd) {
                        findSlot(offering, addId).assignedStudentCount += 1;
                    }
                    if (typeof offering.save === "function") {
                        await offering.save({ session });
                    }
                }

                // Requirement 48: The schedule remains Ready for Student Review until all pending requests are resolved and it is processed.
                schedule.status = "Ready for Student Review";
                schedule.version = Number(schedule.version || 1) + 1;
                if (typeof schedule.save === "function") {
                    await schedule.save({ session });
                }

                request.replacementSlot = newSlot._id;
            }

            const decidedAt = new Date();
            if (typeof SlotChangeRequest.findOneAndUpdate === "function") {
                decidedRequest = await SlotChangeRequest.findOneAndUpdate(
                    { _id: request._id, status: "Pending" },
                    {
                        $set: {
                            status,
                            responseNote: trimmedNote,
                            replacementSlot: status === "Approved" ? request.replacementSlot : null,
                            decidedBy: req.user._id,
                            decidedAt
                        }
                    },
                    { returnDocument: "after", runValidators: true, session }
                );
                if (!decidedRequest) fail(409, "Only a pending request can be resolved");
            } else {
                request.status = status;
                request.responseNote = trimmedNote;
                request.decidedBy = req.user._id;
                request.decidedAt = decidedAt;
                await request.save({ session });
                decidedRequest = request;
            }
        });

        // Requirement 117: tell the student about the decision (after it is saved).
        await notifyStudents([decidedRequest.student], {
            type: TYPES.SLOT_CHANGE_DECIDED,
            title: `Slot-change request ${status.toLowerCase()}`,
            message: `Your slot-change request was ${status.toLowerCase()}.${decidedRequest.responseNote ? ` Note: ${decidedRequest.responseNote}` : ""}`,
            relatedEntityType: "SlotChangeRequest",
            relatedEntityId: decidedRequest._id,
            dedupeKey: `slot-change-decided:${decidedRequest._id}`
        });

        return res.status(200).json({
            message: `Slot-change request ${status.toLowerCase()} successfully`,
            request: decidedRequest
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to update slot-change request"
        });
    } finally {
        if (session) await session.endSession();
    }
}

module.exports = {
    createSlotChangeRequest,
    listSlotChangeRequests,
    getSlotChangeRequest,
    withdrawSlotChangeRequest,
    updateSlotChangeRequest,
    compareSlotAlternatives,
    buildRequestFilter
};
