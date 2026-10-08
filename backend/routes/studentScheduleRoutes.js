
const express = require("express");
const router = express.Router();

const {
    getStudentSchedule,
    getAlternativeGroups,
    downloadProcessedSchedule
} = require("../controllers/studentScheduleController");

// Requirement 34 - View alternative groups
router.get("/:studentId/alternatives", getAlternativeGroups);

// Requirement 49 - Download processed schedule
router.get("/:studentId/download", downloadProcessedSchedule);

// Requirements 31, 32, 33 - View schedule and course details
router.get("/:studentId", getStudentSchedule);

module.exports = router;
