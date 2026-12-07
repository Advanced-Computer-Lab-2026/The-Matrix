// The application questions for one job type, edited by administrators and coordinators.
const mongoose = require("mongoose");
const { QUESTION_TYPES, PREFILL_SOURCES } = require("../services/jobQuestions");

const questionSchema = new mongoose.Schema(
    {
        id: { type: String, required: true },
        label: { type: String, required: true, trim: true, maxlength: 200 },
        type: { type: String, enum: QUESTION_TYPES, required: true },
        required: { type: Boolean, default: true },
        help: { type: String, default: "", maxlength: 300 },
        options: { type: [String], default: [] },
        min: { type: Number, default: null },
        max: { type: Number, default: null },
        prefill: { type: String, enum: [...PREFILL_SOURCES, null], default: null }
    },
    { _id: false }
);

const jobQuestionSetSchema = new mongoose.Schema(
    {
        jobType: { type: String, enum: ["junior_ta", "event_usher"], required: true, unique: true },
        questions: { type: [questionSchema], default: [] },
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
    },
    { timestamps: true }
);

module.exports = mongoose.model("JobQuestionSet", jobQuestionSetSchema);
