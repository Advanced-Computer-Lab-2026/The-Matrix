const express = require("express");

const router = express.Router();

const { protect, authorize } = require("../middleware/auth");

const {
    createCourseOffering,
    getCourseOfferings,
    getCourseOfferingById
} = require("../controllers/courseOfferingController");

// Only administrators can manage course offerings
router.use(protect, authorize("administrator"));

router.post("/", createCourseOffering);

router.get("/", getCourseOfferings);

router.get("/:id", getCourseOfferingById);

module.exports = router;