const express = require("express");

const router = express.Router();

const { protect, authorize } = require("../middleware/auth");

const {
    createCourseOffering,
    duplicateCourseOfferings,
    getCourseOfferings,
    getCourseOfferingById
} = require("../controllers/courseOfferingController");

// Administrators manage offerings; coordinators may read published/draft
// offerings when building standard schedule templates.
router.post("/", protect, authorize("administrator"), createCourseOffering);
router.post("/duplicate", protect, authorize("administrator"), duplicateCourseOfferings);
router.get("/", protect, authorize("administrator", "coordinator"), getCourseOfferings);
router.get("/:id", protect, authorize("administrator", "coordinator"), getCourseOfferingById);

module.exports = router;
