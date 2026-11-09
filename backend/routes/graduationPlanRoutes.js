const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
    createGraduationPlan,
    updateGraduationPlan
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
router.get("/:id", protect, authorize("advisor", "coordinator", "advising_student"), getGraduationPlan);
// Requirement 113: Coordinator accepts or rejects a submitted plan.
router.patch("/:id/decision", protect, authorize("coordinator"), decideGraduationPlan);

router.post("/", protect, createGraduationPlan);
router.put("/:id", protect, updateGraduationPlan);

module.exports = router;
