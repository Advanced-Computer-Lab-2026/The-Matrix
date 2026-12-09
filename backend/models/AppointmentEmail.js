const mongoose = require('mongoose');
const schema = new mongoose.Schema({
    appointment: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisingAppointment', required: true },
    kind: { type: String, enum: ['booking', 'cancellation', 'reminder'], required: true },
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    to: { type: String, required: true },
    subject: { type: String, required: true },
    text: { type: String, required: true },
    dueAt: { type: Date, required: true },
    status: { type: String, enum: ['Pending', 'Sending', 'Sent', 'Failed', 'Skipped'], default: 'Pending' },
    attempts: { type: Number, default: 0 },
    claimedAt: Date,
    sentAt: Date,
    lastError: String,
}, { timestamps: true });
schema.index({ appointment: 1, kind: 1, recipient: 1 }, { unique: true });
schema.index({ status: 1, dueAt: 1 });
module.exports = mongoose.model('AppointmentEmail', schema);
