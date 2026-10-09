const CourseOffering = require("../models/CourseOffering");
const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");

const createCourseOffering = async (req, res) => {
    try {
        const {
            course,
            term,
            instructors,
            eligibleMajors,
            eligibleSemesters,
            slots
        } = req.body;

        const existingCourse = await Course.findById(course);

        if (!existingCourse) {
            return res.status(404).json({
                message: "Course not found"
            });
        }

        const existingTerm = await AcademicTerm.findById(term);

        if (!existingTerm) {
            return res.status(404).json({
                message: "Academic term not found"
            });
        }

        const duplicateOffering = await CourseOffering.findOne({
            course,
            term
        });

        if (duplicateOffering) {
            return res.status(409).json({
                message: "Course offering already exists for this term"
            });
        }

        const offering = await CourseOffering.create({
            course,
            term,
            instructors,
            eligibleMajors,
            eligibleSemesters,
            slots
        });

        res.status(201).json({
            message: "Course offering created successfully",
            offering
        });

    } catch (error) {
        res.status(400).json({
            message: "Failed to create course offering",
            error: error.message
        });
    }
};

const getCourseOfferings = async (req, res) => {
    try {
        const { term } = req.query;

        const filter = {};

        if (term) {
            filter.term = term;
        }

        const offerings = await CourseOffering.find(filter)
            .populate("course")
            .populate("term");

        res.status(200).json({
            count: offerings.length,
            offerings
        });

    } catch (error) {
        res.status(500).json({
            message: "Failed to retrieve course offerings",
            error: error.message
        });
    }
};

const getCourseOfferingById = async (req, res) => {
    try {
        const offering = await CourseOffering.findById(req.params.id)
            .populate("course")
            .populate("term");

        if (!offering) {
            return res.status(404).json({
                message: "Course offering not found"
            });
        }

        res.status(200).json(offering);

    } catch (error) {
        res.status(500).json({
            message: "Failed to retrieve course offering",
            error: error.message
        });
    }
};

module.exports = {
    createCourseOffering,
    getCourseOfferings,
    getCourseOfferingById
};