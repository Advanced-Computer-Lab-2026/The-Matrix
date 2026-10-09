const express = require("express");

const router = express.Router();

const {
    getStudents,
    getStudentById,
    assignStandardScheduleGroup,
    getMandatoryCourseCandidates
} = require("../controllers/studentController");

router.get("/", getStudents);

router.get(
    "/:studentId/mandatory-course-candidates",
    getMandatoryCourseCandidates
);

router.patch(
    "/:studentId/standard-group",
    assignStandardScheduleGroup
);

router.get(
    "/:studentId",
    protect,
    authorize("advisor", "coordinator", "administrator"),
    getStudentById
);

module.exports = router;