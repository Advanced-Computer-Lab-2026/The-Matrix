const mongoose = require("mongoose");

const preferenceItemSchema = new mongoose.Schema(
    {
        type: {
            type: String,
            enum: [
                "preferred_day",
                "avoided_day",
                "preferred_time",
                "avoided_time",
                "preferred_group",
                "desired_day_off"
            ],
            required: true
        },

        course: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Course",
            default: null
        },

        day: {
            type: String,
            default: null
        },

        startTime: {
            type: String,
            default: null
        },

        endTime: {
            type: String,
            default: null
        },

        groupNumber: {
            type: String,
            default: null
        },

        note: { type: String, default: "", trim: true, maxlength: 2000 },

        priority: {
            type: Number,
            required: true,
            min: 1
        }
    },
    {
        _id: true
    }
);

const schedulingPreferenceSchema = new mongoose.Schema(
    {
        student: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Student",
            required: true
        },

        term: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AcademicTerm",
            required: true
        },

        preferences: [preferenceItemSchema],

        note: {
            type: String,
            default: "",
            trim: true
        },

        submittedAt: {
            type: Date,
            default: null
        },

        lastUpdatedAt: {
            type: Date,
            default: Date.now
        }
    },
    {
        timestamps: true
    }
);

schedulingPreferenceSchema.index(
    { student: 1, term: 1 },
    { unique: true }
);

module.exports = mongoose.model(
    "SchedulingPreference",
    schedulingPreferenceSchema
);
