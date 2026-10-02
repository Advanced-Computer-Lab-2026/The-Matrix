const mongoose = require("mongoose");

const swapRequestSchema = new mongoose.Schema(
    {
        requester: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Student",
            required: true
        },

        term: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AcademicTerm",
            required: true
        },

        currentGroup: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "ScheduleTemplate",
            required: true
        },

        desiredGroups: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "ScheduleTemplate",
                required: true
            }
        ],

        completedWith: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Student",
            default: null
        },

        completedIntoGroup: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "ScheduleTemplate",
            default: null
        },

        status: {
            type: String,
            enum: [
                "Open",
                "Completed",
                "Withdrawn",
                "Expired"
            ],
            default: "Open"
        },

        submittedAt: {
            type: Date,
            default: Date.now
        },

        completedAt: {
            type: Date,
            default: null
        },

        withdrawnAt: {
            type: Date,
            default: null
        },

        expiredAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model(
    "SwapRequest",
    swapRequestSchema
);