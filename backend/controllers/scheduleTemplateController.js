const ScheduleTemplate = require("../models/ScheduleTemplate");
const AcademicTerm = require("../models/AcademicTerm");
const CourseOffering = require("../models/CourseOffering");
const Course = require("../models/Course");
const { validateScheduleItems } = require("../services/scheduleValidation");

const getScheduleTemplates = async (req, res) => {
    try {
        const filter = {};
        if (req.query.term) filter.term = req.query.term;
        if (req.query.major) filter.major = req.query.major;
        if (req.query.semester) filter.semester = Number(req.query.semester);
        if (req.query.isPublished !== undefined) {
            filter.isPublished = req.query.isPublished === "true";
        }

        const templates = await ScheduleTemplate.find(filter)
            .populate("term")
            .populate({
                path: "courses.courseOffering",
                populate: { path: "course", select: "code name creditHours" }
            })
            .sort({ term: -1, major: 1, semester: 1, studyGroup: 1 });

        return res.status(200).json({ count: templates.length, templates });
    } catch (error) {
        return res.status(500).json({ message: "Failed to retrieve schedule templates" });
    }
};

const createScheduleTemplate = async (req, res) => {
    try {
        const {
            term,
            major,
            semester,
            studyGroup,
            courses
        } = req.body;

        // 1. Check required fields
        if (
            !term ||
            !major ||
            !semester ||
            !studyGroup ||
            !Array.isArray(courses)
        ) {
            return res.status(400).json({
                message: "Please provide all required information"
            });
        }

        // 2. Check that the academic term exists
        const academicTerm = await AcademicTerm.findById(term);

        if (!academicTerm) {
            return res.status(404).json({
                message: "Academic term not found"
            });
        }

        // 3. Prevent duplicate templates
        const existingTemplate = await ScheduleTemplate.findOne({
            term,
            major,
            semester,
            studyGroup
        });

        if (existingTemplate) {
            return res.status(409).json({
                message:
                    "A schedule template already exists for this term, major, semester and study group"
            });
        }

        // 4. Validate every selected course offering
        const validationItems = [];
        for (const courseItem of courses) {

            const offering = await CourseOffering.findById(
                courseItem.courseOffering
            );

            if (!offering) {
                return res.status(404).json({
                    message:
                        "One of the selected course offerings was not found"
                });
            }

            const course = await Course.findById(offering.course);
            if (!course) {
                return res.status(404).json({ message: "Course not found for offering" });
            }

            // Offering must belong to selected term
            if (offering.term.toString() !== term) {
                return res.status(400).json({
                    message:
                        "All course offerings must belong to the selected academic term"
                });
            }

            // Offering must be published
            if (!offering.isPublished) {
                return res.status(400).json({
                    message:
                        "Only published course offerings can be added to a schedule template"
                });
            }

            // Offering must support selected major
            if (!offering.eligibleMajors.includes(major)) {
                return res.status(400).json({
                    message:
                        "A selected course offering is not available for this major"
                });
            }

            // Offering must support selected semester
            if (
                !offering.eligibleSemesters.includes(
                    Number(semester)
                )
            ) {
                return res.status(400).json({
                    message:
                        "A selected course offering is not available for this semester"
                });
            }

            // selectedSlots must be an array
            if (!Array.isArray(courseItem.selectedSlots)) {
                return res.status(400).json({
                    message:
                        "Selected slots must be provided as an array"
                });
            }

            // Check that every selected slot belongs to this offering
            for (const slotId of courseItem.selectedSlots) {

                const slotExists = offering.slots.some(
                    (slot) =>
                        slot._id.toString() === slotId.toString()
                );

                if (!slotExists) {
                    return res.status(400).json({
                        message:
                            "One of the selected slots does not belong to its course offering"
                    });
                }
            }

            validationItems.push({
                course,
                offering,
                selectedSlots: courseItem.selectedSlots
            });
        }

        validateScheduleItems(validationItems, {
            term,
            major,
            semester,
            requireComplete: false,
            requirePublished: true,
            errorStatus: 400
        });

        // 5. All validation passed → create the template
        const scheduleTemplate = await ScheduleTemplate.create({
            term,
            major,
            semester,
            studyGroup,
            courses,
            isPublished: false
        });

        return res.status(201).json({
            message: "Schedule template created successfully",
            scheduleTemplate
        });

    } catch (error) {
        console.error("Schedule template creation failed");

        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Server error while creating schedule template"
        });
    }
};

