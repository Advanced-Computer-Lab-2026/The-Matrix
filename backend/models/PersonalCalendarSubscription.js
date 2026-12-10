const mongoose = require("mongoose");

module.exports = mongoose.model("PersonalCalendarSubscription", new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    digest: { type: String, required: true, unique: true, select: false },
    officeHours: { type: Boolean, default: false }
}, { timestamps: true }));
