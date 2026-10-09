const Course = require("../models/Course");

async function validateCourseInput(input, currentId = null) {
    const body = input || {};
    const finite = value => Number.isFinite(Number(value));
    if (!finite(body.creditHours) || Number(body.creditHours) < 0) {
        throw new Error("creditHours must be a finite number >= 0");
    }
    if (!Array.isArray(body.majors) || body.majors.length === 0 ||
        body.majors.some(major => !["CSEN", "DMET"].includes(String(major).toUpperCase()))) {
        throw new Error("majors must contain CSEN and/or DMET");
    }
    if (!Array.isArray(body.offeringSeasons) || body.offeringSeasons.length === 0 ||
        body.offeringSeasons.some(season => !["Winter", "Spring", "Summer"].includes(season))) {
        throw new Error("offeringSeasons must contain at least one valid season");
    }
    const recommended = body.recommendedSemester;
    const recommendedByMajor = body.recommendedSemestersByMajor || {};
    const hasRecommended = finite(recommended) && Number(recommended) >= 1 ||
        ["CSEN", "DMET"].some(major => finite(recommendedByMajor[major]) && Number(recommendedByMajor[major]) >= 1);
    if (!hasRecommended) {
        throw new Error("A recommended semester is required");
    }
    const prerequisites = Array.isArray(body.prerequisites) ? body.prerequisites : [];
    const unique = new Set(prerequisites.map(String));
    if (unique.size !== prerequisites.length) {
        throw new Error("Prerequisites cannot contain duplicates");
    }
    if (currentId && prerequisites.some(value => String(value) === String(currentId))) {
        throw new Error("A course cannot be its own prerequisite");
    }
    if (prerequisites.length) {
        const found = await Course.find({ _id: { $in: prerequisites } }).select("_id");
        if (found.length !== prerequisites.length) {
            throw new Error("Every prerequisite must reference an existing course");
        }
    }
}

// Req 18: Create Course
const createCourse = async (req, res) => {
    try {
        await validateCourseInput(req.body);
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
        const existingCourse = await Course.findById(req.params.id);
        if (!existingCourse) {
            return res.status(404).json({ success: false, error: "Course not found" });
        }
        const current = typeof existingCourse.toObject === "function"
            ? existingCourse.toObject()
            : existingCourse;
        const merged = { ...current, ...req.body };
        await validateCourseInput(merged, req.params.id);
        Object.assign(existingCourse, req.body);
        const updatedCourse = await existingCourse.save();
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
