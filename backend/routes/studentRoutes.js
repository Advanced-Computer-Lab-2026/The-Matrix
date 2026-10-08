const express = require("express");

const router = express.Router();

const {
    getStudents,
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

module.exports = router;