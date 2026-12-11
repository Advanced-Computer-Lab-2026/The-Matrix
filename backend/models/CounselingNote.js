// Back on Track (UC-11): private session notes. Only the author can read them,
// so a student's new counselor never sees an earlier counselor's notes.

const mongoose = require("mongoose");

const counselingNoteSchema = new mongoose.Schema(
    {
        session: { type: mongoose.Schema.Types.ObjectId, ref: "CounselingSession", required: true },
        supportCase: { type: mongoose.Schema.Types.ObjectId, ref: "SupportCase", required: true },
        author: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        text: { type: String, required: true, trim: true, maxlength: 5000 }
    },
    { timestamps: true }
);

counselingNoteSchema.index({ session: 1, author: 1 }, { unique: true });

module.exports = mongoose.model("CounselingNote", counselingNoteSchema);
