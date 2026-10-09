const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
    createCourse,
    getCourses,
    getCourseById,
    updateCourse,
    deleteCourse
} = require("../controllers/courseController");

// Require authentication for all course routes
router.use(protect);

// Req 18 & 19: Create Course & View All Courses
router.route("/")
    .post(authorize("administrator"), createCourse)
    .get(getCourses);

// Req 19, 20, 21: View Single, Update, & Delete Course by ID
router.route("/:id")
    .get(getCourseById)
    .put(authorize("administrator"), updateCourse)
    .delete(authorize("administrator"), deleteCourse);

module.exports = router;