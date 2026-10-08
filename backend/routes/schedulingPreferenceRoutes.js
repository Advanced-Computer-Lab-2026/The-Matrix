
const express = require("express");

const router = express.Router();

const {
    submitSchedulingPreferences,
    getSchedulingPreferences
} = require("../controllers/schedulingPreferenceController");


// Requirement 57: Submit or update preferences
router.put(
    "/:studentId/scheduling-preferences",
    submitSchedulingPreferences
);


// Requirement 58: View preferences
router.get(
    "/:studentId/scheduling-preferences",
    getSchedulingPreferences
);


module.exports = router;
