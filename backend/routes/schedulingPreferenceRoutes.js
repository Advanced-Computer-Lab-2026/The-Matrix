
const express = require("express");

const router = express.Router();
const { protect, authorize } = require("../middleware/auth");

const {
    submitSchedulingPreferences,
    getSchedulingPreferences
} = require("../controllers/schedulingPreferenceController");


// Requirement 57: Submit or update preferences
router.put(
    "/:studentId/scheduling-preferences",
    protect,
    authorize("advising_student"),
    submitSchedulingPreferences
);


// Requirement 58: View preferences
router.get(
    "/:studentId/scheduling-preferences",
    protect,
    authorize("advising_student", "advisor", "coordinator"),
    getSchedulingPreferences
);


module.exports = router;
