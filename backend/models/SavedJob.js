const mongoose = require("mongoose");

const schema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    job: { type: mongoose.Schema.Types.ObjectId, ref: "JobPosting", required: true }
}, { timestamps: true });
schema.index({ user: 1, job: 1 }, { unique: true });
schema.index({ job: 1 });

module.exports = mongoose.model("SavedJob", schema);
