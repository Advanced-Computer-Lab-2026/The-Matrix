const express = require("express");

const router = express.Router();

const {
    protect,
    authorize
} = require("../middleware/auth");

const {
    getStudents,
    assignStandardScheduleGroup,
    getMandatoryCourseCandidates
} = require("../controllers/studentController");

// Requirements 6 and 7: list and search students.
router.get(
    "/",
    protect,
    authorize("coordinator", "administrator"),
    getStudents
);

router.get(
    "/:studentId/mandatory-course-candidates",
    getMandatoryCourseCandidates
);

router.patch(
    "/:studentId/standard-group",
    assignStandardScheduleGroup
);

module.exports = router;