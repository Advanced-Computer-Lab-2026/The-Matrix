const mongoose = require('mongoose');
const Calendar = require('../models/AdvisingCalendar');
const Appointment = require('../models/AdvisingAppointment');
const AppointmentEmail = require('../models/AppointmentEmail');
const Student = require('../models/Student');
const User = require('../models/User');
const SupportCase = require('../models/SupportCase');
const { universityTimeZone, localDate, addDays, weekday } = require('./calendarEvents');
const { fail, dateOnly, wallTime, startOfDate, text, hourFields, hourIntervals, makeSlots, overlaps, completionTime, MINUTE } = require('./appointmentTimes');
const { queueMessages } = require('./appointmentMessages');
const idOf = value => String(value?._id || value);

function validId(value) {
    if (typeof value !== 'string' || !mongoose.isObjectIdOrHexString(value)) fail(400, 'Invalid appointment or availability ID.');
    return value;
}
async function ensureCalendar(advisor) {
    try { await Calendar.updateOne({ _id: advisor }, { $setOnInsert: { hours: [], slots: [], revision: 0 } }, { upsert: true }); }
    catch (error) { if (error.code !== 11000) throw error; }
}
async function locked(advisor, work) {
    await ensureCalendar(advisor);
    return mongoose.connection.transaction(async session => {
        const calendar = await Calendar.findOneAndUpdate({ _id: advisor }, { $inc: { revision: 1 } }, { returnDocument: 'after', session });
        return work(calendar, session);
    });
}
async function assignedStudent(user, session) {
    const student = await Student.findOne({ user }).session(session || null);
    if (!student) fail(404, 'No student profile was found.');
    return student;
}
async function liveAdvisor(id, session) {
    const advisor = id && await User.findOne({ _id: id, role: 'advisor', enrollmentStatus: 'active', isInAdvisingSystem: true })
        .select('fullName email').session(session || null).lean();
    if (!advisor) fail(409, 'You do not have an active assigned academic advisor.');
    return advisor;
}
// Back on Track links select the case advisor explicitly. Ordinary availability
// still prefers the student's academic advisor, with the case advisor as fallback.
async function bookingAdvisor(student, session, forSupport = false) {
    const assigned = student.assignedAdvisor && await User.exists({ _id: student.assignedAdvisor, role: 'advisor', enrollmentStatus: 'active', isInAdvisingSystem: true }).session(session || null);
    if (assigned && !forSupport) return { id: student.assignedAdvisor };
    const supportCase = await SupportCase.findOne({ student: student._id, status: 'open', advisor: { $ne: null } }).select('advisor').session(session || null).lean();
    if (supportCase) return { id: supportCase.advisor, supportCase: supportCase._id };
    if (forSupport) fail(409, 'Your Back on Track case needs an active advisor before you can book.');
    return { id: student.assignedAdvisor };
}
const futureConfirmed = (advisor, now, session) => Appointment.find({ advisor, status: 'Confirmed', endsAt: { $gt: now } }).session(session).lean();

async function studentConflicts(student, userId, session) {
    const Schedule = require('../models/Schedule');
    require('../models/Course'); require('../models/CourseOffering');
    const Term = require('../models/AcademicTerm');
    const term = await Term.findOne({ isActive: true }).session(session || null).lean();
    const schedule = term && await Schedule.findOne({ student: student._id, term: term._id, status: 'Processed' })
        .populate('courses.course', 'code').populate('courses.offering', 'slots').session(session || null).lean();
    const meetings = await Appointment.find({ studentUser: userId, status: 'Confirmed' }).session(session || null).lean();
    return slot => {
        const conflicts = meetings.filter(row => overlaps(slot, row)).map(() => 'Conflicts with a confirmed appointment');
        const date = localDate(slot.startsAt, slot.timeZone);
        if (schedule && date >= localDate(term.teachingStart, slot.timeZone) && date <= localDate(term.teachingEnd, slot.timeZone)) {
            for (const course of schedule.courses) {
                const selected = new Set(course.selectedSlots.map(String));
                for (const lesson of course.offering?.slots || []) {
                    if (!selected.has(String(lesson._id)) || ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][weekday(date)] !== lesson.day) continue;
                    if (overlaps(slot, { startsAt: wallTime(date, lesson.startTime, slot.timeZone), endsAt: wallTime(date, lesson.endTime, slot.timeZone) }))
                        conflicts.push(`${course.course?.code || 'Class'} ${lesson.type}: ${lesson.startTime}?${lesson.endTime}`);
                }
            }
        }
        return conflicts;
    };
}

