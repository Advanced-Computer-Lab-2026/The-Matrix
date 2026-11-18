const mongoose = require('mongoose');

const schema = new mongoose.Schema({
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    gpa: { type: Number, min: 0, required: true },
    academicStanding: { type: String, enum: ['Good Academic Standing', 'Probation'], required: true },
    source: { type: String, enum: ['observed_profile', 'historical_import'], default: 'observed_profile' },
    observedAt: { type: Date, default: Date.now, required: true }
}, { timestamps: true });
schema.index({ student: 1, term: 1 }, { unique: true });
module.exports = mongoose.model('StudentTermStanding', schema);
