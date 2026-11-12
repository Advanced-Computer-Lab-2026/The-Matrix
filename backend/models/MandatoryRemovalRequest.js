const mongoose = require("mongoose");

const mandatoryRemovalRequestSchema = new mongoose.Schema(
    {
        student: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Student",
            required: true
        },

        term: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicTerm", default: null },
        removalCase: { type: String, enum: ["first_makeup", "second_makeup", "deferral_hours", "restricted_pair"], default: undefined },
        pairedCourse: { type: mongoose.Schema.Types.ObjectId, ref: "Course", default: null },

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

mandatoryRemovalRequestSchema.index({ student: 1, course: 1, term: 1 }, {
    unique: true,
    partialFilterExpression: { status: "Pending", term: { $type: "objectId" } }
});
mandatoryRemovalRequestSchema.index({ submittedAt: -1 });

module.exports = mongoose.model(
    "MandatoryRemovalRequest",
    mandatoryRemovalRequestSchema
);
