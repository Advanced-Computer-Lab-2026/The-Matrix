const mongoose = require("mongoose");

const mandatoryRemovalRequestSchema = new mongoose.Schema(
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

        advisor: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        reason: {
            type: String,
            required: true,
            trim: true
        },

        status: {
            type: String,
            enum: [
                "Pending",
                "Approved",
                "Rejected"
            ],
            default: "Pending"
        },

        coordinator: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        responseNote: {
            type: String,
            default: ""
        },

        submittedAt: {
            type: Date,
            default: Date.now
        },

        decidedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model(
    "MandatoryRemovalRequest",
    mandatoryRemovalRequestSchema
);