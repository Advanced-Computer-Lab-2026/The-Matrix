const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const { listScheduleActivities, exportScheduleActivities } = require("../controllers/scheduleActivityController");

// Requirements 123-126: schedule processing and reopening history.
router.get("/", protect, authorize("coordinator", "administrator"), listScheduleActivities);
router.get("/export", protect, authorize("coordinator", "administrator"), exportScheduleActivities);

module.exports = router;
