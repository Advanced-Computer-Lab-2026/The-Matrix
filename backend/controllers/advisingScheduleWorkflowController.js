const mongoose = require("mongoose");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const ScheduleActivity = require("../models/ScheduleActivity");
const AcademicTerm = require("../models/AcademicTerm");
const { validateScheduleItems } = require("../services/scheduleValidation");
const { assertSettledCreditHours } = require("../services/advisingDraft");
const { validateAdvisingSchedule, validateProcessing } = require("../services/advisingValidation");
const { assertBeforeDeadline } = require("../services/termDeadlines");
const { TYPES, notifyStudents } = require("../services/notify");

const STAFF_ROLES = ["advisor", "coordinator", "administrator"];

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

async function findStudent(studentId, session = null) {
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
            requireComplete: !(schedule.bachelorProject && schedule.courses.length === 0),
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
                if (!["advisor", "coordinator"].includes(req.user.role)) fail(403, "Only an Advisor or Coordinator can mark a schedule ready for student review");
                assertBeforeDeadline(term, "advising");
                if (schedule.status !== "Draft") {
                    fail(409, "Only a draft schedule can be sent for student review");
                }
                const validation = await validateAdvisingSchedule(schedule, student, term, session);
                if (!validation.valid) {
                    throw Object.assign(new Error("Resolve all blocking validation issues before student review"), {
                        status: 409, issues: validation.issues
                    });
                }
                await assertSettledCreditHours(schedule, student, term, session);
                schedule.selectedCreditHours = validation.selectedCreditHours;
                schedule.allowedCreditHours = validation.allowedCreditHours;
                schedule.extraCreditHours = validation.approvedExtraCreditHours;
                schedule.status = requestedStatus;
                schedule.processedAt = null;
            } else if (requestedStatus === "Processed") {
                if (!["advisor", "coordinator"].includes(req.user.role)) fail(403, "Only an Advisor or Coordinator can process a schedule");
                assertBeforeDeadline(term, "advising");
                if (!["Ready for Student Review", "Ready to Process"].includes(schedule.status)) {
                    fail(409, "Mark the completed draft Ready for Student Review before processing");
                }
                const validation = await validateProcessing(schedule, student, term, session);
                if (!validation.valid) throw Object.assign(new Error("Resolve all blocking issues before processing"), {
                    status: 409, issues: validation.issues
                });
                await assertSettledCreditHours(schedule, student, term, session);
                schedule.selectedCreditHours = validation.selectedCreditHours;
                schedule.allowedCreditHours = validation.allowedCreditHours;
                schedule.extraCreditHours = validation.approvedExtraCreditHours;
                schedule.status = requestedStatus;
                schedule.processedAt = new Date();
            } else {
                if (!["advisor", "coordinator"].includes(req.user.role)) fail(403, "Only an Advisor or Coordinator can reopen a schedule");
                assertBeforeDeadline(term, "advising");
                if (typeof req.body.reason !== "string" || !req.body.reason.trim() || req.body.reason.trim().length > 2000) {
                    fail(400, "Provide a reopening reason between 1 and 2000 characters");
                }
                if (schedule.status !== "Processed") {
                    fail(409, "Only a processed schedule can be reopened");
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
                        ? req.body.reason.trim()
                        : null
                }], { session });
            }

            response = { studentId: student.studentId, status: schedule.status, schedule };
        });

        // Requirement 117: tell the advising student (after the change is saved).
        const studentNotice = {
            "Ready for Student Review": [TYPES.SCHEDULE_READY_FOR_REVIEW, "Your schedule is ready for review",
                "Your advising schedule is ready. Review it and confirm it or request slot changes before the advising deadline."],
            Processed: [TYPES.SCHEDULE_PROCESSED, "Your schedule has been processed",
                "Your advising schedule is final. You can now view and download it."],
            Reopened: [TYPES.SCHEDULE_REOPENED, "Your schedule was reopened",
                "Your processed schedule was reopened for changes. You will be notified when it is ready for review again."]
        }[requestedStatus];
        await notifyStudents([response.schedule.student], {
            type: studentNotice[0],
            title: studentNotice[1],
            message: studentNotice[2],
            relatedEntityType: "Schedule",
            relatedEntityId: response.schedule._id,
            dedupeKey: `schedule-${requestedStatus}:${response.schedule._id}:v${response.schedule.version}`
        });

        return res.status(200).json({
            message: "Advising schedule status updated successfully",
            ...response
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to update advising schedule status",
            ...(error.issues ? { errors: error.issues.map(issue => issue.message), issues: error.issues } : {})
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
