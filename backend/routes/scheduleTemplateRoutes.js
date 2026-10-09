const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");

const {
    getScheduleTemplates,
    createScheduleTemplate,
    updateScheduleTemplate
} = require("../controllers/scheduleTemplateController");

// Only coordinators can manage standard schedule templates
router.use(protect, authorize("coordinator"));

router.get("/", getScheduleTemplates);

router.post("/", createScheduleTemplate);

router.patch("/:id", updateScheduleTemplate);

module.exports = router;
