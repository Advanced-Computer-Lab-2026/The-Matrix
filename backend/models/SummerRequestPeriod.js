const mongoose = require('mongoose');
const schema = new mongoose.Schema({
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true, unique: true },
    status: { type: String, enum: ['DRAFT', 'REQUESTS_OPEN', 'REQUESTS_CLOSED', 'CONFIRMATION_OPEN', 'UNDER_REVIEW', 'FINALIZED'], default: 'DRAFT' },
    requestsOpen: Date, requestsClose: Date, confirmationOpen: Date, confirmationClose: Date,
    // No university policy is inferred. Publication requires an authoritative reference.
    policy: {
        reference: String,
        goodStandingHours: Number, probationHours: Number,
        participation: { type: String, enum: ['both_student_types', 'advising_only'] },
        curriculum: { type: String, enum: ['existing_progression', 'major_requirements'] },
        prerequisites: { type: String, enum: ['completed_only', 'conditional_current'] }
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    revision: { type: Number, default: 0 },
    // A persisted QA audience remains enforced even outside the QA launcher.
    qaAudience: {
        students: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
        coordinators: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }]
    },
    reviewSnapshot: mongoose.Schema.Types.Mixed,
    finalSnapshot: mongoose.Schema.Types.Mixed,
    publishedAt: Date, finalizedAt: Date
}, { timestamps: true, autoCreate: false, autoIndex: false });
module.exports = mongoose.model('SummerRequestPeriod', schema);
