// Back on Track (Sprint 3): one counseling case per student at a time.
// A case opens when a student accepts support (UC-6) or an Administrator assigns
// a counselor directly (UC-2). Everything private to the student and the counselor
// (check-in answers, root cause) lives here; staff endpoints never return it.

const mongoose = require("mongoose");

const CHECK_IN_CATEGORIES = [
    "adapting_to_university",
    "time_management",
    "personal_or_family",
    "financial",
    "health",
    "other"
];

const ACADEMIC_CAUSES = ["language", "study_skills", "course_load", "schedule", "choice_of_major", "other_academic"];
const NON_ACADEMIC_CAUSES = ["personal", "family", "financial", "health", "other_non_academic"];

const rootCauseSchema = new mongoose.Schema(
    {
        kind: { type: String, enum: ["academic", "non_academic"], required: true },
        category: { type: String, enum: [...ACADEMIC_CAUSES, ...NON_ACADEMIC_CAUSES], required: true }
    },
    { _id: false }
);

const supportCaseSchema = new mongoose.Schema(
    {
        student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
        counselor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        status: { type: String, enum: ["open", "closed"], default: "open" },
        source: { type: String, enum: ["ai_warning", "advisor_referral", "admin_assignment"], required: true },
        offer: { type: mongoose.Schema.Types.ObjectId, ref: "SupportOffer", default: null },

        // UC-7: private check-in, visible only to the student and their counselor.
        checkIn: {
            categories: [{ type: String, enum: CHECK_IN_CATEGORIES }],
            note: { type: String, maxlength: 1000, default: "" },
            updatedAt: { type: Date, default: null }
        },

        // UC-17: root cause recorded by the counselor; history keeps earlier versions.
        rootCauses: { type: [rootCauseSchema], default: [] },
        rootCauseHistory: [
            {
                causes: [rootCauseSchema],
                recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
                recordedAt: { type: Date, default: Date.now }
            }
        ],

        closedAt: { type: Date, default: null },
        closeReason: {
            type: String,
            enum: ["goals_met", "left_advising_status", "stopped_attending", null],
            default: null
        },
        // UC-14: set once when the student has cleared every advising reason.
        clearedAllReasonsAt: { type: Date, default: null }
    },
    { timestamps: true }
);

// One open case per student.
supportCaseSchema.index({ student: 1 }, { unique: true, partialFilterExpression: { status: "open" } });
supportCaseSchema.index({ counselor: 1, status: 1 });

const SupportCase = mongoose.model("SupportCase", supportCaseSchema);
SupportCase.CHECK_IN_CATEGORIES = CHECK_IN_CATEGORIES;
SupportCase.ACADEMIC_CAUSES = ACADEMIC_CAUSES;
SupportCase.NON_ACADEMIC_CAUSES = NON_ACADEMIC_CAUSES;

module.exports = SupportCase;
