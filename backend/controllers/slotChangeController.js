const mongoose = require("mongoose");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const AcademicTerm = require("../models/AcademicTerm");
const CourseOffering = require("../models/CourseOffering");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const { assertBeforeDeadline } = require("../services/termDeadlines");

const STAFF_ROLES = ["advisor", "coordinator", "administrator"];

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

function validId(value) {
    return mongoose.isValidObjectId(value);
}

async function createSlotChangeRequest(req, res) {
    try {
        if (req.user?.role !== "advising_student") {
            return res.status(403).json({ message: "Only advising students can request slot changes" });
        }

        const student = await Student.findOne({ studentId: req.params.studentId });
        if (!student) fail(404, "Student not found");
        if (String(student.user) !== String(req.user._id)) {
            fail(403, "You can only request changes to your own schedule");
        }

        const {
            schedule,
            course,
            courseOffering,
            componentType,
            currentSlot,
            preferenceNote = ""
        } = req.body || {};

        if (![schedule, course, courseOffering, currentSlot].every(validId) ||
            !["lecture", "tutorial", "lab"].includes(componentType)) {
            return res.status(400).json({ message: "Invalid schedule, course, offering, slot, or component type" });
        }

        const term = await AcademicTerm.findOne({ isActive: true });
        if (!term) fail(404, "No active academic term found");
        assertBeforeDeadline(term, "advising");

        const currentSchedule = await Schedule.findOne({
            _id: schedule,
            student: student._id,
            term: term._id,
            scheduleType: "advising",
            status: { $in: ["Ready for Student Review", "Ready to Process", "Processed"] }
        });
        if (!currentSchedule) fail(409, "A reviewable advising schedule is required");

        const offering = await CourseOffering.findById(courseOffering).populate("course");
        if (!offering) fail(404, "Course offering not found");
        if (!offering.isPublished) fail(409, "Slot changes require a published course offering");
        if (String(offering.term) !== String(term._id)) fail(409, "Course offering belongs to another term");
        if (String(offering.course?._id || offering.course) !== String(course)) {
            fail(400, "Course does not match the selected offering");
        }

        const scheduleCourse = currentSchedule.courses.find(item =>
            String(item.course) === String(course) &&
            String(item.offering) === String(courseOffering)
        );
        if (!scheduleCourse || !scheduleCourse.selectedSlots.some(slot => String(slot) === String(currentSlot))) {
            fail(409, "The selected slot is not part of the student's current schedule");
        }

        const slot = offering.slots.id(currentSlot);
        if (!slot || slot.type !== componentType) {
            fail(400, "The selected slot does not match the requested component");
        }

        const duplicate = await SlotChangeRequest.findOne({
            student: student._id,
            schedule: currentSchedule._id,
            currentSlot,
            status: "Pending"
        });
        if (duplicate) fail(409, "A pending request already exists for this slot");

        const request = await SlotChangeRequest.create({
            student: student._id,
            schedule: currentSchedule._id,
            course,
            courseOffering,
            componentType,
            currentSlot,
            preferenceNote: typeof preferenceNote === "string" ? preferenceNote.trim() : ""
        });

        return res.status(201).json({
            message: "Slot-change request created successfully",
            request
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to create slot-change request"
        });
    }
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
