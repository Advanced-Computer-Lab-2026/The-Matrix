const CourseOffering = require("../models/CourseOffering");
const { assertOfferingHasNoConflicts } = require("../services/offeringConflicts");
const { assertTeachingPeriod } = require("../services/teachingPeriods");
const Schedule = require("../models/Schedule");

const ScheduleTemplate = require("../models/ScheduleTemplate");

function minutes(value) {
    if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
    const [hours, mins] = value.split(":").map(Number);
    return hours * 60 + mins;
}

function validateUpdatedSlot(slot) {
    const start = minutes(slot.startTime);
    const end = minutes(slot.endTime);
    if (start == null || end == null || start >= end) {
        throw new Error("Slot end time must be after a valid start time");
    }
    assertTeachingPeriod(slot);
    if (!Number.isInteger(Number(slot.maximumCapacity)) || Number(slot.maximumCapacity) < 1) {
        throw new Error("Maximum capacity must be a positive integer");
    }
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

        validateOfferingMetadata({
            instructors: instructors === undefined ? offering.instructors : instructors,
            eligibleMajors: eligibleMajors === undefined ? offering.eligibleMajors : eligibleMajors,
            eligibleSemesters: eligibleSemesters === undefined ? offering.eligibleSemesters : eligibleSemesters
        });

        if (eligibleMajors !== undefined || eligibleSemesters !== undefined) {
            await assertOfferingHasNoConflicts({
                _id: offering._id, course: offering.course, term: offering.term,
                eligibleMajors: eligibleMajors ?? offering.eligibleMajors,
                eligibleSemesters: eligibleSemesters ?? offering.eligibleSemesters,
                slots: offering.slots
            });
        }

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
        res.status(error.status || 400).json({
            message: "Failed to update course offering",
            error: error.message
        });
    }
};


// Add a lecture/tutorial/lab meeting to an existing offering.
const addSlot = async (req, res) => {
    try {
        const offering = await CourseOffering.findById(req.params.id);
        if (!offering) return res.status(404).json({ message: "Course offering not found" });
        const { type, groupNumber, day, startTime, endTime, room, maximumCapacity } = req.body;
        if (!["lecture", "tutorial", "lab"].includes(type) ||
            !["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].includes(day) ||
            typeof groupNumber !== "string" || !groupNumber.trim() ||
            typeof room !== "string" || !room.trim()) {
            throw new Error("Choose a valid slot type, day, group number and room");
        }
        // Student counts and IDs are controlled by the server.
        const slot = {
            type, groupNumber: groupNumber.trim(), day, startTime, endTime,
            room: room.trim(), maximumCapacity: Number(maximumCapacity), assignedStudentCount: 0
        };
        validateUpdatedSlot(slot);
        const sameType = offering.slots.filter(existing => existing.type === slot.type);
        const sameGroup = sameType.filter(existing => String(existing.groupNumber).trim() === slot.groupNumber);
        // A new slot must not make a previously complete selection incomplete.
        if (sameType.length === 0 || sameGroup.length > 0) {
            const scheduleItem = { offering: offering._id };
            const templateItem = { courseOffering: offering._id };
            if (sameType.length > 0) {
                const selectedSlots = { $in: sameGroup.map(existing => existing._id) };
                scheduleItem.selectedSlots = selectedSlots;
                templateItem.selectedSlots = selectedSlots;
            }
            const [usedBySchedule, usedByTemplate] = await Promise.all([
                Schedule.exists({ courses: { $elemMatch: scheduleItem } }),
                ScheduleTemplate.exists({ courses: { $elemMatch: templateItem } })
            ]);
            if (usedBySchedule || usedByTemplate) {
                return res.status(409).json({ message: "Adding this meeting would make an existing schedule or template incomplete. Update those assignments first, or add an alternative group of an existing slot type." });
            }
        }
        await assertOfferingHasNoConflicts({
            _id: offering._id, course: offering.course, term: offering.term,
            eligibleMajors: offering.eligibleMajors, eligibleSemesters: offering.eligibleSemesters,
            slots: [...offering.slots, slot]
        });
        offering.slots.push(slot);
        await offering.save();
        res.status(201).json({
            message: "Teaching slot added successfully",
            slot: offering.slots[offering.slots.length - 1]
        });
    } catch (error) {
        res.status(error.status || 400).json({ message: "Failed to add teaching slot", error: error.message });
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

            if (Number(maximumCapacity) < Math.max(assignedCount, Number(slot.assignedStudentCount || 0))) {
                return res.status(409).json({
                    message:
                        "Maximum capacity cannot be less than the number of assigned students"
                });
            }
        }
        const newDay = day ?? slot.day;
        const newStartTime = startTime ?? slot.startTime;
        const newEndTime = endTime ?? slot.endTime;
        const proposedSlot = {
            ...slot.toObject(),
            type: type ?? slot.type,
            groupNumber: groupNumber ?? slot.groupNumber,
            day: newDay, startTime: newStartTime, endTime: newEndTime,
            room: room ?? slot.room,
            maximumCapacity: maximumCapacity ?? slot.maximumCapacity
        };
        validateUpdatedSlot(proposedSlot);
        // Check the changed slot against every sibling and same-term offering.
        await assertOfferingHasNoConflicts({
            _id: offering._id, course: offering.course, term: offering.term,
            eligibleMajors: offering.eligibleMajors,
            eligibleSemesters: offering.eligibleSemesters,
            slots: offering.slots.map(other =>
                String(other._id) === String(slot._id) ? proposedSlot : other
            )
        }, { changedSlotId: slot._id });

        const affectedSchedules = await Schedule.find({
            courses: { $elemMatch: { offering: offering._id, selectedSlots: slot._id } }
        }).populate("courses.offering");
        for (const schedule of affectedSchedules) {
            for (const courseItem of schedule.courses || []) {
                const otherOffering = courseItem.offering?.slots
                    ? courseItem.offering
                    : await CourseOffering.findById(courseItem.offering);
                for (const selectedId of courseItem.selectedSlots || []) {
                    const otherSlot = (otherOffering?.slots || []).find(item =>
                        String(item._id) === String(selectedId)
                    );
                    if (!otherSlot || String(otherSlot._id) === String(slot._id) || otherSlot.day !== newDay) continue;
                    const otherStart = minutes(otherSlot.startTime);
                    const otherEnd = minutes(otherSlot.endTime);
                    if (otherStart != null && otherEnd != null &&
                        newStartTime < otherSlot.endTime && newEndTime > otherSlot.startTime &&
                        minutes(newStartTime) < otherEnd && minutes(newEndTime) > otherStart) {
                        return res.status(409).json({
                            message: "Updated slot creates a timetable conflict for an assigned student"
                        });
                    }
                }
            }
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
        res.status(error.status || 400).json({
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
            return res.status(error.status || 400).json({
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

        if (isPublished === false && await ScheduleTemplate.exists({
            "courses.courseOffering": offering._id,
            isPublished: true
        })) {
            return res.status(409).json({
                message: "Unpublish the schedule templates using this offering before unpublishing it"
            });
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
    addSlot,
    updateCourseOffering,
    updateSlot,
    deleteCourseOffering,
    deleteSlot,
    updatePublicationStatus
};
