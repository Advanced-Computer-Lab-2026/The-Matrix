const mongoose = require('mongoose');
const Period = require('../models/SummerRequestPeriod');
const Request = require('../models/SummerCourseRequest');
const Student = require('../models/Student');
const User = require('../models/User');
const Event = require('../models/SummerNotificationEvent');
const Notification = require('../models/Notification');
const { notifyUsers } = require('./notify');
const { reminderWindow } = require('./scheduledJobs');
const { id } = require('./summerRequestPolicy');
const qa = require('./summerQa');
// The existing notification service deliberately swallows delivery failures.
// Keep each event pending until its durable dedupe key is observed in Notification.
async function dispatch() {
    let delivered = 0;
    const config = qa.config();
    for (const event of await Event.find({ deliveredAt: null, ...(config ? { period: config.periodId } : {}) }).sort({ createdAt: 1 }).limit(500).lean()) {
        const period = await Period.findById(event.period).lean();
        if (!period || !qa.recipients(period, [event.recipient]).length) continue;
        await notifyUsers([event.recipient], { type: 'summer_request_event', title: event.title, message: event.message,
            relatedEntityType: 'SummerRequestPeriod', relatedEntityId: event.period, dedupeKey: `summer:${event.key}` });
        if (await Notification.exists({ dedupeKey: `summer:${event.key}:${event.recipient}` })) {
            await Event.updateOne({ _id: event._id, deliveredAt: null }, { $set: { deliveredAt: new Date() } }); delivered++;
        }
    }
    return delivered;
}
async function runSummerNotifications({ now = new Date() } = {}) {
    if (process.env.SUMMER_REQUESTS_ENABLED !== 'true' || mongoose.connection.readyState !== 1) return { disabled: true };
    const config = qa.config();
    for (const period of await Period.find({ status: { $in: ['REQUESTS_OPEN', 'CONFIRMATION_OPEN'] }, ...(config ? { _id: config.periodId } : {}) }).lean()) {
        const confirmation = period.status === 'CONFIRMATION_OPEN';
        const deadline = new Date(confirmation ? period.confirmationClose : period.requestsClose);
        const window = reminderWindow(deadline, now);
        if (!window || now < new Date(confirmation ? period.confirmationOpen : period.requestsOpen)) continue;
        let recipients;
        if (confirmation) {
            const students = await Request.distinct('student', { period: period._id, status: { $in: ['Requested', 'Confirmed'] } });
            recipients = (await Student.find({ _id: { $in: students } }).select('user').lean()).map(s => id(s.user));
        } else recipients = (await User.find({ enrollmentStatus: 'active', role: { $in: ['normal_student', 'advising_student'] } }).select('_id').lean()).map(id);
        for (const recipient of new Set(qa.recipients(period, recipients))) {
            const key = `${period._id}:reminder:${confirmation ? 'confirmation' : 'requests'}:${deadline.toISOString()}:${window}:${recipient}`;
            try { await Event.updateOne({ key }, { $setOnInsert: { period: period._id, recipient, title: 'Summer request deadline reminder',
                message: `${confirmation ? 'Confirmation' : 'Submission'} closes ${new Date(deadline.getTime() - 1).toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo' })} (Cairo).` } }, { upsert: true }); }
            catch (error) { if (error.code !== 11000) throw error; }
        }
    }
    return { delivered: await dispatch() };
}
module.exports = { runSummerNotifications, dispatch };
