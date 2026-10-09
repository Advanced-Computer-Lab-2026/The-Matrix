const CourseOffering = require("../models/CourseOffering");
const Schedule = require("../models/Schedule");

const ScheduleTemplate = require("../models/ScheduleTemplate");

// REQ 25 - Update general course offering information
const updateCourseOffering = async (req, res) => {
    try {
        const offering = await CourseOffering.findById(req.params.id);

        if (!offering) {
            return res.status(404).json({
                message: "Course offering not found"
            });
        }

        const {
            instructors,
            eligibleMajors,
            eligibleSemesters
        } = req.body;

        if (instructors !== undefined) {
            offering.instructors = instructors;
        }

        if (eligibleMajors !== undefined) {
            offering.eligibleMajors = eligibleMajors;
        }

        if (eligibleSemesters !== undefined) {
            offering.eligibleSemesters = eligibleSemesters;
        }

        await offering.save();

        res.status(200).json({
            message: "Course offering updated successfully",
            offering
        });

    } catch (error) {
        res.status(400).json({
            message: "Failed to update course offering",
            error: error.message
        });
    }
};


// REQ 25 - Update a lecture/tutorial/lab slot
const updateSlot = async (req, res) => {
    try {
        const offering = await CourseOffering.findById(req.params.id);

        if (!offering) {
            return res.status(404).json({
                message: "Course offering not found"
            });
        }

        const slot = offering.slots.id(req.params.slotId);

        if (!slot) {
            return res.status(404).json({
                message: "Slot not found"
            });
        }

        const {
            type,
            groupNumber,
            day,
            startTime,
            endTime,
            room,
            maximumCapacity
        } = req.body;

        // Cannot reduce capacity below currently assigned students
        // Check actual schedule assignments instead of trusting the counter
        if (maximumCapacity !== undefined) {
            const assignedCount = await Schedule.countDocuments({
                courses: {
                    $elemMatch: {
                        offering: offering._id,
                        selectedSlots: slot._id
                    }
                }
            });

            if (maximumCapacity < assignedCount) {
                return res.status(409).json({
                    message:
                        "Maximum capacity cannot be less than the number of assigned students"
                });
            }
        }
        /*
         * Check for conflicts with another slot in the SAME offering.
         *
         * Example:
         * existing slot: Sunday 10:00 - 12:00
         * updated slot:  Sunday 11:00 - 13:00
         */
        const newDay = day ?? slot.day;
        const newStartTime = startTime ?? slot.startTime;
        const newEndTime = endTime ?? slot.endTime;

        const conflict = offering.slots.some(otherSlot => {

            if (
                otherSlot._id.toString() ===
                slot._id.toString()
            ) {
                return false;
            }

            if (otherSlot.day !== newDay) {
                return false;
            }

            return (
                newStartTime < otherSlot.endTime &&
                newEndTime > otherSlot.startTime
            );
        });

        if (conflict) {
            return res.status(409).json({
                message: "Updated slot creates a timetable conflict"
            });
        }

        if (type !== undefined) {
            slot.type = type;
        }

        if (groupNumber !== undefined) {
            slot.groupNumber = groupNumber;
        }

        if (day !== undefined) {
            slot.day = day;
        }

        if (startTime !== undefined) {
            slot.startTime = startTime;
        }

        if (endTime !== undefined) {
            slot.endTime = endTime;
        }

        if (room !== undefined) {
            slot.room = room;
        }

        if (maximumCapacity !== undefined) {
            slot.maximumCapacity = maximumCapacity;
        }

        await offering.save();

        res.status(200).json({
            message: "Slot updated successfully",
            slot
        });

    } catch (error) {
        res.status(400).json({
            message: "Failed to update slot",
            error: error.message
        });
    }
};


