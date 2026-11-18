const mongoose = require('mongoose');

const schema = new mongoose.Schema({
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    streakStart: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    recipient: { type: String, required: true },
    status: { type: String, enum: ['Pending', 'Sending', 'Sent'], default: 'Pending' },
    lockedUntil: { type: Date, default: null },
    attempts: { type: Number, default: 0, min: 0 },
    sentAt: { type: Date, default: null },
    lastError: { type: String, default: '' }
}, { timestamps: true });
schema.index({ student: 1, streakStart: 1 }, { unique: true });
module.exports = mongoose.model('ProbationWarning', schema);
