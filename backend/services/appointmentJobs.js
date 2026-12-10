const Appointment = require('../models/AdvisingAppointment');
const Email = require('../models/AppointmentEmail');
const sendEmail = require('../utils/sendEmail');
const MINUTE = 60000;

async function completeAppointments(now = new Date()) {
    const result = await Appointment.updateMany({ status: 'Confirmed', completeAt: { $lte: now } },
        { $set: { status: 'Completed', completedAt: now } });
    return result.modifiedCount;
}

async function deliverEmails({ now = new Date(), mailer = sendEmail, limit = 100 } = {}) {
    const result = { sent: 0, failed: 0, skipped: 0 };
    for (let i = 0; i < limit; i++) {
        // Atomic claim plus a unique event/recipient index prevents two workers
        // from sending the same email. Sent messages are never retried.
        const email = await Email.findOneAndUpdate({ status: { $in: ['Pending', 'Failed'] }, dueAt: { $lte: now }, attempts: { $lt: 3 } },
            { $set: { status: 'Sending', claimedAt: now }, $inc: { attempts: 1 } }, { returnDocument: 'after', sort: { dueAt: 1 } });
        if (!email) break;
        const appointment = await Appointment.findById(email.appointment).select('status startsAt').lean();
        const obsolete = !appointment || (email.kind !== 'cancellation' && appointment.status === 'Cancelled')
            || (email.kind === 'reminder' && (appointment.status !== 'Confirmed' || appointment.startsAt <= now));
        if (obsolete) {
            await Email.updateOne({ _id: email._id }, { $set: { status: 'Skipped' } });
            result.skipped++;
            continue;
        }
        try {
            await mailer({ to: email.to, subject: email.subject, text: email.text });
        } catch (error) {
            // Retry only a definitive rejection, never an ambiguous timeout
            // after SMTP may already have accepted the message.
            const rejected = ['EMAIL_NOT_CONFIGURED', 'EAUTH', 'EENVELOPE', 'EDNS', 'ECONNECTION'].includes(error.code)
                || (error.responseCode >= 400 && error.responseCode <= 599);
            await Email.updateOne({ _id: email._id }, { $set: { status: rejected ? 'Failed' : 'Sending',
                lastError: error.code || 'EMAIL_DELIVERY_UNKNOWN', dueAt: new Date(+now + MINUTE) } });
            console.error('Appointment email delivery failed:', error.code || 'EMAIL_DELIVERY_FAILED');
            result.failed++;
            continue;
        }
        // If the process dies after SMTP accepts a message, leave its claim in
        // Sending rather than risk a duplicate by automatically reclaiming it.
        await Email.updateOne({ _id: email._id }, { $set: { status: 'Sent', sentAt: now, lastError: null } });
        result.sent++;
    }
    return result;
}
async function runAppointmentJobs(options = {}) {
    const now = options.now || new Date();
    const completed = await completeAppointments(now);
    const emails = await deliverEmails({ ...options, now });
    return { completed, ...emails };
}
let timer;
let running = false;
function startAppointmentJobs() {
    if (timer || process.env.SCHEDULED_JOBS_DISABLED === 'true') return;
    const tick = async () => {
        // Slow SMTP must not delay the next minute's completion pass.
        try { await completeAppointments(); }
        catch (error) { console.error('Appointment completion failed:', error.message); }
        if (!running) {
            running = true;
            try { await deliverEmails(); }
            catch (error) { console.error('Appointment email job failed:', error.message); }
            finally { running = false; }
        }
    };
    // Catch up immediately after restart, then run at each wall-clock minute.
    void tick();
    const schedule = () => {
        timer = setTimeout(() => { schedule(); void tick(); }, MINUTE - Date.now() % MINUTE);
        timer.unref();
    };
    schedule();
}
module.exports = { completeAppointments, deliverEmails, runAppointmentJobs, startAppointmentJobs };
