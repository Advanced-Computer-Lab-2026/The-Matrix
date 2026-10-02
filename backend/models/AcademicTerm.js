const mongoose = require("mongoose");

const academicTermSchema = new mongoose.Schema(
    {
        academicYear: {
            type: String,
            required: true
        },

        season: {
            type: String,
            enum: ["Winter", "Spring", "Summer"],
            required: true
        },

        termStart: {
            type: Date,
            required: true
        },

        termEnd: {
            type: Date,
            required: true
        },

        teachingStart: {
            type: Date,
            required: true
        },

        teachingEnd: {
            type: Date,
            required: true
        },

        advisingDeadline: {
            type: Date,
            required: true
        },

        swapDeadline: {
            type: Date,
            required: true
        },

        isActive: {
            type: Boolean,
            default: false
        }
    },
    {
        timestamps: true
    }
);

academicTermSchema.index(
    { academicYear: 1, season: 1 },
    { unique: true }
);

module.exports = mongoose.model(
    "AcademicTerm",
    academicTermSchema
);