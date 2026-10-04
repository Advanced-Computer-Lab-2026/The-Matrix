const express = require("express");
const router = express.Router();
const {
    createCourse,
    getCourses,
    getCourseById,
    updateCourse,
    deleteCourse
} = require("../controllers/courseController");

// Req 18 & 19: Create Course & View All Courses
router.route("/")
    .post(createCourse)
    .get(getCourses);

// Req 19, 20, 21: View Single, Update, & Delete Course by ID
router.route("/:id")
    .get(getCourseById)
    .put(updateCourse)
    .delete(deleteCourse);

module.exports = router;