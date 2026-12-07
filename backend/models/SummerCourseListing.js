const mongoose = require('mongoose');
const schema = new mongoose.Schema({
    period: { type: mongoose.Schema.Types.ObjectId, ref: 'SummerRequestPeriod', required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    included: { type: Boolean, default: false },
    proposal: {
        start: Date, end: Date, fee: { type: Number, min: 0 }, currency: String,
        sessions: [{ _id: false, day: String, startTime: String, endTime: String }]
    },
    decision: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending' },
    rejectionReason: String,
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, decidedAt: Date,
    decisionSnapshot: mongoose.Schema.Types.Mixed,
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering', default: null }
}, { timestamps: true, autoCreate: false, autoIndex: false });
schema.index({ period: 1, course: 1 }, { unique: true });
module.exports = mongoose.model('SummerCourseListing', schema);
