
const express = require("express");

const router = express.Router();

const { protect, authorize } = require("../middleware/auth");

const {
    getStudents,
    getStudentById,
    assignStandardScheduleGroup,
    getMandatoryCourseCandidates
} = require("../controllers/studentController");

// Requirements 6 and 7: list and search students.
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

router.get(
    "/:studentId",
    protect,
    authorize("advisor", "coordinator", "administrator"),
    getStudentById
);

module.exports = router;
