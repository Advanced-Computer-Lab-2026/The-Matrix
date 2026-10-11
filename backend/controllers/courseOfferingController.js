const CourseOffering = require("../models/CourseOffering");
const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");
const { assertOfferingHasNoConflicts } = require("../services/offeringConflicts");
const { offeringDetails } = require("../services/offeringDetails");

function minutes(value) {
    if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
    const [h, m] = value.split(":").map(Number);
    return h * 60 + m;
}

function validateOfferingMetadata({ instructors, eligibleMajors, eligibleSemesters }) {
    if (!Array.isArray(instructors) || instructors.length === 0 || instructors.some(instructor =>
        !instructor || typeof instructor.name !== "string" || !instructor.name.trim() ||
        typeof instructor.email !== "string" || !instructor.email.trim()
    )) {
        throw new Error("At least one instructor with a name and email is required");
    }
    if (!Array.isArray(eligibleMajors) || eligibleMajors.length === 0 ||
        eligibleMajors.some(major => !["CSEN", "DMET"].includes(String(major)))) {
        throw new Error("eligibleMajors must contain CSEN and/or DMET");
    }
    if (!Array.isArray(eligibleSemesters) || eligibleSemesters.length === 0 ||
        eligibleSemesters.some(value => !Number.isInteger(Number(value)) || Number(value) < 1)) {
        throw new Error("eligibleSemesters must contain positive integers");
    }
}

function validateSlots(slots) {
    if (!Array.isArray(slots) || slots.length === 0) {
        throw new Error("At least one slot is required");
    }
    for (const slot of slots) {
        const start = minutes(slot.startTime);
        const end = minutes(slot.endTime);
        if (start == null || end == null || start >= end) {
            throw new Error("Every slot must have a valid end time after its start time");
        }
        if (!Number.isInteger(Number(slot.maximumCapacity)) || Number(slot.maximumCapacity) < 1) {
            throw new Error("maximumCapacity must be a positive integer");
        }
        if (slot.assignedStudentCount != null &&
            (!Number.isInteger(Number(slot.assignedStudentCount)) || Number(slot.assignedStudentCount) < 0 ||
                Number(slot.assignedStudentCount) > Number(slot.maximumCapacity))) {
            throw new Error("assignedStudentCount must be a non-negative integer within capacity");
        }
    }
    for (let i = 0; i < slots.length; i += 1) {
        for (let j = i + 1; j < slots.length; j += 1) {
            const a = slots[i], b = slots[j];
            if ((String(a.groupNumber).trim() === String(b.groupNumber).trim() ||
                String(a.room).trim().toLowerCase() === String(b.room).trim().toLowerCase()) && a.day === b.day &&
                minutes(a.startTime) < minutes(b.endTime) && minutes(b.startTime) < minutes(a.endTime)) {
                throw new Error("Slots cannot overlap in the same course group or room");
            }
        }
    }
}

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

        validateOfferingMetadata({ instructors, eligibleMajors, eligibleSemesters });
        validateSlots(slots);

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

        await assertOfferingHasNoConflicts({
            course, term, eligibleMajors, eligibleSemesters, slots
        });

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
        res.status(error.status || 400).json({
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
            offerings: await offeringDetails(offerings)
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

        res.status(200).json((await offeringDetails([offering]))[0]);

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
