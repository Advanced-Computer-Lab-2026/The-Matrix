const mongoose = require("mongoose");

const slotChangeRequestSchema = new mongoose.Schema(
    {
        student: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Student",
            required: true
        },

        // The student's assigned Advisor when the request was submitted.
        // The controller saves and populates these two fields, so they must be in the schema.
        advisor: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        term: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AcademicTerm",
            default: null
        },

        schedule: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Schedule",
            required: true
        },

        course: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Course",
            required: true
        },

        courseOffering: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "CourseOffering",
            required: true
        },

        componentType: {
            type: String,
            enum: ["lecture", "tutorial", "lab"],
            required: true
        },

        currentSlot: {
            type: mongoose.Schema.Types.ObjectId,
            required: true
        },

        preferenceNote: {
            type: String,
            default: ""
        },

        replacementSlot: {
            type: mongoose.Schema.Types.ObjectId,
            default: null
        },

        status: {
            type: String,
            enum: [
                "Pending",
                "Approved",
                "Rejected",
                "Withdrawn"
            ],
            default: "Pending"
        },

        responseNote: {
            type: String,
            default: ""
        },

        decidedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        submittedAt: {
            type: Date,
            default: Date.now
        },

        decidedAt: {
            type: Date,
            default: null
        },

        withdrawnAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model(
    "SlotChangeRequest",
    slotChangeRequestSchema
);