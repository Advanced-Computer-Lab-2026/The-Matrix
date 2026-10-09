const express = require("express");
const router = express.Router();

const { protect } = require("../middleware/auth");
const Student = require("../models/Student");

const {
    getStudentSchedule,
    getAlternativeGroups,
    downloadProcessedSchedule
} = require("../controllers/studentScheduleController");

// All routes require login
router.use(protect);

// Check who is allowed to access a student's schedule
const checkScheduleAccess = (allowStaff = false) => async (req, res, next) => {
    try {
        const student = await Student.findOne({
            studentId: req.params.studentId
        });

        if (!student) {
            return res.status(404).json({
                message: "Student not found"
            });
        }

        const role = req.user.role;

        // Students may only access their own schedules
        const isStudent = [
            "normal_student",
            "advising_student"
        ].includes(role);

        const isOwner =
            isStudent &&
            String(student.user) === String(req.user._id);

        // Staff access applies only to the main schedule-view route
        const canStaffView = allowStaff && (
            role === "advisor" ||
            role === "administrator" ||
            (
                role === "coordinator" &&
                student.studentType === "advising"
            )
        );

        if (!isOwner && !canStaffView) {
            return res.status(403).json({
                message: "You are not allowed to access this schedule"
            });
        }

        next();

    } catch (error) {
        return res.status(500).json({
            message: "Failed to verify schedule access"
        });
    }
};

// Requirement 34 - View alternative groups
router.get(
    "/:studentId/alternatives",
    checkScheduleAccess(),
    getAlternativeGroups
);

// Requirement 49 - Download processed schedule
router.get(
    "/:studentId/download",
    checkScheduleAccess(),
    downloadProcessedSchedule
);

// Requirements 31, 32, 33 - View schedule
router.get(
    "/:studentId",
    checkScheduleAccess(true),
    getStudentSchedule
);

module.exports = router;