const mongoose = require("mongoose");
const { validateScheduleItems } = require("../services/scheduleValidation");
const { assertBeforeDeadline } = require("../services/termDeadlines");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const CourseOffering = require("../models/CourseOffering");
const AcademicTerm = require("../models/AcademicTerm");

async function getAvailableSlots(req, res) {
    try {
        const { studentId, courseCode } = req.params;
        const student = await Student.findOne({ studentId });
        if (!student || student.studentType !== "advising") {
            return res.status(404).json({ message: "Advising student not found" });
        }
        const term = await AcademicTerm.findOne({ isActive: true });
        if (!term) return res.status(404).json({ message: "No active academic term found" });
        const schedule = await Schedule.findOne({
            student: student._id, term: term._id, scheduleType: "advising"
        }).populate("courses.course");
        if (!schedule) return res.status(404).json({ message: "Create an advising draft and select courses first" });
        const selectedCourse = schedule.courses.find(item =>
            item.course?.code === courseCode.trim().toUpperCase()
        );
        if (!selectedCourse) return res.status(404).json({ message: "Course is not selected in this schedule" });
        const offering = await CourseOffering.findOne({
            _id: selectedCourse.offering, course: selectedCourse.course._id,
            term: term._id, isPublished: true
        });
        if (!offering) return res.status(404).json({ message: "No published offering available for this course" });
        const slots = offering.slots.map(slot => {
            const remainingCapacity = Math.max(0, slot.maximumCapacity - slot.assignedStudentCount);
            return {
                _id: slot._id, type: slot.type, groupNumber: slot.groupNumber,
                day: slot.day, startTime: slot.startTime, endTime: slot.endTime,
                room: slot.room, maximumCapacity: slot.maximumCapacity,
                assignedStudentCount: slot.assignedStudentCount,
                remainingCapacity, available: remainingCapacity > 0
            };
        });
        return res.json({ studentId: student.studentId, courseCode: selectedCourse.course.code, offeringId: offering._id, selectedSlots: selectedCourse.selectedSlots, status: schedule.status, slots });
    } catch (error) {
        console.error("Failed to retrieve advising slots:", error);
        return res.status(500).json({ message: "Failed to retrieve available slots" });
    }
}
function fail(status, message) { throw Object.assign(new Error(message), { status }); }

async function assignSlots(req, res) {
    let session;
    try {
        if (!["advisor", "coordinator"].includes(req.user?.role)) fail(403, "Advisor or Coordinator access required");
        const removing = req.method === "DELETE";
        const component = req.params.componentType;
        if (removing && !["lecture", "tutorial", "lab"].includes(component)) fail(400, "Invalid component type");
        const requestedIds = req.body?.selectedSlots;
        if (!removing && (!Array.isArray(requestedIds) || !requestedIds.length || requestedIds.some(id => typeof id !== "string" || !mongoose.isValidObjectId(id)) || new Set(requestedIds).size !== requestedIds.length)) {
            fail(400, "selectedSlots must contain unique valid slot IDs");
        }
        session = await mongoose.startSession();
        let result;
        await session.withTransaction(async () => {
            const student = await Student.findOne({ studentId: req.params.studentId }).session(session);
            if (!student || student.studentType !== "advising") fail(404, "Advising student not found");
            const term = await AcademicTerm.findOne({ isActive: true }).session(session);
            if (!term) fail(404, "No active academic term found");
            assertBeforeDeadline(term, "advising");
            const schedule = await Schedule.findOne({ student: student._id, term: term._id, scheduleType: "advising" })
                .populate("courses.course").populate("courses.offering").session(session);
            if (!schedule) fail(404, "Advising schedule not found");
            if (schedule.status !== "Draft") fail(409, "Only draft schedules can have their slots edited");
            if (schedule.bachelorProject) {
                const { assertCanAdvise } = require("../services/advisingAccess");
                assertCanAdvise(req.user, student);
                await Student.updateOne({ _id: student._id }, { $inc: { advisingRevision: 1 } }, { session });
                if (!removing) {
                    const { assertSettledCreditHours } = require("../services/advisingDraft");
                    await assertSettledCreditHours(schedule, student, term, session);
                }
            }
            const item = schedule.courses.find(c => c.course?.code === req.params.courseCode.trim().toUpperCase());
            if (!item || !item.offering) fail(404, "Selected course offering not found in schedule");
            const offering = item.offering;
            const previous = item.selectedSlots.map(String);
            let ids = requestedIds;
            if (removing) {
                const removed = previous.filter(id => offering.slots.id(id)?.type === component);
                if (!removed.length) fail(409, "This component has no assigned slots to remove");
                ids = previous.filter(id => !removed.includes(id));
            }
            item.selectedSlots = ids;
            // The selected course must have one whole group for every component.
            // Other courses can remain incomplete while the draft is being built.
            const options = { term: term._id, major: student.major, semester: student.currentSemester, requirePublished: true, errorStatus: 409 };
            validateScheduleItems([item], { ...options, requireComplete: !removing });
            validateScheduleItems(schedule.courses, { ...options, requireComplete: false });
            for (const id of ids.filter(id => !previous.includes(id))) {
                const slot = offering.slots.id(id);
                if (slot.assignedStudentCount >= slot.maximumCapacity) fail(409, "A selected slot is full. Refresh and choose another group");
                slot.assignedStudentCount += 1;
            }
            for (const id of previous.filter(id => !ids.includes(id))) {
                const slot = offering.slots.id(id);
                if (!slot || slot.assignedStudentCount < 1) fail(409, "Existing seat counts require reconciliation");
                slot.assignedStudentCount -= 1;
            }
            // Conflicting offering writes retry the entire transaction and recheck seats.
            await offering.save({ session });
            schedule.version += 1;
            await schedule.save({ session });
            result = { message: removing ? `${component} group removed successfully` : "Slots assigned successfully", selectedSlots: ids, version: schedule.version };
        });
        return res.json(result);
    } catch (error) {
        if (!error.status) console.error("Slot assignment failed:", error);
        return res.status(error.status || 500).json({ message: error.status ? error.message : "Failed to assign slots" });
    } finally { if (session) await session.endSession(); }
}

async function getValidationIssues(req, res) {
    try {
        const student = await Student.findOne({ studentId: req.params.studentId });
        if (!student || student.studentType !== "advising") return res.status(404).json({ message: "Advising student not found" });
        const term = await AcademicTerm.findOne({ isActive: true });
        if (!term) return res.status(404).json({ message: "No active academic term found" });
        const schedule = await Schedule.findOne({ student: student._id, term: term._id, scheduleType: "advising" })
            .populate("courses.course").populate("courses.offering");
        if (!schedule) return res.status(404).json({ message: "Create an advising draft to view validation issues" });
        const { validateAdvisingSchedule, validateProcessing } = require("../services/advisingValidation");
        const validation = await validateAdvisingSchedule(schedule, student, term);
        const processing = await validateProcessing(schedule, student, term);
        return res.json({ ...validation, status: schedule.status,
            canProcess: ["Ready for Student Review", "Ready to Process"].includes(schedule.status) && processing.valid,
            processingIssues: processing.issues.filter(issue => !validation.issues.some(existing => existing.code === issue.code && existing.message === issue.message))
        });
    } catch (error) {
        console.error("Schedule validation failed:", error);
        return res.status(500).json({ message: "Unable to validate the schedule" });
    }
}

module.exports = { getAvailableSlots, assignSlots, getValidationIssues };
