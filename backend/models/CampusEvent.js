const mongoose = require("mongoose");

const schema = new mongoose.Schema({
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 4000 },
    organizer: { type: String, required: true, trim: true, maxlength: 120 },
    location: { type: String, trim: true, default: "", maxlength: 160 },
    meetingUrl: { type: String, default: "", maxlength: 2048 },
    registrationUrl: { type: String, default: "", maxlength: 2048 },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    audience: { type: String, enum: ["everyone", "students"], default: "everyone", required: true },
    status: { type: String, enum: ["Draft", "Published", "Cancelled", "Archived"], default: "Draft" },
    postLayout: { type: String, enum: ["poster_first", "description_first"], default: "poster_first", required: true },
    poster: {
        contentType: String,
        data: { type: Buffer, select: false },
    },
    usherJob: { type: mongoose.Schema.Types.ObjectId, ref: "JobPosting", default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true, optimisticConcurrency: true });

schema.pre("validate", function () {
    if (this.startsAt && this.endsAt && this.endsAt <= this.startsAt) {
        this.invalidate("endsAt", "The event must end after it starts.");
    }
    if (!this.location && !this.meetingUrl) {
        this.invalidate("location", "Enter a location or a meeting link.");
    }
});

schema.index({ status: 1, audience: 1, endsAt: 1 });

module.exports = mongoose.model("CampusEvent", schema);
