// Back on Track (UC-18): an academic recommendation from a counselor to the
// student's advisor (or the Coordinator when the student has no advisor).
// The reason must not contain private details; the advisor never sees the root cause.

const mongoose = require("mongoose");

const RECOMMENDATION_TYPES = ["lighter_course_load", "change_slot", "remove_mandatory_course", "other"];

const advisorRecommendationSchema = new mongoose.Schema(
    {
        supportCase: { type: mongoose.Schema.Types.ObjectId, ref: "SupportCase", required: true },
        student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
        counselor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        // The advisor at the time of sending, or null when it went to the Coordinators.
        advisor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        recipientRole: { type: String, enum: ["advisor", "coordinator"], required: true },
        type: { type: String, enum: RECOMMENDATION_TYPES, required: true },
        reason: { type: String, required: true, trim: true, maxlength: 500 },
        status: { type: String, enum: ["pending", "done", "not_possible"], default: "pending" },
        reply: { type: String, default: "", trim: true, maxlength: 500 },
        respondedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        respondedAt: { type: Date, default: null },
        remindedAt: { type: Date, default: null }
    },
    { timestamps: true }
);

advisorRecommendationSchema.index({ advisor: 1, status: 1 });
advisorRecommendationSchema.index({ student: 1, createdAt: -1 });

const AdvisorRecommendation = mongoose.model("AdvisorRecommendation", advisorRecommendationSchema);
AdvisorRecommendation.RECOMMENDATION_TYPES = RECOMMENDATION_TYPES;

module.exports = AdvisorRecommendation;
