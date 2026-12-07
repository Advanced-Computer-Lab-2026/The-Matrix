const mongoose = require('mongoose');
const schema = new mongoose.Schema({
    period: { type: mongoose.Schema.Types.ObjectId, ref: 'SummerRequestPeriod', required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'SummerCourseListing', required: true },
    status: { type: String, enum: ['Requested', 'Withdrawn', 'Confirmed', 'Declined'], required: true },
    preference: { type: Number, min: 1, default: null },
    intentAt: { type: Date, required: true }, firstSubmittedAt: { type: Date, required: true },
    confirmedAt: Date, eligibility: mongoose.Schema.Types.Mixed
}, { timestamps: true, autoCreate: false, autoIndex: false });
schema.index({ period: 1, student: 1, course: 1 }, { unique: true });
schema.index({ period: 1, student: 1, preference: 1 }, {
    unique: true, partialFilterExpression: { preference: { $type: 'number' } }
});
schema.index({ period: 1, listing: 1, status: 1 });
module.exports = mongoose.model('SummerCourseRequest', schema);
