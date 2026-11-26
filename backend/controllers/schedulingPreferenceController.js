
const mongoose = require("mongoose");

const Student = require("../models/Student");
const AcademicTerm = require("../models/AcademicTerm");
const SchedulingPreference = require("../models/SchedulingPreference");
const { assertBeforeDeadline } = require("../services/termDeadlines");

const validTypes = [
    "preferred_day",
    "avoided_day",
    "preferred_time",
    "avoided_time",
    "preferred_group",
    "desired_day_off"
];

const validDays = [
    "Saturday",
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday"
];

const validTime = (time) => {
    return (
        typeof time === "string" &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
    );
};


// ======================================
// REQUIREMENT 57
// Submit or update scheduling preferences
// ======================================

const submitSchedulingPreferences = async (req, res) => {
    try {
        const { studentId } = req.params;

        const {
            term,
            preferences = [],
            note = ""
        } = req.body;

        // Validate IDs
        if (
            !mongoose.isValidObjectId(studentId) ||
            !mongoose.isValidObjectId(term)
        ) {
            return res.status(400).json({
                message: "Invalid student or term ID"
            });
        }

        // Preferences and note are optional,
        // but must have the correct types if provided
        if (
            !Array.isArray(preferences) ||
            typeof note !== "string"
        ) {
            return res.status(400).json({
                message: "preferences must be an array and note must be a string"
            });
        }

        // Find the student
        const student = await Student.findById(studentId);

        if (!student) {
            return res.status(404).json({
                message: "Student not found"
            });
        }

        // Ensure the logged-in student owns this student record
        if (String(student.user) !== String(req.user._id)) {
            return res.status(403).json({
                message: "You can only submit your own scheduling preferences"
            });
        }

        // Only advising students can submit preferences
        if (student.studentType !== "advising") {
            return res.status(403).json({
                message: "Only advising students can submit scheduling preferences"
            });
        }

        // Check that the academic term exists
        const academicTerm = await AcademicTerm.findById(term);

        if (!academicTerm) {
            return res.status(404).json({
                message: "Academic term not found"
            });
        }

        assertBeforeDeadline(academicTerm, "advising");

        // Validate each submitted preference
        const validatedPreferences = [];

        for (let i = 0; i < preferences.length; i++) {
            const pref = preferences[i];

            if (!pref || !validTypes.includes(pref.type)) {
                return res.status(400).json({
                    message: `Invalid preference type at position ${i + 1}`
                });
            }

            // Automatically assign a priority if omitted
            const priority = pref.priority ?? (i + 1);

            if (
                !Number.isInteger(priority) ||
                priority < 1
            ) {
                return res.status(400).json({
                    message: `Invalid priority at position ${i + 1}`
                });
            }

            const requiresDay = [
                "preferred_day",
                "avoided_day",
                "desired_day_off"
            ].includes(pref.type);

            const requiresTime = [
                "preferred_time",
                "avoided_time"
            ].includes(pref.type);

            // Validate day when needed
            if (
                requiresDay &&
                !validDays.includes(pref.day)
            ) {
                return res.status(400).json({
                    message: `Invalid or missing day at position ${i + 1}`
                });
            }

            // Validate time range when needed
            if (requiresTime) {
                if (
                    !validTime(pref.startTime) ||
                    !validTime(pref.endTime) ||
                    pref.startTime >= pref.endTime
                ) {
                    return res.status(400).json({
                        message: `Invalid time range at position ${i + 1}`
                    });
                }
            }

            // Validate preferred group
            if (
                pref.type === "preferred_group" &&
                (
                    typeof pref.groupNumber !== "string" ||
                    !pref.groupNumber.trim()
                )
            ) {
                return res.status(400).json({
                    message: `Group number is required at position ${i + 1}`
                });
            }

            // Course is optional
            if (
                pref.course != null &&
                !mongoose.isValidObjectId(pref.course)
            ) {
                return res.status(400).json({
                    message: `Invalid course ID at position ${i + 1}`
                });
            }

            if (pref.note != null && (typeof pref.note !== "string" || pref.note.length > 2000)) {
                return res.status(400).json({ message: `Preference note at position ${i + 1} must be text of at most 2000 characters` });
            }
            validatedPreferences.push({
                note: (pref.note || "").trim(),
                type: pref.type,
                course: pref.course ?? null,
                day: requiresDay ? pref.day : null,
                startTime: requiresTime ? pref.startTime : null,
                endTime: requiresTime ? pref.endTime : null,
                groupNumber:
                    pref.type === "preferred_group"
                        ? pref.groupNumber.trim()
                        : null,
                priority: priority
            });
        }

        // Save new preferences or update existing ones
        const now = new Date();

        const savedPreferences =
            await SchedulingPreference.findOneAndUpdate(
                {
                    student: student._id,
                    term: academicTerm._id
                },
                {
                    $set: {
                        preferences: validatedPreferences,
                        note: note.trim(),
                        lastUpdatedAt: now
                    },
                    $setOnInsert: {
                        student: student._id,
                        term: academicTerm._id,
                        submittedAt: now
                    }
                },
                {
                    new: true,
                    upsert: true,
                    runValidators: true
                }
            );

        return res.status(200).json({
            message: "Scheduling preferences saved successfully",
            schedulingPreference: savedPreferences
        });

    } catch (error) {
        console.error("Scheduling preference submission failed");

        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to submit scheduling preferences"
        });
    }
};


// ======================================
// REQUIREMENT 58
// View the latest scheduling preferences
// ======================================

const getSchedulingPreferences = async (req, res) => {
    try {
        const { studentId } = req.params;
        const { term } = req.query;

        // Validate IDs
        if (
            !mongoose.isValidObjectId(studentId) ||
            !mongoose.isValidObjectId(term)
        ) {
            return res.status(400).json({
                message: "Invalid student or term ID"
            });
        }

        // Find the student
        const student = await Student.findById(studentId);

        if (!student) {
            return res.status(404).json({
                message: "Student not found"
            });
        }

        // Students may retrieve only their own stored preferences.
        if (req.user.role === "advising_student" &&
            String(student.user) !== String(req.user._id)) {
            return res.status(403).json({
                message: "You can only view your own scheduling preferences"
            });
        }

        // Preferences belong to advising students
        if (student.studentType !== "advising") {
            return res.status(400).json({
                message: "Scheduling preferences are for advising students"
            });
        }

        // Retrieve the latest stored submission
        const record = await SchedulingPreference.findOne({
            student: studentId,
            term: term
        });

        // No preferences should never block scheduling
        if (!record) {
            return res.status(200).json({
                message: "No scheduling preferences submitted",
                preferences: [],
                note: "",
                submittedAt: null,
                lastUpdatedAt: null
            });
        }

        // Sort preferences by priority (1 is highest)
        const sortedPreferences = record.preferences
            .slice()
            .sort((a, b) => a.priority - b.priority);

        return res.status(200).json({
            message: "Scheduling preferences retrieved successfully",
            preferences: sortedPreferences,
            note: record.note,
            submittedAt: record.submittedAt,
            lastUpdatedAt: record.lastUpdatedAt
        });

    } catch (error) {
        console.error(error);

        return res.status(500).json({
            message: "Failed to retrieve scheduling preferences",
            error: error.message
        });
    }
};


// Export both functions
module.exports = {
    submitSchedulingPreferences,
    getSchedulingPreferences
};
