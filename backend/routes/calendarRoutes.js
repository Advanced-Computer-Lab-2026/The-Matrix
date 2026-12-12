const express = require("express");
const { protect, authorize } = require("../middleware/auth");
const { getStatus, startConnect, oauthCallback, syncNow, disconnect } = require("../controllers/calendarController");

// Requirement 116: third-party calendar connection (Google Calendar via OAuth).
const router = express.Router();

// Google redirects the sign-in window here; the signed `state` identifies the student.
router.get("/google/callback", oauthCallback);

const students = [protect, authorize("normal_student", "advising_student")];
router.post("/personal", protect, authorize("advisor", "normal_student", "advising_student"), require("../controllers/calendarController").addPersonal);
router.get("/status", ...students, getStatus);
router.post("/google/connect", ...students, startConnect);
router.post("/sync", ...students, syncNow);
router.delete("/", ...students, disconnect);

module.exports = router;
