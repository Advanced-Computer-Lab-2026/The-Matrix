const CourseOffering = require("../models/CourseOffering");
const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");
const mongoose = require("mongoose");
const { assertOfferingHasNoConflicts } = require("../services/offeringConflicts");
const { offeringDetails } = require("../services/offeringDetails");
const { draftOffering, duplicationConflicts } = require("../services/offeringDuplication");
const { assertTeachingPeriod } = require("../services/teachingPeriods");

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

function validateSlots(slots, { allowConflicts = false, allowEmpty = false } = {}) {
    if (!Array.isArray(slots) || (!allowEmpty && slots.length === 0)) {
        throw new Error("At least one slot is required");
    }
    for (const slot of slots) {
        const start = minutes(slot.startTime);
        const end = minutes(slot.endTime);
        if (start == null || end == null || start >= end) {
            throw new Error("Every slot must have a valid end time after its start time");
        }
        assertTeachingPeriod(slot);
        if (!Number.isInteger(Number(slot.maximumCapacity)) || Number(slot.maximumCapacity) < 1) {
            throw new Error("maximumCapacity must be a positive integer");
        }
        if (slot.assignedStudentCount != null &&
            (!Number.isInteger(Number(slot.assignedStudentCount)) || Number(slot.assignedStudentCount) < 0 ||
                Number(slot.assignedStudentCount) > Number(slot.maximumCapacity))) {
            throw new Error("assignedStudentCount must be a non-negative integer within capacity");
        }
    }
    if (allowConflicts) return;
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
        if (error?.code === 11000) {
            return res.status(409).json({
                message: "Course offering already exists for this term"
            });
        }
        res.status(error.status || 400).json({
            message: "Failed to create course offering",
            error: error.message
        });
    }
};

const duplicateCourseOfferings = async (req, res) => {
    const sourceAcademicYear = typeof req.body?.sourceAcademicYear === "string" ? req.body.sourceAcademicYear.trim() : "";
    const sourceSeason = typeof req.body?.sourceSeason === "string" ? req.body.sourceSeason.trim() : "";
    const targetTermId = typeof req.body?.targetTermId === "string" ? req.body.targetTermId.trim() : "";
    if (!sourceAcademicYear || !["Winter", "Spring", "Summer"].includes(sourceSeason) ||
        !mongoose.isValidObjectId(targetTermId)) {
        return res.status(400).json({
            message: "Choose a valid source academic year, source season, and target term"
        });
    }

    try {
        const [sourceTerm, targetTerm] = await Promise.all([
            AcademicTerm.findOne({ academicYear: sourceAcademicYear, season: sourceSeason }),
            AcademicTerm.findById(targetTermId)
        ]);
        if (!sourceTerm) return res.status(404).json({ message: "Source academic term not found" });
        if (!targetTerm) return res.status(404).json({ message: "Target academic term not found" });
        const sourceStart = new Date(sourceTerm.termStart).getTime();
        const targetStart = new Date(targetTerm.termStart).getTime();
        if (String(sourceTerm._id) === String(targetTerm._id) ||
            !Number.isFinite(sourceStart) || !Number.isFinite(targetStart) || sourceStart >= targetStart) {
            return res.status(400).json({ message: "The source term must be earlier than the target term" });
        }

        const [sourceOfferings, existingTarget] = await Promise.all([
            CourseOffering.find({ term: sourceTerm._id }).populate("course"),
            CourseOffering.find({ term: targetTerm._id })
        ]);
        const existingCourses = new Set(existingTarget.map(offering => String(offering.course?._id || offering.course)));
        const copiedIds = [];
        const skipped = [];
        const failed = [];

        for (const source of sourceOfferings) {
            const courseId = String(source.course?._id || source.course || "");
            const courseCode = source.course?.code || courseId || "Unknown course";
            if (!courseId) {
                failed.push({ courseId: "", courseCode, reason: "Source offering has no valid course" });
                continue;
            }
            if (existingCourses.has(courseId)) {
                skipped.push({ courseId, courseCode, reason: "An offering already exists in the target term" });
                continue;
            }
            try {
                const draft = draftOffering(source, targetTerm);
                // Existing offerings may have incomplete teaching setup. Copy
                // that setup as a draft; creation's completeness rules do not
                // apply here. Mongoose still validates configured field values.
                validateSlots(draft.slots, { allowConflicts: true, allowEmpty: true });
                const created = await CourseOffering.create(draft);
                copiedIds.push(created._id);
                existingCourses.add(courseId);
            } catch (error) {
                if (error?.code === 11000) {
                    skipped.push({ courseId, courseCode, reason: "An offering already exists in the target term" });
                    existingCourses.add(courseId);
                } else {
                    failed.push({ courseId, courseCode, reason: error.message || "Offering could not be copied" });
                }
            }
        }

        const targetOfferings = await CourseOffering.find({ term: targetTerm._id }).populate("course");
        const copied = copiedIds.length
            ? await CourseOffering.find({ _id: { $in: copiedIds } }).populate("course").populate("term")
            : [];
        const conflicts = duplicationConflicts(targetOfferings, copiedIds);
        return res.status(201).json({
            message: "Course offerings duplicated as unpublished drafts",
            sourceTerm: {
                _id: sourceTerm._id,
                academicYear: sourceTerm.academicYear,
                season: sourceTerm.season
            },
            targetTerm: {
                _id: targetTerm._id,
                academicYear: targetTerm.academicYear,
                season: targetTerm.season
            },
            sourceCount: sourceOfferings.length,
            copiedCount: copied.length,
            skippedCount: skipped.length,
            failedCount: failed.length,
            copied,
            skipped,
            failed,
            conflicts
        });
    } catch (error) {
        return res.status(500).json({
            message: "Failed to duplicate course offerings",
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
    duplicateCourseOfferings,
    getCourseOfferings,
    getCourseOfferingById
};
