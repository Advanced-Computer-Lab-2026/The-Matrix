// Back on Track (Sprint 3): one support case per student at a time, owned by an advisor.
// A case opens when a student requests or accepts support (UC-6) or staff assign an advisor
// directly (UC-2). An advising student's case goes to their assigned advisor;
// everyone else gets the active advisor with the fewest open cases.
// Private data (check-in answers, root causes) lives here and is returned only to
// the student and the case advisor.

const mongoose = require("mongoose");

// What the student says is getting in the way (UC-7). Academic only.
const CHECK_IN_CATEGORIES = [
    "understanding_material",
    "study_habits",
    "time_management",
    "too_many_hours",
    "exam_preparation",
    "language",
    "unsure_about_major",
    "other"
];

// What the advisor concludes after meeting the student (UC-17). Academic only.
const ROOT_CAUSES = ["language", "study_skills", "course_load", "schedule", "choice_of_major", "other_academic"];

const supportCaseSchema = new mongoose.Schema(
    {
        student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
        advisor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        status: { type: String, enum: ["open", "closed"], default: "open" },
        source: { type: String, enum: ["ai_warning", "advisor_referral", "admin_assignment", "student_request"], required: true },
        offer: { type: mongoose.Schema.Types.ObjectId, ref: "SupportOffer", default: null },
        appointmentRevision: { type: Number, default: 0 },
        planOrder: [{ type: mongoose.Schema.Types.ObjectId, ref: "SupportPlanItem" }],
        planOrderRevision: { type: Number, default: 0 },

        checkIn: {
            categories: [{ type: String, enum: CHECK_IN_CATEGORIES }],
            note: { type: String, maxlength: 1000, default: "" },
            updatedAt: { type: Date, default: null }
        },

        rootCauses: [{ type: String, enum: ROOT_CAUSES }],
        rootCauseHistory: [
            {
                causes: [{ type: String, enum: ROOT_CAUSES }],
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

supportCaseSchema.index({ student: 1 }, { unique: true, partialFilterExpression: { status: "open" } });
supportCaseSchema.index({ advisor: 1, status: 1 });

const SupportCase = mongoose.model("SupportCase", supportCaseSchema);
SupportCase.CHECK_IN_CATEGORIES = CHECK_IN_CATEGORIES;
SupportCase.ROOT_CAUSES = ROOT_CAUSES;

module.exports = SupportCase;
