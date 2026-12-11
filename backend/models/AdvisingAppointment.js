const mongoose = require('mongoose');
const schema = new mongoose.Schema({
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    studentUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    supportCase: { type: mongoose.Schema.Types.ObjectId, ref: 'SupportCase', default: null },
    slotId: { type: mongoose.Schema.Types.ObjectId, required: true },
    officeHourId: { type: mongoose.Schema.Types.ObjectId, required: true },
    advisorName: { type: String, required: true },
    studentName: { type: String, required: true },
    studentId: { type: String, required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    completeAt: { type: Date, required: true },
    duration: { type: Number, required: true },
    timeZone: { type: String, required: true },
    location: { type: String, default: '' },
    reason: { type: String, required: true, trim: true, maxlength: 2000 },
    status: { type: String, enum: ['Confirmed', 'Cancelled', 'Completed'], default: 'Confirmed' },
    cancellationReason: { type: String, default: '', maxlength: 2000 },
    cancelledAt: Date,
    completedAt: Date,
}, { timestamps: true });
schema.index({ advisor: 1, startsAt: 1 }, { unique: true, partialFilterExpression: { status: 'Confirmed' } });
schema.index({ studentUser: 1, startsAt: -1 });
schema.index({ status: 1, completeAt: 1 });
module.exports = mongoose.model('AdvisingAppointment', schema);