// REQ 26 - Delete an entire offering
const deleteCourseOffering = async (req, res) => {
    try {
        const offering = await CourseOffering.findById(req.params.id);

        if (!offering) {
            return res.status(404).json({
                message: "Course offering not found"
            });
        }

        const hasAssignedStudents = offering.slots.some(
            slot => slot.assignedStudentCount > 0
        );

        if (hasAssignedStudents) {
            return res.status(409).json({
                message:
                    "Course offering cannot be deleted because students are assigned to its slots"
            });
        }

        // Prevent deleting offerings referenced by schedules or templates
        const [usedInSchedule, usedInTemplate] = await Promise.all([
            Schedule.exists({
                "courses.offering": offering._id
            }),
            ScheduleTemplate.exists({
                "courses.courseOffering": offering._id
            })
        ]);

        if (usedInSchedule || usedInTemplate) {
            return res.status(409).json({
                message: "Cannot delete an offering used by schedules or schedule templates"
            });
        }

        await CourseOffering.findByIdAndDelete(req.params.id);

        res.status(200).json({
            message: "Course offering deleted successfully"
        });

    } catch (error) {
        res.status(500).json({
            message: "Failed to delete course offering",
            error: error.message
        });
    }
};


// REQ 26 - Delete one slot
const deleteSlot = async (req, res) => {
    try {
        const offering = await CourseOffering.findById(req.params.id);

        if (!offering) {
            return res.status(404).json({
                message: "Course offering not found"
            });
        }

        const slot = offering.slots.id(req.params.slotId);

        if (!slot) {
            return res.status(404).json({
                message: "Slot not found"
            });
        }

        if (slot.assignedStudentCount > 0) {
            return res.status(409).json({
                message:
                    "Slot cannot be deleted because students are assigned to it"
            });
        }

        // Prevent deleting slots used by student schedules or templates
        const [usedInSchedule, usedInTemplate] = await Promise.all([
            Schedule.exists({
                courses: {
                    $elemMatch: {
                        offering: offering._id,
                        selectedSlots: slot._id
                    }
                }
            }),
            ScheduleTemplate.exists({
                courses: {
                    $elemMatch: {
                        courseOffering: offering._id,
                        selectedSlots: slot._id
                    }
                }
            })
        ]);

        if (usedInSchedule || usedInTemplate) {
            return res.status(409).json({
                message:
                    "Cannot delete a slot used by student schedules or schedule templates"
            });
        }

        offering.slots.pull(slot._id);

        await offering.save();

        res.status(200).json({
            message: "Slot deleted successfully"
        });

    } catch (error) {
        res.status(500).json({
            message: "Failed to delete slot",
            error: error.message
        });
    }
};
const updatePublicationStatus = async (req, res) => {
    try {
        const { isPublished } = req.body;

        if (typeof isPublished !== "boolean") {
            return res.status(400).json({
                message: "isPublished must be true or false"
            });
        }

        const offering = await CourseOffering.findById(req.params.id);

        if (!offering) {
            return res.status(404).json({
                message: "Course offering not found"
            });
        }

        // If unpublishing, check whether the offering is already used
        if (isPublished === false) {
            const scheduleUsingOffering = await Schedule.findOne({
                "courses.offering": offering._id,
                status: {
                    $in: [
                        "Draft",
                        "Ready for Student Review",
                        "Processed"
                    ]
                }
            });

            if (scheduleUsingOffering) {
                return res.status(409).json({
                    message:
                        "Course offering cannot be unpublished because it is used by an existing schedule"
                });
            }
        }

        offering.isPublished = isPublished;

        await offering.save();

        res.status(200).json({
            message: isPublished
                ? "Course offering published successfully"
                : "Course offering unpublished successfully",
            offering
        });

    } catch (error) {
        res.status(500).json({
            message: "Failed to update publication status",
            error: error.message
        });
    }
};

module.exports = {
    updateCourseOffering,
    updateSlot,
    deleteCourseOffering,
    deleteSlot,
    updatePublicationStatus
};
