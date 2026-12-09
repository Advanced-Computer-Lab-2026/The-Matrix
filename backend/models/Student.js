const mongoose = require("mongoose");

const studentSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true
        },

        studentId: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            match: [
                /^\d{2}-\d{5}$/,
                "Student ID must match format XX-XXXXX"
            ]
        },

        studentType: {
            type: String,
            enum: ["normal", "advising"],
            required: true
        },

        faculty: {
            type: String,
            enum: ["MET"],
            default: "MET"
        },

        major: {
            type: String,
            enum: ["CSEN", "DMET", "undeclared"],
            required: true
        },

        currentSemester: {
            type: Number,
            required: true,
            min: 1
        },

        studyGroup: {
            type: Number,
            required: true,
            min: 1
        },

        gpa: {
            type: Number,
            required: true,
            min: 0
        },

        academicStanding: {
            type: String,
            enum: [
                "Good Academic Standing",
                "Probation"
            ],
            required: true
        },

        // Serializes draft saves and removal approvals, including when no draft exists.
        advisingRevision: { type: Number, default: 0, min: 0 },
        makeupSelectionRevision: { type: Number, default: 0, min: 0 },
        appointmentRevision: { type: Number, default: 0, min: 0 },

        assignedAdvisor: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        advisorHistory: [
            {
                advisor: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "User",
                    required: true
                },

                assignedAt: {
                    type: Date,
                    default: Date.now
                },

                unassignedAt: {
                    type: Date,
                    default: null
                }
            }
        ],

        advisingReasons: [
            {
                type: String,
                enum: [
                    "probation",
                    "more_than_two_failed_courses_in_a_season",
                    "unattended_courses",
                    "undeclared_major",
                    "transfer"
                ]
            }
        ],

        completedCreditHours: {
            type: Number,
            default: 0,
            min: 0
        },

        walletBalance: {
            type: Number,
            default: 0,
            min: 0
        },

        workflowStatus: {
            type: String,
            enum: [
                // Normal student
                "Awaiting Schedule Assignment",
                "Schedule Assigned",
                "Swap Request Open",
                "Swap Completed",
                "Swap Withdrawn",
                "Swap Expired",

                // Advising student
                "Not Started",
                "Draft",
                "Ready for Student Review",
                "Change Request Pending",
                "Pending Approval",
                "Awaiting Payment Choice",
                "Deferred to Next Installment",
                "Ready to Process",
                "Processed",
                "Reopened"
            ],
            required: true
        },

        blockingStep: {
            type: String,
            default: null
        },

        workflowLastUpdated: {
            type: Date,
            default: Date.now
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model(
    "Student",
    studentSchema
);
