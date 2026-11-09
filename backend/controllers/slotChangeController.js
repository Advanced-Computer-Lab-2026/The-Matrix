const mongoose = require("mongoose");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const AcademicTerm = require("../models/AcademicTerm");
const CourseOffering = require("../models/CourseOffering");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const { assertBeforeDeadline } = require("../services/termDeadlines");
const { TYPES, notifyStudents, notifyAssignedAdvisor } = require("../services/notify");

const STAFF_ROLES = ["advisor", "coordinator", "administrator"];

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

function validId(value) {
    return mongoose.isValidObjectId(value);
}

async function createSlotChangeRequest(req, res) {
    let session;
    try {
        if (req.user?.role !== "advising_student") fail(403, "Only advising students can request slot changes");
        const { schedule, course, courseOffering, componentType, currentSlot, preferenceNote = "" } = req.body || {};
        if (![schedule, course, courseOffering, currentSlot].every(validId) ||
            !["lecture", "tutorial", "lab"].includes(componentType)) fail(400, "Invalid schedule, course, offering, slot, or component type");
        session = await mongoose.startSession();
        let request;
        await session.withTransaction(async () => {
            const student = await Student.findOne({ studentId: req.params.studentId }).session(session);
            if (!student) fail(404, "Student not found");
            if (String(student.user) !== String(req.user._id)) fail(403, "You can only request changes to your own schedule");
            const term = await AcademicTerm.findOne({ isActive: true }).session(session);
            if (!term) fail(404, "No active academic term found");
            assertBeforeDeadline(term, "advising");
            const currentSchedule = await Schedule.findOne({
                _id: schedule, student: student._id, term: term._id,
                scheduleType: "advising", status: "Ready for Student Review"
            }).session(session);
            if (!currentSchedule) fail(409, "Slot-change requests are only allowed while the schedule is Ready for Student Review");
            const offering = await CourseOffering.findById(courseOffering).session(session);
            if (!offering || !offering.isPublished) fail(409, "Slot changes require a published course offering");
            if (String(offering.term) !== String(term._id) || String(offering.course) !== String(course)) fail(400, "Course offering does not match the course and active term");
            const item = currentSchedule.courses.find(item => String(item.course) === String(course) && String(item.offering) === String(courseOffering));
            if (!item || !item.selectedSlots.some(slot => String(slot) === String(currentSlot))) fail(409, "The selected slot is not part of the student's schedule");
            const slot = offering.slots.id(currentSlot);
            if (!slot || slot.type !== componentType) fail(400, "The selected slot does not match the component");
            if (await SlotChangeRequest.exists({ student: student._id, schedule, currentSlot, status: "Pending" }).session(session)) fail(409, "A pending request already exists for this slot");
            // Share a schedule write with processing so a request cannot sneak in
            // between the pending-request check and finalization.
            currentSchedule.version += 1;
            await currentSchedule.save({ session });
            [request] = await SlotChangeRequest.create([{
                student: student._id, schedule, course, courseOffering, componentType, currentSlot,
                preferenceNote: typeof preferenceNote === "string" ? preferenceNote.trim() : ""
            }], { session });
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
        return res.status(201).json({ message: "Slot-change request created successfully", request });
    } catch (error) {
        return res.status(error.status || 500).json({ message: error.status ? error.message : "Failed to create slot-change request" });
    } finally { if (session) await session.endSession(); }
}

async function updateSlotChangeRequest(req, res) {
    if (!STAFF_ROLES.includes(req.user?.role)) {
        return res.status(403).json({ message: "Staff access is required" });
    }

    const { status, responseNote = "", replacementSlot } = req.body || {};
    if (!["Approved", "Rejected"].includes(status)) {
        return res.status(400).json({ message: "status must be Approved or Rejected" });
    }

    try {
        if (!validId(req.params.requestId)) fail(400, "Invalid slot-change request ID");
        const request = await SlotChangeRequest.findById(req.params.requestId);
        if (!request) fail(404, "Slot-change request not found");
        if (request.status !== "Pending") fail(409, "Only a pending request can be resolved");

        if (status === "Approved") {
            if (!validId(replacementSlot)) {
                return res.status(400).json({ message: "replacementSlot is required when approving a request" });
            }
            const offering = await CourseOffering.findById(request.courseOffering);
            if (!offering || !offering.isPublished) {
                fail(409, "Approved slot changes require a published course offering");
            }
            const slot = offering.slots.id(replacementSlot);
            if (!slot || slot.type !== request.componentType) {
                fail(400, "replacementSlot must be a slot for the requested component");
            }
            request.replacementSlot = slot._id;
        }

        request.status = status;
        request.responseNote = typeof responseNote === "string" ? responseNote.trim() : "";
        request.decidedBy = req.user._id;
        request.decidedAt = new Date();
        await request.save();

        // Requirement 117: tell the student about the decision.
        await notifyStudents([request.student], {
            type: TYPES.SLOT_CHANGE_DECIDED,
            title: `Slot-change request ${status.toLowerCase()}`,
            message: `Your slot-change request was ${status.toLowerCase()}.${request.responseNote ? ` Note: ${request.responseNote}` : ""}`,
            relatedEntityType: "SlotChangeRequest",
            relatedEntityId: request._id,
            dedupeKey: `slot-change-decided:${request._id}`
        });

        return res.status(200).json({
            message: `Slot-change request ${status.toLowerCase()} successfully`,
            request
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to update slot-change request"
        });
    }
}

module.exports = {
    createSlotChangeRequest,
    updateSlotChangeRequest
};