const updateScheduleTemplate = async (req, res) => {
    try {
        const { id } = req.params;

       const {
            term,
            major,
            semester,
            studyGroup,
            courses,
            isPublished
        } = req.body;

        // 1. Find the existing template
        const scheduleTemplate = await ScheduleTemplate.findById(id);

        if (!scheduleTemplate) {
            return res.status(404).json({
                message: "Schedule template not found"
            });
        }

        // 2. Use new values if provided, otherwise keep old values
        const updatedTerm = term || scheduleTemplate.term;
        const updatedMajor = major || scheduleTemplate.major;
        const updatedSemester = semester || scheduleTemplate.semester;
        const updatedStudyGroup = studyGroup || scheduleTemplate.studyGroup;
        const updatedCourses =
            courses !== undefined ? courses : scheduleTemplate.courses;

        const desiredPublished = isPublished === undefined
            ? scheduleTemplate.isPublished
            : isPublished;

        if (typeof desiredPublished !== "boolean") {
            return res.status(400).json({
                message: "isPublished must be true or false"
            });
        }
        // 3. Check that the academic term exists
        const academicTerm = await AcademicTerm.findById(updatedTerm);

        if (!academicTerm) {
            return res.status(404).json({
                message: "Academic term not found"
            });
        }

        // 4. Prevent duplicate templates
        const duplicateTemplate = await ScheduleTemplate.findOne({
            term: updatedTerm,
            major: updatedMajor,
            semester: updatedSemester,
            studyGroup: updatedStudyGroup,
            _id: { $ne: id }
        });

        if (duplicateTemplate) {
            return res.status(409).json({
                message:
                    "Another schedule template already exists for this term, major, semester and study group"
            });
        }

        // 5. Validate every course offering
        const validationItems = [];
        for (const courseItem of updatedCourses) {

            const offering = await CourseOffering.findById(
                courseItem.courseOffering
            );

            if (!offering) {
                return res.status(404).json({
                    message:
                        "One of the selected course offerings was not found"
                });
            }

            const course = await Course.findById(offering.course);
            if (!course) {
                return res.status(404).json({ message: "Course not found for offering" });
            }

            if (
                offering.term.toString() !== updatedTerm.toString()
            ) {
                return res.status(400).json({
                    message:
                        "All course offerings must belong to the selected academic term"
                });
            }

            if (!offering.isPublished) {
                return res.status(400).json({
                    message:
                        "Only published course offerings can be added to a schedule template"
                });
            }

            if (!offering.eligibleMajors.includes(updatedMajor)) {
                return res.status(400).json({
                    message:
                        "A selected course offering is not available for this major"
                });
            }

            if (
                !offering.eligibleSemesters.includes(
                    Number(updatedSemester)
                )
            ) {
                return res.status(400).json({
                    message:
                        "A selected course offering is not available for this semester"
                });
            }

            if (!Array.isArray(courseItem.selectedSlots)) {
                return res.status(400).json({
                    message:
                        "Selected slots must be provided as an array"
                });
            }

            for (const slotId of courseItem.selectedSlots) {

                const slotExists = offering.slots.some(
                    (slot) =>
                        slot._id.toString() === slotId.toString()
                );

                if (!slotExists) {
                    return res.status(400).json({
                        message:
                            "One of the selected slots does not belong to its course offering"
                    });
                }
            }

            validationItems.push({
                course,
                offering,
                selectedSlots: courseItem.selectedSlots
            });
        }

        validateScheduleItems(validationItems, {
            term: updatedTerm,
            major: updatedMajor,
            semester: updatedSemester,
            requireComplete: desiredPublished,
            requirePublished: true,
            errorStatus: 400
        });
        // 6. Apply the updates
        scheduleTemplate.term = updatedTerm;
        scheduleTemplate.major = updatedMajor;
        scheduleTemplate.semester = updatedSemester;
        scheduleTemplate.studyGroup = updatedStudyGroup;
        scheduleTemplate.courses = updatedCourses;
        scheduleTemplate.isPublished = desiredPublished;

        await scheduleTemplate.save();

        return res.status(200).json({
            message: "Schedule template updated successfully",
            scheduleTemplate
        });

    } catch (error) {
        console.error("Schedule template update failed");

        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Server error while updating schedule template"
        });
    }
};
module.exports = {
    getScheduleTemplates,
    createScheduleTemplate,
    updateScheduleTemplate
};
