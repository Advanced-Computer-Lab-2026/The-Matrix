const mongoose = require("mongoose");

const requestedCourseSchema = new mongoose.Schema(
    {
        course: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Course",
            required: true
        },

        courseCategory: {
            type: String,
            enum: ["new", "repeated"],
            required: true
        },

        hours: {
            type: Number,
            required: true,
            min: 1
        },

        pricePerHour: {
            type: Number,
            required: true,
            min: 0
        },

        subtotal: {
            type: Number,
            required: true,
            min: 0
        }
    },
    {
        _id: true
    }
);

const statusHistorySchema = new mongoose.Schema(
    {
        status: {
            type: String,
            required: true
        },

        changedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        note: {
            type: String,
            default: ""
        },

        changedAt: {
            type: Date,
            default: Date.now
        }
    },
    {
        _id: true
    }
);

const extraHoursRequestSchema = new mongoose.Schema(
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

        term: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AcademicTerm",
            required: true
        },

        courses: {
            type: [requestedCourseSchema],
            validate: {
                validator: function (courses) {
                    return courses.length > 0;
                },
                message: "At least one course is required"
            }
        },

        requestedHours: {
            type: Number,
            required: true,
            min: 1
        },

        totalCost: {
            type: Number,
            required: true,
            min: 0
        },

        eligibilityChecks: {
            bachelorProject: { type: Boolean, default: false },
            isOnProbation: {
                type: Boolean,
                required: true
            },

            graduatingWithinOneYear: {
                type: Boolean,
                required: true
            },

            standardAllowance: {
                type: Number,
                required: true,
                min: 0
            },

            maximumAllowedHours: {
                type: Number,
                required: true,
                min: 0
            },

            currentSelectedHours: {
                type: Number,
                required: true,
                min: 0
            },

            eligible: {
                type: Boolean,
                required: true
            }
        },

        requestStatus: {
            type: String,
            enum: [
                "Pending",
                "Approved",
                "Rejected",
                "Withdrawn",
                "Cancelled"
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

        settlementOption: {
            type: String,
            enum: [
                "None",
                "Pay Now",
                "Next Installment"
            ],
            default: "None"
        },

        settlementStatus: {
            type: String,
            enum: [
                "Pending",
                "Awaiting Payment Choice",
                "Paid",
                "Deferred to Next Installment",
                "Failed",
                "Cancelled",
                "Refunded"
            ],
            default: "Pending"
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
        },

        statusHistory: [statusHistorySchema]
    },
    {
        timestamps: true
    }
);

extraHoursRequestSchema.index({ student: 1, term: 1, requestStatus: 1 });
extraHoursRequestSchema.index({ advisor: 1, submittedAt: -1 });

require('../services/coordinatorNotifications').attachFinancialReversalHooks(extraHoursRequestSchema, 'request');

module.exports = mongoose.model(
    "ExtraHoursRequest",
    extraHoursRequestSchema
);
