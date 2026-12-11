// Back on Track (UC-14): reasons an advisor has cleared by hand. Today only
// "transfer" is cleared this way, once the student's previous courses are
// matched to GUC courses. Kept separate so the Student model is not changed.

const mongoose = require("mongoose");

const advisingReasonClearanceSchema = new mongoose.Schema(
    {
        student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
        reason: { type: String, enum: ["transfer"], required: true },
        clearedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        clearedAt: { type: Date, default: Date.now }
    },
    { timestamps: true }
);

advisingReasonClearanceSchema.index({ student: 1, reason: 1 }, { unique: true });

module.exports = mongoose.model("AdvisingReasonClearance", advisingReasonClearanceSchema);
