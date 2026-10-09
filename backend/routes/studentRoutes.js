const express = require("express");

const router = express.Router();
const { protect, authorize } = require("../middleware/auth");

const {
    getStudents,
    assignStandardScheduleGroup,
    getMandatoryCourseCandidates
} = require("../controllers/studentController");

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

module.exports = router;