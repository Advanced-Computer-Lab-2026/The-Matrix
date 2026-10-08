const express = require("express");

const router = express.Router();

const {
    getStudents,
    assignStandardScheduleGroup
} = require("../controllers/studentController");

router.get("/", getStudents);

router.patch(
    "/:studentId/standard-group",
    assignStandardScheduleGroup
);

module.exports = router;