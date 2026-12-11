// Back on Track (UC-3): the support catalog — real help the university offers,
// which counselors add to a student's plan.

const mongoose = require("mongoose");

const RESOURCE_TYPES = ["tutoring", "peer_study_group", "english_support", "office_hours", "workshop"];

const supportResourceSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true, maxlength: 120 },
        type: { type: String, enum: RESOURCE_TYPES, required: true },
        schedule: { type: String, required: true, trim: true, maxlength: 120 },
        location: { type: String, required: true, trim: true, maxlength: 120 },
        // Removed resources stay in existing plans marked "No longer offered".
        isActive: { type: Boolean, default: true }
    },
    { timestamps: true }
);

const SupportResource = mongoose.model("SupportResource", supportResourceSchema);
SupportResource.RESOURCE_TYPES = RESOURCE_TYPES;

module.exports = SupportResource;
