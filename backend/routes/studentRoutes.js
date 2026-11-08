
const express = require("express");

const router = express.Router();

const { protect, authorize } = require("../middleware/auth");
const { loadAccessibleStudent } = require("../middleware/studentAccess");
const { getAdvisingDraft, saveAdvisingDraft } = require("../controllers/advisingDraftController");

const {
    getStudents,
    getStudentById,
    assignStandardScheduleGroup,
    getMandatoryCourseCandidates
} = require("../controllers/studentController");

// Requirements 6 and 7: list and search students.
// Draft routes accept either university student ID or MongoDB ID, exactly as
// academic-history routes do. The UI uses the university ID for these routes.
router.get("/:studentId/advising-draft", protect, authorize("advisor", "coordinator"), loadAccessibleStudent, getAdvisingDraft);
router.put("/:studentId/advising-draft", protect, authorize("advisor", "coordinator"), loadAccessibleStudent, saveAdvisingDraft);

router.get(
    "/",
    protect,
    authorize("advisor", "coordinator", "administrator"),
    getStudents
);

router.get(
    "/:studentId/mandatory-course-candidates",
    protect,
    authorize("advisor", "coordinator"),
    getMandatoryCourseCandidates
);

router.patch(
    "/:studentId/standard-group",
    protect,
    authorize("coordinator"),
    assignStandardScheduleGroup
);

router.get(
    "/:studentId",
    protect,
    authorize("advisor", "coordinator", "administrator"),
    getStudentById
);

module.exports = router;
