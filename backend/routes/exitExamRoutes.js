const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const { loadAccessibleStudent } = require("../middleware/studentAccess");
const {
    createExitExamRequest,
    listExitExamRequests,
    getMyExitExamRequests,
    decideExitExamRequest
} = require("../controllers/exitExamController");

// Requirement 108: an Advisor requests an exit exam for one of their students.
// :studentId accepts a university ID ("64-10001") or a MongoDB ID.
router.post("/student/:studentId", protect, authorize("advisor"), loadAccessibleStudent, createExitExamRequest);
// Requirement 109: the Coordinator reviews requests (Advisors see only their own).
router.get("/", protect, authorize("advisor", "coordinator"), listExitExamRequests);
// Requirement 115: the advising student sees status and response.
router.get("/my", protect, authorize("advising_student"), getMyExitExamRequests);
// Requirement 109: approve or reject with a response note.
router.patch("/:id/decision", protect, authorize("coordinator"), decideExitExamRequest);

module.exports = router;
