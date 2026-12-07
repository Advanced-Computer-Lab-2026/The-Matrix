const mongoose = require('mongoose');
// Feature-local lock: no changes to Student or existing advising state.
const schema = new mongoose.Schema({
    period: { type: mongoose.Schema.Types.ObjectId, ref: 'SummerRequestPeriod', required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    revision: { type: Number, default: 0 }
}, { timestamps: true, autoCreate: false, autoIndex: false });
schema.index({ period: 1, student: 1 }, { unique: true });
module.exports = mongoose.model('SummerRequestAccount', schema);
