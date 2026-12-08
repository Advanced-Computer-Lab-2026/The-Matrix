// Back on Track: a 30-minute counseling slot (UC-8). A free slot has no student;
// a student books it (UC-9) and either side can cancel it (UC-10).

const mongoose = require("mongoose");

const SESSION_MINUTES = 30;

const counselingSessionSchema = new mongoose.Schema(
    {
        counselor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        start: { type: Date, required: true },
        end: { type: Date, required: true },
        place: { type: String, required: true, trim: true, maxlength: 120 },
        student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", default: null },
        supportCase: { type: mongoose.Schema.Types.ObjectId, ref: "SupportCase", default: null },
        status: {
            type: String,
            enum: ["available", "booked", "completed", "missed", "removed"],
            default: "available"
        },
        bookedAt: { type: Date, default: null },
        cancelledAt: { type: Date, default: null },
        cancelledBy: { type: String, enum: ["student", "counselor", null], default: null }
    },
    { timestamps: true }
);

counselingSessionSchema.index({ counselor: 1, start: 1 });
// A student can hold only one booked session at a time.
counselingSessionSchema.index({ student: 1 }, { unique: true, partialFilterExpression: { status: "booked" } });

const CounselingSession = mongoose.model("CounselingSession", counselingSessionSchema);
CounselingSession.SESSION_MINUTES = SESSION_MINUTES;

module.exports = CounselingSession;
