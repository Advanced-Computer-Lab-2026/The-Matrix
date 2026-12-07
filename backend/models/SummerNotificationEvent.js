const mongoose = require('mongoose');
const schema = new mongoose.Schema({
    key: { type: String, required: true, unique: true },
    period: { type: mongoose.Schema.Types.ObjectId, ref: 'SummerRequestPeriod', required: true },
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: String, message: String, deliveredAt: Date
}, { timestamps: true, autoCreate: false, autoIndex: false });
schema.index({ deliveredAt: 1, createdAt: 1 });
module.exports = mongoose.model('SummerNotificationEvent', schema);
