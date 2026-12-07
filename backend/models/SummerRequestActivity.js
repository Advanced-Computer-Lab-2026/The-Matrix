const mongoose = require('mongoose');
const schema = new mongoose.Schema({
    period: { type: mongoose.Schema.Types.ObjectId, ref: 'SummerRequestPeriod', required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student' },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'SummerCourseListing' },
    action: { type: String, required: true }, details: mongoose.Schema.Types.Mixed,
    at: { type: Date, required: true }
}, { versionKey: false, autoCreate: false, autoIndex: false });
schema.index({ period: 1, at: -1 });
module.exports = mongoose.model('SummerRequestActivity', schema);
