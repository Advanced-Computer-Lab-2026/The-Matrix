const mongoose = require('mongoose');
const hourSchema = new mongoose.Schema({
    day: { type: Number, required: true, min: 0, max: 6 },
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    duration: { type: Number, required: true },
    location: { type: String, default: '' },
    timeZone: { type: String, required: true },
});
const slotSchema = new mongoose.Schema({
    officeHourId: { type: mongoose.Schema.Types.ObjectId, required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    duration: { type: Number, required: true },
    location: { type: String, default: '' },
    timeZone: { type: String, required: true },
    blocked: { type: Boolean, default: false },
    bookable: { type: Boolean, default: true },
});
// One calendar per advisor. Every booking and availability mutation writes this
// document in its transaction, serializing competing requests across processes.
module.exports = mongoose.model('AdvisingCalendar', new mongoose.Schema({
    _id: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    revision: { type: Number, default: 0 },
    blockedDates: { type: [String], default: [] },
    hours: { type: [hourSchema], default: [] },
    slots: { type: [slotSchema], default: [] },
}, { timestamps: true }));
