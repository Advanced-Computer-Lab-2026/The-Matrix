// Back on Track (UC-11): the case advisor's private note on one advising appointment
// (from the shared Advising appointments calendar) held while the case was open.

const mongoose = require("mongoose");

const supportMeetingNoteSchema = new mongoose.Schema(
    {
        appointment: { type: mongoose.Schema.Types.ObjectId, ref: "AdvisingAppointment", required: true },
        supportCase: { type: mongoose.Schema.Types.ObjectId, ref: "SupportCase", required: true },
        author: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        attendance: { type: String, enum: ["attended", "missed"], required: true },
        text: { type: String, trim: true, maxlength: 5000, default: "" }
    },
    { timestamps: true }
);

supportMeetingNoteSchema.index({ appointment: 1, author: 1 }, { unique: true });
supportMeetingNoteSchema.index({ supportCase: 1 });

module.exports = mongoose.model("SupportMeetingNote", supportMeetingNoteSchema);