async function availability(user, query = {}, now = new Date()) {
    const advisorRole = user.role === 'advisor';
    const student = advisorRole ? null : await assignedStudent(user._id);
    const advisor = await liveAdvisor(advisorRole ? user._id : (await bookingAdvisor(student, null, query.purpose === 'back-on-track')).id);
    const timeZone = universityTimeZone();
    const from = query.from ? dateOnly(query.from) : localDate(now, timeZone);
    const to = query.to ? dateOnly(query.to) : addDays(from, query.days === '366' ? 366 : 30);
    if (to < from || to > addDays(from, 366)) fail(400, 'Choose a date window of up to one year.');
    const calendar = await Calendar.findById(advisor._id).lean();
    const blockedDates = new Set(calendar?.blockedDates || []);
    const appointments = await Appointment.find({ advisor: advisor._id, status: 'Confirmed', endsAt: { $gt: now } })
        .select('startsAt endsAt').lean();
    const conflictCheck = student ? await studentConflicts(student, user._id) : () => [];
    const slots = (calendar?.slots || []).filter(slot => slot.startsAt > now && (slot.bookable || (advisorRole && appointments.some(appointment => overlaps(slot, appointment))))
        && localDate(slot.startsAt, slot.timeZone) >= from && localDate(slot.startsAt, slot.timeZone) <= to)
        .map(slot => ({ ...slot, blocked: Boolean(slot.blocked || blockedDates.has(localDate(slot.startsAt, slot.timeZone))), available: slot.bookable && !slot.blocked && !blockedDates.has(localDate(slot.startsAt, slot.timeZone)) && !appointments.some(appointment => overlaps(slot, appointment)) }))
        .filter(slot => advisorRole || query.days === '366' || slot.available).map(slot => ({ ...slot, conflicts: conflictCheck(slot) })).sort((a, b) => a.startsAt - b.startsAt);
    return { advisor: { _id: advisor._id, fullName: advisor.fullName, roleLabel: 'Academic advisor' }, timeZone, from, to,
        blockedDates: advisorRole ? [...blockedDates] : undefined,
        hours: advisorRole ? calendar?.hours || [] : undefined, slots };
}

