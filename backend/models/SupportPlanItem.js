// Back on Track (UC-12, UC-13): one item in a student's support plan, either from
// the catalog or a custom goal written by the advisor.

const mongoose = require("mongoose");

const supportPlanItemSchema = new mongoose.Schema(
    {
        supportCase: { type: mongoose.Schema.Types.ObjectId, ref: "SupportCase", required: true },
        student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
        resource: { type: mongoose.Schema.Types.ObjectId, ref: "SupportResource", default: null },
        // Copied from the resource when added, so the plan still reads well if it is removed later.
        title: { type: String, required: true, trim: true, maxlength: 160 },
        schedule: { type: String, default: "", trim: true, maxlength: 120 },
        location: { type: String, default: "", trim: true, maxlength: 120 },
        goal: { type: String, default: "", trim: true, maxlength: 300 },
        deadline: { type: String, default: null },
        status: { type: String, enum: ["not_started", "in_progress", "done"], default: "not_started" },
        progressUpdatedAt: { type: Date, default: null },
        addedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
    },
    { timestamps: true }
);

supportPlanItemSchema.index({ supportCase: 1, createdAt: 1 });

module.exports = mongoose.model("SupportPlanItem", supportPlanItemSchema);
