// Back on Track: an offer of advisor support, from the AI monitor (UC-4)
// or an advisor's referral (UC-5). The student accepts, declines or dismisses it (UC-6).

const mongoose = require("mongoose");

const signalSchema = new mongoose.Schema(
    {
        type: { type: String, enum: ["slipping", "failed_course", "close_to_probation"], required: true },
        detail: { type: String, default: "" }
    },
    { _id: false }
);

const supportOfferSchema = new mongoose.Schema(
    {
        student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
        source: { type: String, enum: ["ai_warning", "advisor_referral"], required: true },
        // Advisor referral only
        referredBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        reason: { type: String, maxlength: 500, default: "" },
        // AI warning only: the term whose grades triggered it, so one offer per term.
        termKey: { type: String, default: null },
        signals: { type: [signalSchema], default: [] },
        status: { type: String, enum: ["pending", "accepted", "declined", "dismissed"], default: "pending" },
        respondedAt: { type: Date, default: null },
        remindAt: { type: Date, default: null },
        reminderSentAt: { type: Date, default: null },
        email: {
            status: { type: String, enum: ["sent", "failed", "skipped", null], default: null },
            writtenBy: { type: String, enum: ["gemini", "template", null], default: null },
            sentAt: { type: Date, default: null }
        }
    },
    { timestamps: true }
);

// At most one pending offer per student.
supportOfferSchema.index({ student: 1 }, { unique: true, partialFilterExpression: { status: "pending" } });
supportOfferSchema.index({ status: 1, reminderSentAt: 1, remindAt: 1 });
// The AI monitor offers support at most once per student per term.
supportOfferSchema.index(
    { student: 1, termKey: 1 },
    { unique: true, partialFilterExpression: { source: "ai_warning" } }
);

module.exports = mongoose.model("SupportOffer", supportOfferSchema);
