const express = require("express");
const router = express.Router();

const {
    createScheduleTemplate,
    updateScheduleTemplate
} = require("../controllers/scheduleTemplateController");

router.post("/", createScheduleTemplate);

router.patch("/:id", updateScheduleTemplate);

module.exports = router;
