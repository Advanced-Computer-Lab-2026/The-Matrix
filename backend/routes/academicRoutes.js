const express = require("express");
const { protect, authorize } = require("../middleware/auth");
const { loadAccessibleStudent } = require("../middleware/studentAccess");
const { assignAdvisor, getAssignedAdvisor } = require("../controllers/advisorAssignmentController");
const { getAcademicHistory } = require("../controllers/academicHistoryController");
const { getTranscriptYears, getTranscript, downloadTranscriptPdf } = require("../controllers/transcriptController");

// Area 9 routes, mounted on /api/students next to studentRoutes.js.
// protect is added to each route (not router.use) so it does not affect
// other routers that share the /api/students prefix.
const router = express.Router();

// Req 14: Coordinator assigns or reassigns an advisor
// PATCH /api/students/:studentId/advisor   body: { "advisorEmail": "..." }
router.patch("/:studentId/advisor", protect, authorize("coordinator"), loadAccessibleStudent, assignAdvisor);

// Req 15: Advising student views their advisor (GET /api/students/me/advisor)
router.get("/:studentId/advisor", protect, loadAccessibleStudent, getAssignedAdvisor);

// Req 54: Academic history (completed, current and remaining courses)
// GET /api/students/:studentId/academic-history   (students use "me")
router.get("/:studentId/academic-history", protect, loadAccessibleStudent, getAcademicHistory);

// Req 55: Transcript of a selected attended academic year
// GET /api/students/:studentId/transcript/years      -> years to choose from
// GET /api/students/:studentId/transcript?year=2025/2026
router.get("/:studentId/transcript/years", protect, loadAccessibleStudent, getTranscriptYears);
router.get("/:studentId/transcript", protect, loadAccessibleStudent, getTranscript);

// Req 56: Download the displayed transcript as a PDF
// GET /api/students/:studentId/transcript/pdf?year=2025/2026
router.get("/:studentId/transcript/pdf", protect, loadAccessibleStudent, downloadTranscriptPdf);

module.exports = router;
