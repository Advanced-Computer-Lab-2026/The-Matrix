const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const { loadAccessibleStudent } = require("../middleware/studentAccess");
const {
    createGraduationPlan,
    updateGraduationPlan,
    deleteGraduationPlan,
    submitGraduationPlan,
    listMyDrafts,
    getPlanningContext
} = require("../controllers/graduationPlanController");
const {
    listGraduationPlans,
    getGraduationPlan,
    getMyGraduationPlan,
    decideGraduationPlan
} = require("../controllers/graduationPlanReviewController");

// Requirements 110-112: submitted plans with filters and search.
router.get("/", protect, authorize("advisor", "coordinator"), listGraduationPlans);
// Requirement 114: the advising student's accepted plan.
router.get("/my", protect, authorize("advising_student"), getMyGraduationPlan);
// Requirement 106: the advisor's own private drafts (declared before "/:id").
router.get("/drafts", protect, authorize("advisor"), listMyDrafts);
// Planning data for the builder screen.
router.get("/context/:studentId", protect, authorize("advisor"), loadAccessibleStudent, getPlanningContext);
router.get("/:id", protect, authorize("advisor", "coordinator", "advising_student"), getGraduationPlan);
// Requirement 113: Coordinator accepts or rejects a submitted plan.
router.patch("/:id/decision", protect, authorize("coordinator"), decideGraduationPlan);

// Requirements 103 and 106: create a plan as a private draft.
router.post("/", protect, authorize("advisor"), createGraduationPlan);
// Requirement 104: update a draft.
router.put("/:id", protect, authorize("advisor"), updateGraduationPlan);
// Requirement 105: delete a draft.
router.delete("/:id", protect, authorize("advisor"), deleteGraduationPlan);
// Requirement 107: submit a finished plan.
router.patch("/:id/submit", protect, authorize("advisor"), submitGraduationPlan);

module.exports = router;
