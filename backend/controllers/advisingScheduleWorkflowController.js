const mongoose = require("mongoose");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const ScheduleActivity = require("../models/ScheduleActivity");
const AcademicTerm = require("../models/AcademicTerm");
const { validateScheduleItems } = require("../services/scheduleValidation");
const { assertSettledCreditHours } = require("../services/advisingDraft");

const STAFF_ROLES = ["advisor", "coordinator", "administrator"];

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

async function findStudent(studentId, session) {
    const student = await Student.findOne({ studentId }).session(session);
    if (!student) fail(404, "Student not found");
    return student;
}

async function findActiveSchedule(student, session) {
    const term = await AcademicTerm.findOne({ isActive: true }).session(session);
    if (!term) fail(404, "No active academic term found");

    const schedule = await Schedule.findOne({
        student: student._id,
        term: term._id,
        scheduleType: "advising"
    })
        .populate("courses.course")
        .populate("courses.offering")
        .session(session);

    if (!schedule) fail(404, "Advising schedule not found");
    return { term, schedule };
}

function validateCompleteSchedule(schedule, term, student) {
    return validateScheduleItems(
        schedule.courses.map(item => ({
            course: item.course,
            offering: item.offering,
            selectedSlots: item.selectedSlots
        })),
        {
            term: term._id,
            major: student.major,
            semester: student.currentSemester,
            requireComplete: true,
            requirePublished: true,
            errorStatus: 409
        }
    );
}

async function updateAdvisingScheduleStatus(req, res) {
    if (!STAFF_ROLES.includes(req.user?.role)) {
        return res.status(403).json({ message: "Staff access is required" });
    }

    const requestedStatus = req.body?.status;
    if (!["Ready for Student Review", "Processed", "Reopened"].includes(requestedStatus)) {
        return res.status(400).json({
            message: "status must be Ready for Student Review, Processed, or Reopened"
        });
    }

    let session;
    try {
        session = await mongoose.startSession();
        let response;

        await session.withTransaction(async () => {
            const student = await findStudent(req.params.studentId, session);
            if (student.studentType !== "advising") {
                fail(400, "Only advising students have this workflow");
            }

            await Student.updateOne({ _id: student._id }, { $inc: { advisingRevision: 1 } }, { session });

            const { term, schedule } = await findActiveSchedule(student, session);

            if (requestedStatus === "Ready for Student Review") {
                if (!["Draft", "Reopened"].includes(schedule.status)) {
                    fail(409, "Only a draft schedule can be sent for student review");
                }
                validateCompleteSchedule(schedule, term, student);
                await assertSettledCreditHours(schedule, student, term, session);
                schedule.status = requestedStatus;
                schedule.processedAt = null;
            } else if (requestedStatus === "Processed") {
                if (schedule.status !== "Ready to Process") {
                    fail(409, "The student must confirm the schedule before processing");
                }
                validateCompleteSchedule(schedule, term, student);
                await assertSettledCreditHours(schedule, student, term, session);
                schedule.status = requestedStatus;
                schedule.processedAt = new Date();
            } else {
                if (!["Processed", "Ready to Process"].includes(schedule.status)) {
                    fail(409, "Only a student-reviewed schedule can be reopened");
                }
                schedule.status = "Draft";
                schedule.processedAt = null;
            }

            schedule.version = Number(schedule.version || 1) + 1;
            await schedule.save({ session });

            if (requestedStatus === "Processed" || requestedStatus === "Reopened") {
                await ScheduleActivity.create([{
                    student: student._id,
                    schedule: schedule._id,
                    action: requestedStatus === "Processed" ? "Processed" : "Reopened",
                    scheduleVersion: schedule.version,
                    performedBy: req.user._id,
                    staffName: req.user.fullName || "Staff member",
                    staffEmail: req.user.email || "staff@guc.edu.eg",
                    staffRole: req.user.role,
                    reopeningReason: requestedStatus === "Reopened"
                        ? String(req.body.reason || "")
                        : null
                }], { session });
            }

            response = { studentId: student.studentId, status: schedule.status, schedule };
        });

        return res.status(200).json({
            message: "Advising schedule status updated successfully",
            ...response
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to update advising schedule status"
        });
    } finally {
        if (session) await session.endSession();
    }
}

async function confirmAdvisingSchedule(req, res) {
    if (req.user?.role !== "advising_student") {
        return res.status(403).json({ message: "Only the advising student can confirm this schedule" });
    }

    let session;
    try {
        session = await mongoose.startSession();
        let response;

        await session.withTransaction(async () => {
            const student = await findStudent(req.params.studentId, session);
            if (String(student.user) !== String(req.user._id)) {
                fail(403, "You can only confirm your own schedule");
            }
            await Student.updateOne({ _id: student._id }, { $inc: { advisingRevision: 1 } }, { session });
            const { term, schedule } = await findActiveSchedule(student, session);
            if (schedule.status !== "Ready for Student Review") {
                fail(409, "Only a review-ready schedule can be confirmed");
            }
            validateCompleteSchedule(schedule, term, student);
            await assertSettledCreditHours(schedule, student, term, session);
            schedule.status = "Ready to Process";
            schedule.version = Number(schedule.version || 1) + 1;
            await schedule.save({ session });
            response = { studentId: student.studentId, status: schedule.status, schedule };
        });

        return res.status(200).json({
            message: "Advising schedule confirmed successfully",
            ...response
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to confirm advising schedule"
        });
    } finally {
        if (session) await session.endSession();
    }
}

module.exports = {
    updateAdvisingScheduleStatus,
    confirmAdvisingSchedule
};
