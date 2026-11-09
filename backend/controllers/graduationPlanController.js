const mongoose = require("mongoose");
const Student = require("../models/Student");
const AcademicTerm = require("../models/AcademicTerm");
const CourseOffering = require("../models/CourseOffering");
const GraduationPlan = require("../models/GraduationPlan");

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

async function validatePlannedTerms(plannedTerms) {
    if (!Array.isArray(plannedTerms) || plannedTerms.length === 0) {
        fail(400, "At least one planned term is required");
    }

    const seen = new Set();
    for (const plannedTerm of plannedTerms) {
        const { season, academicYear, courses } = plannedTerm || {};
        if (!season || !academicYear || !Array.isArray(courses) || courses.length === 0) {
            fail(400, "Each planned term requires a season, academic year, and courses");
        }
        if (!["Winter", "Spring", "Summer"].includes(season)) {
            fail(400, "Invalid planned-term season");
        }
        const termKey = `${academicYear}:${season}`;
        if (seen.has(termKey)) fail(400, "A graduation plan cannot repeat a planned term");
        seen.add(termKey);

        const courseIds = [...new Set(courses.map(String))];
        if (courseIds.length !== courses.length || courseIds.some(id => !mongoose.isValidObjectId(id))) {
            fail(400, "Each planned term must contain unique valid course IDs");
        }

        const term = await AcademicTerm.findOne({ academicYear, season });
        if (!term) fail(404, `Academic term ${academicYear} ${season} was not found`);

        const offerings = await CourseOffering.find({
            term: term._id,
            course: { $in: courseIds },
            isPublished: true
        }).select("course");
        const publishedCourses = new Set(offerings.map(offering => String(offering.course)));
        if (courseIds.some(courseId => !publishedCourses.has(courseId))) {
            fail(409, "Graduation plans may contain only courses with published offerings in the planned term");
        }
    }
}

async function validateStudent(studentId) {
    if (!mongoose.isValidObjectId(studentId)) fail(400, "Invalid student ID");
    const student = await Student.findById(studentId);
    if (!student) fail(404, "Student not found");
    if (student.studentType !== "advising") fail(400, "Graduation plans are only available to advising students");
    return student;
}

async function createGraduationPlan(req, res) {
    try {
        if (!["advisor", "coordinator", "administrator"].includes(req.user?.role)) {
            return res.status(403).json({ message: "Staff access is required" });
        }
        const { student, plannedTerms, exitExamRequest = null } = req.body || {};
        await validateStudent(student);
        await validatePlannedTerms(plannedTerms);

        const plan = await GraduationPlan.create({
            student,
            advisor: req.user._id,
            plannedTerms,
            exitExamRequest,
            status: "Draft"
        });

        return res.status(201).json({
            message: "Graduation plan created successfully",
            graduationPlan: plan
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to create graduation plan"
        });
    }
}

async function updateGraduationPlan(req, res) {
    try {
        if (!["advisor", "coordinator", "administrator"].includes(req.user?.role)) {
            return res.status(403).json({ message: "Staff access is required" });
        }
        if (!mongoose.isValidObjectId(req.params.id)) fail(400, "Invalid graduation plan ID");
        const plan = await GraduationPlan.findById(req.params.id);
        if (!plan) fail(404, "Graduation plan not found");
        // Drafts are private to their creator; submitted and accepted plans are read-only.
        if (String(plan.advisor) !== String(req.user._id)) fail(404, "Graduation plan not found");
        if (plan.status !== "Draft") fail(409, "Only draft graduation plans can be updated");

        const plannedTerms = req.body?.plannedTerms ?? plan.plannedTerms;
        await validatePlannedTerms(plannedTerms);
        plan.plannedTerms = plannedTerms;
        if (req.body?.exitExamRequest !== undefined) {
            plan.exitExamRequest = req.body.exitExamRequest || null;
        }
        await plan.save();

        return res.status(200).json({
            message: "Graduation plan updated successfully",
            graduationPlan: plan
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to update graduation plan"
        });
    }
}

module.exports = {
    createGraduationPlan,
    updateGraduationPlan,
    validatePlannedTerms
};
