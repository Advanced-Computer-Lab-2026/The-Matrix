const mongoose = require("mongoose");

const academicRecordSchema = new mongoose.Schema(
    {
        student: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Student",
            required: true
        },

        course: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Course",
            required: true
        },

        term: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AcademicTerm",
            required: true
        },

        assessmentPeriod: {
            type: String,
            enum: [
                "Regular",
                "First Makeup",
                "Second Makeup"
            ],
            default: "Regular",
            required: true
        },

        status: {
            type: String,
            enum: [
                "completed",
                "failed",
                "unattended",
                "current"
            ],
            required: true
        },

        grade: {
            type: String,
            default: null
        },

        attemptNumber: {
            type: Number,
            default: 1,
            min: 1
        },

        creditHoursEarned: {
            type: Number,
            default: 0,
            min: 0
        }
    },
    {
        timestamps: true
    }
);

academicRecordSchema.index(
    {
        student: 1,
        course: 1,
        term: 1,
        assessmentPeriod: 1,
        attemptNumber: 1
    },
    {
        unique: true
    }
);

module.exports = mongoose.model(
    "AcademicRecord",
    academicRecordSchema
);