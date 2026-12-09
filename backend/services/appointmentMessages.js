const AppointmentEmail = require('../models/AppointmentEmail');
const Notification = require('../models/Notification');
const User = require('../models/User');

function meetingText(appointment) {
    const format = value => new Date(value).toLocaleString('en-GB', {
        timeZone: appointment.timeZone, dateStyle: 'full', timeStyle: 'short',
    });
    return `Student: ${appointment.studentName} (${appointment.studentId})\nAdvisor: ${appointment.advisorName}`
        + `\nStarts: ${format(appointment.startsAt)}\nEnds: ${format(appointment.endsAt)}`
        + `\nTimezone: ${appointment.timeZone}\nDuration: ${appointment.duration} minutes`
        + (appointment.location ? `\nLocation: ${appointment.location}` : '')
        + `\nMeeting reason: ${appointment.reason}`;
}

// This outbox is saved in the same transaction as the appointment. SMTP work
// happens after commit; mail failure can never undo a booking or cancellation.
async function queueMessages(appointment, kind, session, now = new Date()) {
    const users = await User.find({ _id: { $in: [appointment.studentUser, appointment.advisor] } })
        .select('email').session(session).lean();
    const recipients = kind === 'cancellation' ? users.filter(user => String(user._id) === String(appointment.studentUser)) : users;
    const heading = kind === 'booking' ? 'Advising appointment confirmed'
        : kind === 'cancellation' ? 'Advising appointment cancelled' : 'Advising appointment reminder';
    const message = kind === 'booking' ? 'Your advising appointment is booked and confirmed. No approval is required.'
        : kind === 'cancellation' ? `Your advisor cancelled this appointment.\nCancellation reason: ${appointment.cancellationReason}\nYou can book another available appointment.`
            : 'Reminder for your upcoming confirmed advising appointment (scheduled 24 hours before the meeting).';
    const dueAt = kind === 'reminder' ? new Date(+appointment.startsAt - 86400000) : now;
    if (kind === 'reminder' && dueAt < now) return;
    if (recipients.length) await AppointmentEmail.insertMany(recipients.map(user => ({
        appointment: appointment._id, kind, recipient: user._id, to: user.email,
        subject: heading, text: `${message}\n\n${meetingText(appointment)}`, dueAt,
    })), { session });
    if (kind !== 'reminder') await Notification.insertMany(recipients.map(user => ({
        recipient: user._id, type: `advising_appointment_${kind === 'booking' ? 'confirmed' : 'cancelled'}`,
        title: heading, message: `${message}\n\n${meetingText(appointment)}`,
        relatedEntityType: 'AdvisingAppointment', relatedEntityId: appointment._id,
        dedupeKey: `appointment:${appointment._id}:${kind}:${user._id}`,
    })), { session });
}
module.exports = { meetingText, queueMessages };
