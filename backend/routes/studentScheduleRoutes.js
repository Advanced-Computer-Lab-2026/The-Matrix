const express = require("express");
const router = express.Router();

const { protect, authorize } = require("../middleware/auth");
const { getAvailableSlots, assignSlots, getValidationIssues } = require("../controllers/advisingSlotController");
const Student = require("../models/Student");
const { getBachelorProject, addBachelorProject } = require("../controllers/bachelorProjectController");

const {
    getStudentSchedule,
    getAlternativeGroups,
    downloadProcessedSchedule
} = require("../controllers/studentScheduleController");
const {
    updateAdvisingScheduleStatus,
    confirmAdvisingSchedule
} = require("../controllers/advisingScheduleWorkflowController");
const {
    createSwapRequest,
    listOpenSwapRequests,
    completeSwapRequest,
    listMySwapRequests,
    withdrawSwapRequest
} = require("../controllers/swapController");

// All routes require login
router.use(protect);

router.get("/:studentId/bachelor-project", authorize("advisor", "coordinator"), getBachelorProject);
router.post("/:studentId/bachelor-project", authorize("advisor", "coordinator"), addBachelorProject);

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
            role === "coordinator"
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

// Advising workflow transitions. Staff can send a complete draft for review,
// process a student-confirmed schedule, or reopen a processed schedule.
router.patch(
    "/:studentId/status",
    checkScheduleAccess(true),
    updateAdvisingScheduleStatus
);

// The advising student confirms a review-ready draft before staff processing.
router.post(
    "/:studentId/confirm",
    checkScheduleAccess(),
    confirmAdvisingSchedule
);

// Normal-student whole-schedule swap workflow (Requirements 35-39).
// Requirement 38 - My submitted or completed swap requests
router.get(
    "/:studentId/swaps",
    checkScheduleAccess(),
    listMySwapRequests
);

// Requirement 35 - Submit a swap request
router.post(
    "/:studentId/swaps",
    checkScheduleAccess(),
    createSwapRequest
);

// Requirement 36 - Open requests I am eligible to complete
router.get(
    "/:studentId/swaps/open",
    checkScheduleAccess(),
    listOpenSwapRequests
);

// Requirement 37 - Complete an open request
router.post(
    "/:studentId/swaps/:swapId/complete",
    checkScheduleAccess(),
    completeSwapRequest
);

// Requirement 39 - Withdraw my open request
router.delete(
    "/:studentId/swaps/:swapId",
    checkScheduleAccess(),
    withdrawSwapRequest
);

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

// Requirement 75: View slots for a selected advising course.
router.get(
    "/:studentId/courses/:courseCode/available-slots",
    authorize("advisor", "coordinator"),
    getAvailableSlots
);

// Requirement 76: atomically assign complete component groups.
router.put(
    "/:studentId/courses/:courseCode/slots",
    authorize("advisor", "coordinator"),
    assignSlots
);

// Requirement 78: remove an assigned component and atomically release its seats.
router.delete(
    "/:studentId/courses/:courseCode/slots/:componentType",
    authorize("advisor", "coordinator"),
    assignSlots
);

// Requirement 79: collect all academic and timetable validation issues.
router.get(
    "/:studentId/validation",
    authorize("advisor", "coordinator"),
    getValidationIssues
);

// Requirements 31, 32, 33 - View schedule
router.get(
    "/:studentId",
    checkScheduleAccess(true),
    getStudentSchedule
);

module.exports = router;
