const mongoose = require("mongoose");

const plannedTermSchema = new mongoose.Schema(
    {
        season: {
            type: String,
            enum: ["Winter", "Spring", "Summer"],
            required: true
        },

        academicYear: {
            type: String,
            required: true
        },

        courses: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Course"
            }
        ]
    },
    {
        _id: true
    }
);

const decisionHistorySchema = new mongoose.Schema(
    {
        decision: {
            type: String,
            enum: ["Accepted", "Rejected"],
            required: true
        },

        coordinator: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        responseNote: {
            type: String,
            default: ""
        },

        decidedAt: {
            type: Date,
            default: Date.now
        }
    },
    {
        _id: true
    }
);

const graduationPlanSchema = new mongoose.Schema(
    {
        student: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Student",
            required: true
        },

        advisor: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        plannedTerms: [plannedTermSchema],

        exitExamRequest: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "ExitExamRequest",
            default: null
        },

        status: {
            type: String,
            enum: [
                "Draft",
                "Submitted",
                "Accepted"
            ],
            default: "Draft"
        },

        submittedAt: {
            type: Date,
            default: null
        },

        acceptedAt: {
            type: Date,
            default: null
        },

        decisionHistory: [decisionHistorySchema]
    },
    {
        timestamps: true
    }
);

// Requirement 120: notify coordinators whenever this needs their action.
require("../services/coordinatorNotifications").attachGraduationPlanHooks(graduationPlanSchema);

module.exports = mongoose.model(
    "GraduationPlan",
    graduationPlanSchema
);