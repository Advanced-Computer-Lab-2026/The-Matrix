const mongoose = require("mongoose");

const scheduleActivitySchema = new mongoose.Schema(
    {
        student: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Student",
            required: true
        },

        schedule: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Schedule",
            required: true
        },

        action: {
            type: String,
            enum: [
                "Processed",
                "Reopened"
            ],
            required: true
        },

        scheduleVersion: {
            type: Number,
            required: true,
            min: 1
        },

        performedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        staffName: {
            type: String,
            required: true
        },

        staffEmail: {
            type: String,
            required: true
        },

        staffRole: {
            type: String,
            required: true
        },

        reopeningReason: {
            type: String,
            default: null
        },

        performedAt: {
            type: Date,
            default: Date.now
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model(
    "ScheduleActivity",
    scheduleActivitySchema
);