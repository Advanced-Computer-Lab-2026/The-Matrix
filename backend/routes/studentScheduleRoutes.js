const express = require("express");
const router = express.Router();

const {
    getStudentSchedule
} = require("../controllers/studentScheduleController");

// Requirement 31 - View student's schedule
router.get("/:studentId", getStudentSchedule);

module.exports = router;