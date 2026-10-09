const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const {
    createGraduationPlan,
    updateGraduationPlan
} = require("../controllers/graduationPlanController");

router.post("/", protect, createGraduationPlan);
router.put("/:id", protect, updateGraduationPlan);

module.exports = router;
