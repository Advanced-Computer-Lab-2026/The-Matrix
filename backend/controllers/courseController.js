const Course = require("../models/Course");

// Req 18: Create Course
const createCourse = async (req, res) => {
    try {
        const newCourse = await Course.create(req.body);
        res.status(201).json({ success: true, data: newCourse });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
};

// Req 19: View Courses (All & Single by ID)
const getCourses = async (req, res) => {
    try {
        const courses = await Course.find({}).populate("prerequisites", "code name");
        res.status(200).json({ success: true, count: courses.length, data: courses });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

const getCourseById = async (req, res) => {
    try {
        const course = await Course.findById(req.params.id).populate("prerequisites", "code name");
        if (!course) {
            return res.status(404).json({ success: false, error: "Course not found" });
        }
        res.status(200).json({ success: true, data: course });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
};

// Req 20: Update Course
const updateCourse = async (req, res) => {
    try {
        const updatedCourse = await Course.findByIdAndUpdate(
            req.params.id,
            req.body,
            { new: true, runValidators: true }
        );
        if (!updatedCourse) {
            return res.status(404).json({ success: false, error: "Course not found" });
        }
        res.status(200).json({ success: true, data: updatedCourse });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
};

// Req 21: Delete Course
const deleteCourse = async (req, res) => {
    try {
        const deletedCourse = await Course.findByIdAndDelete(req.params.id);
        if (!deletedCourse) {
            return res.status(404).json({ success: false, error: "Course not found" });
        }
        res.status(200).json({ success: true, message: "Course deleted successfully" });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
};

module.exports = {
    createCourse,
    getCourses,
    getCourseById,
    updateCourse,
    deleteCourse
};