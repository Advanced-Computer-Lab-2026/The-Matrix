// A student's application to a job, with their answers and the staff decision.
//   Pending              submitted, waiting for review
//   Interview scheduled  invited to an interview at a set date, time and place
//   Rejected             not selected
//   Withdrawn            withdrawn by the student (they may apply again before the deadline)
const mongoose = require("mongoose");

const APPLICATION_STATUSES = ["Pending", "Under review", "Interview scheduled", "Accepted", "Rejected", "Withdrawn"];
const ACTIVE_STATUSES = ["Pending", "Under review", "Interview scheduled"];

const answerSchema = new mongoose.Schema(
    {
        questionId: { type: String, required: true },
        // A copy of the question's wording when the student answered it.
        label: { type: String, required: true },
        type: { type: String, required: true },
        value: { type: mongoose.Schema.Types.Mixed, required: true }
    },
    { _id: false }
);

const jobApplicationSchema = new mongoose.Schema(
    {
        job: { type: mongoose.Schema.Types.ObjectId, ref: "JobPosting", required: true },
        student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        answers: { type: [answerSchema], default: [] },
        status: { type: String, enum: APPLICATION_STATUSES, default: "Pending" },
        submittedAt: { type: Date, default: Date.now },
        interview: {
            at: { type: Date, default: null },
            endsAt: { type: Date },
            location: { type: String, trim: true, maxlength: 200, default: "" },
            response: { type: String, enum: ["pending", "confirmed", "reschedule_requested"], default: "pending" },
            responseNote: { type: String, trim: true, maxlength: 1000 }
        },
        history: { type: [new mongoose.Schema({
            label: { type: String, required: true },
            at: { type: Date, required: true },
            note: { type: String, trim: true, maxlength: 1000 }
        }, { _id: false })], default: [] },
        decisionNote: { type: String, trim: true, maxlength: 1000, default: "" },
        decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        decidedAt: { type: Date, default: null }
    },
    { timestamps: true, optimisticConcurrency: true }
);

// One application per student per job.
jobApplicationSchema.index({ job: 1, user: 1 }, { unique: true });
jobApplicationSchema.index({ user: 1, status: 1, submittedAt: -1 });

module.exports = mongoose.model("JobApplication", jobApplicationSchema);
module.exports.APPLICATION_STATUSES = APPLICATION_STATUSES;
module.exports.ACTIVE_STATUSES = ACTIVE_STATUSES;
