const express = require("express");

const router = express.Router();

const {
    createCourseOffering,
    getCourseOfferings,
    getCourseOfferingById
} = require("../controllers/courseOfferingController");

router.post("/", createCourseOffering);

router.get("/", getCourseOfferings);

router.get("/:id", getCourseOfferingById);

module.exports = router;