async function saveHours(user, hourId, body, now = new Date()) {
    if (hourId) validId(hourId);
    await liveAdvisor(user._id);
    return locked(user._id, async (calendar, session) => {
        const existing = hourId && calendar.hours.id(hourId);
        if (hourId && !existing) fail(404, 'Office hours not found.');
        const hour = { ...hourFields(body, now, existing?.timeZone), _id: existing?._id || new mongoose.Types.ObjectId() };
        const intervals = hourIntervals(hour);
        for (const other of calendar.hours.filter(item => idOf(item) !== idOf(hour))) {
            if (hourIntervals(other).some(interval => intervals.some(candidate => overlaps(candidate, interval)))) {
                fail(409, 'These office hours overlap another office-hour entry.');
            }
        }
        const booked = await futureConfirmed(user._id, now, session);
        const occupied = new Set(booked.map(appointment => idOf(appointment.slotId)));
        // Existing confirmed appointments retain their original time and location.
        calendar.slots = calendar.slots.filter(slot => slot.endsAt > now && (idOf(slot.officeHourId) !== idOf(hour) || occupied.has(idOf(slot))));
        for (const slot of calendar.slots) if (idOf(slot.officeHourId) === idOf(hour)) slot.bookable = false;
        const generated = makeSlots(hour, now).filter(slot => !booked.some(appointment => overlaps(slot, appointment)));
        if (generated.some(candidate => calendar.slots.some(slot => slot.bookable && overlaps(candidate, slot)))) {
            fail(409, 'These hours overlap an individually edited slot. Move or remove that slot first.');
        }
        if (calendar.slots.length + generated.length > 5000) fail(400, 'The calendar is limited to 5,000 future slots. Shorten the date range.');
        if (existing) existing.set(hour); else calendar.hours.push(hour);
        calendar.slots.push(...generated);
        await calendar.save({ session });
        return { message: 'Office hours saved. Existing confirmed appointments were kept.', officeHourId: hour._id };
    });
}
async function removeHours(user, hourId, now = new Date()) {
    validId(hourId);
    return locked(user._id, async (calendar, session) => {
        if (!calendar.hours.id(hourId)) fail(404, 'Office hours not found.');
        const booked = await futureConfirmed(user._id, now, session);
        const occupied = new Set(booked.map(appointment => idOf(appointment.slotId)));
        calendar.hours.pull(hourId);
        calendar.slots = calendar.slots.filter(slot => slot.endsAt > now && (idOf(slot.officeHourId) !== hourId || occupied.has(idOf(slot))));
        for (const slot of calendar.slots) if (idOf(slot.officeHourId) === hourId) slot.bookable = false;
        await calendar.save({ session });
        return { message: 'Office hours removed. Existing confirmed appointments were kept.' };
    });
}
async function changeSlot(user, slotId, body, now = new Date()) {
    validId(slotId);
    return locked(user._id, async (calendar, session) => {
        const slot = calendar.slots.id(slotId);
        if (!slot || !slot.bookable || slot.startsAt <= now) fail(404, 'Future available slot not found.');
        const booked = await futureConfirmed(user._id, now, session);
        if (booked.some(appointment => overlaps(slot, appointment))) fail(409, 'A booked slot cannot be changed. Cancel the appointment with a reason first.');
        if (body === null) calendar.slots.pull(slotId);
        else if (Object.hasOwn(body, 'blocked')) {
            if (typeof body.blocked !== 'boolean') fail(400, 'Choose a valid slot status.');
            slot.blocked = body.blocked;
        } else {
            const startsAt = wallTime(body.date, body.startTime, slot.timeZone);
            const endsAt = wallTime(body.date, body.endTime, slot.timeZone);
            const duration = (+endsAt - +startsAt) / MINUTE;
            if (startsAt <= now || duration < 5 || duration > 240 || !Number.isInteger(duration)) fail(400, 'Choose a future slot lasting 5 to 240 minutes.');
            const candidate = { startsAt, endsAt };
            if (booked.some(item => overlaps(candidate, item)) || calendar.slots.some(item => idOf(item) !== slotId && item.bookable && overlaps(candidate, item))) {
                fail(409, 'The edited slot overlaps another appointment or available slot.');
            }
            slot.set({ startsAt, endsAt, duration, location: text(body.location ?? '', 'location', 200, false) });
        }
        await calendar.save({ session });
        return { message: body === null ? 'Slot removed.' : 'Slot updated.' };
    });
}
async function book(user, body, now = new Date()) {
    validId(body.slotId);
    const reason = text(body.reason, 'meeting reason');
    const student = await assignedStudent(user._id);
    if (body.rescheduleId) validId(body.rescheduleId);
    const previousBooking = body.rescheduleId && await Appointment.findOne({ _id: body.rescheduleId, studentUser: user._id }).select('supportCase').lean();
    const target = await bookingAdvisor(student, null, Boolean(previousBooking?.supportCase) || body.purpose === 'back-on-track');
    if (!target.id) fail(409, 'You do not have an assigned academic advisor.');
    return locked(target.id, async (calendar, session) => {
        const currentNow = new Date(Math.max(+now, Date.now()));
        // A write to the student also detects concurrent advisor reassignment.
        const current = await Student.findOneAndUpdate(target.supportCase ? { _id: student._id } : { _id: student._id, assignedAdvisor: calendar._id },
            { $inc: { appointmentRevision: 1 } }, { returnDocument: 'after', session });
        if (!current) fail(409, 'Your assigned advisor changed. Reload availability.');
        if (target.supportCase) {
            const currentCase = await SupportCase.updateOne({ _id: target.supportCase, status: 'open', advisor: calendar._id },
                { $inc: { appointmentRevision: 1 } }, { session });
            if (!currentCase.matchedCount) fail(409, 'Your Back on Track advisor changed. Reload availability.');
        }
        const advisor = await liveAdvisor(calendar._id, session);
        if (body.rescheduleId) {
            const previous = await Appointment.findOneAndUpdate({ _id: body.rescheduleId, studentUser: user._id, advisor: calendar._id, status: 'Confirmed', startsAt: { $gt: currentNow } },
                { $set: { status: 'Cancelled', cancellationReason: 'Rescheduled', cancelledAt: currentNow } }, { returnDocument: 'after', session });
            if (!previous) fail(409, 'Only your upcoming confirmed appointments can be rescheduled.');
            if (idOf(previous.slotId) === body.slotId) fail(400, 'Choose a different appointment time.');
            await AppointmentEmail.updateMany({ appointment: previous._id, kind: { $in: ['booking','reminder'] }, status: { $in: ['Pending','Failed'] } }, { $set: { status: 'Skipped' } }, { session });
            await queueMessages(previous, 'cancellation', session, currentNow);
        }
        const slot = calendar.slots.id(body.slotId);
        if (!slot || !slot.bookable || slot.blocked || calendar.blockedDates.includes(localDate(slot.startsAt, slot.timeZone)) || slot.startsAt <= currentNow) fail(409, 'This appointment slot is no longer available.');
        const timetableConflicts = (await studentConflicts(current, user._id, session))(slot);
        if (timetableConflicts.length) fail(409, timetableConflicts.join('; '));
        const conflicts = await Appointment.exists({ status: 'Confirmed', $or: [{ advisor: advisor._id }, { studentUser: user._id }],
            startsAt: { $lt: slot.endsAt }, endsAt: { $gt: slot.startsAt } }).session(session);
        if (conflicts) fail(409, 'This slot or your meeting time has already been booked. Please choose another.');
        const [appointment] = await Appointment.create([{
            advisor: advisor._id, student: current._id, studentUser: user._id, supportCase: target.supportCase,
            slotId: slot._id, officeHourId: slot.officeHourId, advisorName: advisor.fullName,
            studentName: user.fullName, studentId: current.studentId, startsAt: slot.startsAt, endsAt: slot.endsAt,
            completeAt: completionTime(slot.endsAt), duration: slot.duration, timeZone: slot.timeZone,
            location: slot.location, reason, status: 'Confirmed',
        }], { session });
        await queueMessages(appointment, 'booking', session, currentNow);
        await queueMessages(appointment, 'reminder', session, currentNow);
        return { appointment, message: 'Your appointment is confirmed.' };
    });
}
async function cancel(user, appointmentId, body, now = new Date()) {
    validId(appointmentId);
    const cancellationReason = text(body.reason, 'cancellation reason');
    const owned = await Appointment.findOne({ _id: appointmentId, ...ownership(user) }).lean();
    if (!owned) fail(409, 'Only your upcoming confirmed appointments can be cancelled.');
    return locked(owned.advisor, async (_calendar, session) => {
        const currentNow = new Date(Math.max(+now, Date.now()));
        const appointment = await Appointment.findOneAndUpdate({ _id: appointmentId, ...ownership(user), status: 'Confirmed', startsAt: { $gt: currentNow } },
            { $set: { status: 'Cancelled', cancellationReason, cancelledAt: currentNow } }, { returnDocument: 'after', session });
        if (!appointment) fail(409, 'Only your upcoming confirmed appointments can be cancelled.');
        await AppointmentEmail.updateMany({ appointment: appointment._id, kind: { $in: ['booking', 'reminder'] }, status: { $in: ['Pending', 'Failed'] } },
            { $set: { status: 'Skipped' } }, { session });
        await queueMessages(appointment, 'cancellation', session, currentNow);
        return { appointment, message: 'Appointment cancelled. The student has been notified.' };
    });
}
function ownership(user) { return user.role === 'advisor' ? { advisor: user._id } : { studentUser: user._id }; }
async function list(user, query = {}) {
    const filter = ownership(user);
    if (query.status) {
        if (!['Confirmed', 'Cancelled', 'Completed'].includes(query.status)) fail(400, 'Invalid appointment status.');
        filter.status = query.status;
    }
    const timeZone = universityTimeZone();
    if (query.date) {
        const date = dateOnly(query.date);
        filter.startsAt = { $gte: startOfDate(date, timeZone), $lt: startOfDate(addDays(date, 1), timeZone) };
    }
    if (query.view && !['upcoming', 'previous', 'all'].includes(query.view)) fail(400, 'Invalid appointment view.');
    if (query.view === 'upcoming') filter.endsAt = { $gt: new Date() };
    if (query.view === 'previous') filter.endsAt = { $lte: new Date() };
    const appointments = await Appointment.find(filter).sort({ startsAt: query.view === 'previous' ? -1 : 1 }).lean();
    return { appointments, timeZone };
}
async function detail(user, id) {
    validId(id);
    const appointment = await Appointment.findOne({ _id: id, ...ownership(user) }).lean();
    if (!appointment) fail(404, 'Appointment not found.');
    return { appointment };
}
async function setBlockedDate(user, value, blocked) {
    const date = dateOnly(value);
    if (date < localDate(new Date(), universityTimeZone())) fail(400, 'Choose today or a future date.');
    await liveAdvisor(user._id);
    return locked(user._id, async (calendar, session) => {
        if (blocked) calendar.blockedDates.addToSet(date);
        else calendar.blockedDates.pull(date);
        await calendar.save({ session });
        return { message: blocked ? 'Date blocked. Confirmed appointments are preserved.' : 'Date reopened.' };
    });
}
module.exports = { setBlockedDate, availability, saveHours, removeHours, changeSlot, book, cancel, list, detail };
