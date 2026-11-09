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

        // Auto-filled from the requester's processed schedule (Requirement 35).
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

        // Sorted registered course codes, e.g. "CSEN701|CSEN702|DMET502".
        // Used to match requests to students with the exact same subjects.
        courseSetKey: {
            type: String,
            default: null
        },

        // The student who completed the swap (Requirement 37).
        completedWith: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Student",
            default: null
        },

        // The group the requester moved into (the completer's former group).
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

        // Set when the system withdraws a request (e.g. the student's group changed).
        withdrawalReason: {
            type: String,
            default: null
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

// A student may have only one active (Open) swap request per term.
// Enforced by the database so two quick submissions cannot both succeed.
swapRequestSchema.index(
    { requester: 1, term: 1 },
    { unique: true, partialFilterExpression: { status: "Open" } }
);

// Browsing open requests by destination group (Requirement 36).
swapRequestSchema.index({ term: 1, status: 1, desiredGroups: 1 });

module.exports = mongoose.model(
    "SwapRequest",
    swapRequestSchema
);
