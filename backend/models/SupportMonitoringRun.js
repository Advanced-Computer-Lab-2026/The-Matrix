const mongoose = require("mongoose");

const schema = new mongoose.Schema({
    status: { type: String, enum: ["preview", "running", "completed", "failed"], required: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    startedBy: String,
    expiresAt: Date,
    startedAt: Date,
    finishedAt: Date,
    leaseUntil: Date,
    candidates: { type: [{ _id: false, student: mongoose.Schema.Types.ObjectId, termKey: String, action: String }], select: false },
    preview: mongoose.Schema.Types.Mixed,
    progress: mongoose.Schema.Types.Mixed,
    summary: mongoose.Schema.Types.Mixed,
    error: String
}, { timestamps: true });

schema.index({ status: 1 }, { unique: true, partialFilterExpression: { status: "running" } });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ startedAt: -1 });

module.exports = mongoose.model("SupportMonitoringRun", schema);
