// Isolated, synthetic data only. Never loads .env or sends real email.
const test = require('node:test');
const assert = require('node:assert/strict');

test('Advising appointments on an isolated MongoDB replica set', {
    skip: process.env.MATRIX_APPOINTMENTS_DB_TEST !== '1', timeout: 900000,
}, async t => {
    const { MongoMemoryReplSet } = require('mongodb-memory-server');
    const mongoose = require('mongoose');
    const express = require('express');
    const jwt = require('jsonwebtoken');
    const { randomUUID } = require('node:crypto');
    const path = require('node:path');
    const User = require('../models/User');
    const Student = require('../models/Student');
    const Calendar = require('../models/AdvisingCalendar');
    const Appointment = require('../models/AdvisingAppointment');
    const Email = require('../models/AppointmentEmail');
    const Notification = require('../models/Notification');
    const router = require('../routes/appointmentRoutes');
    const jobs = require('../services/appointmentJobs');
    const service = require('../services/appointments');
    const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { downloadDir: path.resolve(__dirname, '../../.cache/mongodb') } });
    const oldSecret = process.env.JWT_SECRET, oldZone = process.env.UNIVERSITY_TIMEZONE;
    process.env.JWT_SECRET = randomUUID(); process.env.UNIVERSITY_TIMEZONE = 'Africa/Cairo';
    let server, users;
    const hours = { day: 1, startDate: '2090-01-02', endDate: '2090-01-02', startTime: '09:00', endTime: '10:00', duration: 20, location: 'C3.201' };
    try {
        await mongoose.connect(repl.getUri(), { dbName: `appointments_${randomUUID().replaceAll('-', '')}` });
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
        const app = express(); app.use(express.json()); app.use('/api/advising-appointments', router);
        server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
        const base = `http://127.0.0.1:${server.address().port}/api/advising-appointments`;
        async function api(who, method, suffix = '', body) {
            const headers = { 'Content-Type': 'application/json' };
            if (who) headers.Authorization = `Bearer ${jwt.sign({ id: users[who]._id, jti: randomUUID() }, process.env.JWT_SECRET)}`;
            const response = await fetch(base + suffix, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
            return { status: response.status, ...(await response.json()) };
        }
        async function fixture() {
            for (const model of Object.values(mongoose.models)) await model.deleteMany({});
            users = {};
            for (const [name, role] of Object.entries({ advisor: 'advisor', other: 'advisor', student: 'advising_student', second: 'normal_student', outside: 'advising_student', none: 'advising_student', admin: 'administrator', coordinator: 'coordinator' })) {
                users[name] = await User.create({ fullName: `Test ${name}`, email: `${name}@example.invalid`, password: 'unused-synthetic', role,
                    isInAdvisingSystem: role === 'advisor' });
            }
            let counter = 10000;
            for (const name of ['student', 'second', 'outside', 'none']) {
                await Student.create({ user: users[name]._id, studentId: `99-${++counter}`, studentType: name === 'second' ? 'normal' : 'advising',
                    major: 'CSEN', currentSemester: 3, studyGroup: 1, gpa: 2, academicStanding: 'Good Academic Standing',
                    workflowStatus: name === 'second' ? 'Schedule Assigned' : 'Not Started',
                    assignedAdvisor: name === 'none' ? null : users[name === 'outside' ? 'other' : 'advisor']._id });
            }
            const added = await api('advisor', 'POST', '/office-hours', hours);
            assert.equal(added.status, 201, JSON.stringify(added));
            const available = await api('student', 'GET', '/availability?from=2090-01-02&to=2090-01-02');
            assert.equal(available.status, 200);
            return { hourId: added.officeHourId, slots: available.slots };
        }
        const book = slot => api('student', 'POST', '', { slotId: slot._id, reason: 'Discuss my course choices' });

        await t.test('student cancellation and atomic rescheduling enforce ownership and preserve the original on failure', async () => {
            const { slots } = await fixture();
            const original = (await book(slots[0])).appointment;
            assert.equal((await api('outside', 'POST', `/${original._id}/reschedule`, { slotId: slots[1]._id, reason: 'Other time' })).status, 409);
            assert.equal((await Appointment.findById(original._id)).status, 'Confirmed');
            const occupied = await api('second', 'POST', '', { slotId: slots[1]._id, reason: 'Other student' });
            assert.equal(occupied.status, 201);
            assert.equal((await api('student', 'POST', `/${original._id}/reschedule`, { slotId: slots[1]._id, reason: 'Try occupied' })).status, 409);
            assert.equal((await Appointment.findById(original._id)).status, 'Confirmed');
            const moved = await api('student', 'POST', `/${original._id}/reschedule`, { slotId: slots[2]._id, reason: 'Graduation planning' });
            assert.equal(moved.status, 200, JSON.stringify(moved));
            assert.equal((await Appointment.findById(original._id)).status, 'Cancelled');
            assert.equal(moved.appointment.reason, 'Graduation planning');
            assert.equal((await api('outside', 'POST', `/${moved.appointment._id}/cancel`, { reason: 'Not mine' })).status, 409);
            assert.equal((await api('student', 'POST', `/${moved.appointment._id}/cancel`, { reason: 'No longer needed' })).status, 200);
        });

        await t.test('lecture, tutorial and lab conflicts are explained in availability and rejected on confirmation', async () => {
            const { slots } = await fixture();
            const Schedule = require('../models/Schedule');
            const Term = require('../models/AcademicTerm');
            const Course = require('../models/Course');
            const Offering = require('../models/CourseOffering');
            const termId = new mongoose.Types.ObjectId(), courseId = new mongoose.Types.ObjectId(), offeringId = new mongoose.Types.ObjectId();
            const student = await Student.findOne({ user: users.student._id });
            await Term.collection.insertOne({ _id: termId, isActive: true, teachingStart: new Date('2090-01-01'), teachingEnd: new Date('2090-02-01') });
            await Course.collection.insertOne({ _id: courseId, code: 'TEST101' });
            const lessons = ['lecture','tutorial','lab'].map((type, i) => ({ _id: new mongoose.Types.ObjectId(), type, day: 'Monday', startTime: ['09:00','09:20','09:40'][i], endTime: ['09:20','09:40','10:00'][i] }));
            await Offering.collection.insertOne({ _id: offeringId, slots: lessons });
            await Schedule.collection.insertOne({ student: student._id, term: termId, status: 'Processed', courses: [{ course: courseId, offering: offeringId, selectedSlots: lessons.map(row => row._id) }] });
            const available = await api('student', 'GET', '/availability?from=2090-01-02&to=2090-01-02');
            for (let i=0;i<3;i++) {
                assert.match(available.slots[i].conflicts.join(), new RegExp(lessons[i].type));
                assert.equal((await book(slots[i])).status, 409);
            }
            assert.equal(await Appointment.countDocuments(), 0);
        });

        await t.test('date and slot exceptions restrict booking and keep confirmed meetings across regeneration', async () => {
            const { hourId, slots } = await fixture();
            const path = '/exceptions/' + hours.startDate;
            assert.equal((await api('student','PUT',path)).status,403);
            assert.equal((await api('advisor','PUT','/exceptions/2090-02-31')).status,400);
            assert.equal((await api('advisor','PATCH','/slots/'+slots[0]._id,{blocked:true})).status,200);
            assert.equal((await api('student','POST','',{slotId:slots[0]._id,reason:'Planning'})).status,409);
            assert.equal((await api('advisor','PATCH','/slots/'+slots[0]._id,{blocked:false})).status,200);
            const booking=await api('student','POST','',{slotId:slots[0]._id,reason:'Planning'});
            assert.equal(booking.status,201);
            assert.equal((await api('advisor','PUT',path)).status,200);
            assert.equal((await api('student','POST','',{slotId:slots[1]._id,reason:'Planning'})).status,409);
            assert.equal((await api('advisor','PUT','/office-hours/'+hourId,hours)).status,200);
            const query='/availability?from='+hours.startDate+'&to='+hours.endDate;
            assert.equal((await api('student','GET',query)).slots.length,0);
            assert.equal((await api('advisor','GET','/'+booking.appointment._id)).appointment.status,'Confirmed');
            assert.equal((await api('advisor','DELETE',path)).status,200);
            assert.equal((await api('student','GET',query)).slots.length,2);
        });
        await t.test('roles, assignment and ownership are enforced by the actual HTTP middleware', async () => {
            const { hourId, slots } = await fixture();
            assert.equal((await api(null, 'GET')).status, 401);
            for (const who of ['admin', 'coordinator']) assert.equal((await api(who, 'GET')).status, 403);
            for (const who of ['student', 'second']) {
                assert.equal((await api(who, 'POST', '/office-hours', hours)).status, 403);
                assert.equal((await api(who, 'DELETE', `/office-hours/${hourId}`)).status, 403);
            }
            assert.equal((await api('other', 'PUT', `/office-hours/${hourId}`, hours)).status, 404);
            assert.equal((await api('none', 'GET', '/availability')).status, 409);
            assert.equal((await api('outside', 'POST', '', { slotId: slots[0]._id, reason: 'test' })).status, 409);
            assert.equal((await api('advisor', 'POST', '', { slotId: slots[0]._id, reason: 'test' })).status, 403);
            const booked = await book(slots[0]);
            assert.equal(booked.status, 201);
            assert.equal((await api('outside', 'GET', `/${booked.appointment._id}`)).status, 404);
            assert.equal((await api('other', 'GET', `/${booked.appointment._id}`)).status, 404);
            assert.equal((await api('student', 'GET', `/${booked.appointment._id}`)).status, 200);
            assert.equal((await api('second', 'POST', '', { slotId: slots[1]._id, reason: 'Normal student meeting' })).status, 201);
        });
        await t.test('overlapping weekly entries and invalid time/reason/ID inputs are rejected', async () => {
            const { slots } = await fixture();
            assert.equal((await api('advisor', 'POST', '/office-hours', { ...hours, startTime: '09:20' })).status, 409);
            assert.equal((await api('advisor', 'POST', '/office-hours', { ...hours, duration: 17 })).status, 400);
            assert.equal((await api('advisor', 'POST', '/office-hours', { ...hours, startDate: '2090-02-30' })).status, 400);
            assert.equal((await api('student', 'POST', '', { slotId: slots[0]._id, reason: '   ' })).status, 400);
            assert.equal((await api('student', 'POST', '', { slotId: 'invalid', reason: 'meeting' })).status, 400);
            assert.equal((await api('advisor', 'GET', '?date=invalid')).status, 400);
            assert.equal((await api('advisor', 'GET', '?status=Unknown')).status, 400);
            assert.equal(await Appointment.countDocuments(), 0);
        });
        await t.test('two simultaneous students can create only one confirmed booking', async () => {
            const { slots } = await fixture();
            const outcomes = await Promise.all(['student', 'second'].map(who => api(who, 'POST', '', { slotId: slots[0]._id, reason: `Meeting for ${who}` })));
            assert.deepEqual(outcomes.map(result => result.status).sort(), [201, 409]);
            assert.equal(await Appointment.countDocuments({ status: 'Confirmed' }), 1);
            assert.equal(await Email.countDocuments({ kind: 'booking' }), 2);
            assert.equal(await Notification.countDocuments(), 2);
            const available = await api('student', 'GET', '/availability?from=2090-01-02&to=2090-01-02');
            assert.equal(available.slots.length, 2);
            assert.equal(available.advisor.fullName, 'Test advisor');
        });
        await t.test('changing or removing office hours preserves booked times, locations and history', async () => {
            const { hourId, slots } = await fixture();
            const booked = await book(slots[0]);
            const original = booked.appointment;
            assert.equal((await api('advisor', 'PATCH', `/slots/${slots[0]._id}`, { date: '2090-01-02', startTime: '12:00', endTime: '12:20' })).status, 409);
            assert.equal((await api('advisor', 'DELETE', `/slots/${slots[0]._id}`)).status, 409);
            const edited = await api('advisor', 'PUT', `/office-hours/${hourId}`, { ...hours, startTime: '09:00', endTime: '11:00', location: 'New office' });
            assert.equal(edited.status, 200, JSON.stringify(edited));
            const afterEdit = await Appointment.findById(original._id).lean();
            assert.equal(afterEdit.startsAt.toISOString(), original.startsAt);
            assert.equal(afterEdit.location, 'C3.201');
            assert.equal((await api('advisor', 'DELETE', `/office-hours/${hourId}`)).status, 200);
            assert.equal(await Appointment.countDocuments({ status: 'Confirmed' }), 1);
            const remaining = await api('student', 'GET', '/availability?from=2090-01-02&to=2090-01-02');
            assert.equal(remaining.slots.length, 0);
            assert.equal((await api('advisor', 'GET')).appointments.length, 1);
        });
        await t.test('unbooked slots can be edited and removed; overlap changes are blocked', async () => {
            const { slots } = await fixture();
            const route = `/slots/${slots[0]._id}`;
            assert.equal((await api('advisor', 'PATCH', route, { date: '2090-01-02', startTime: '09:30', endTime: '09:50' })).status, 409);
            assert.equal((await api('advisor', 'PATCH', route, { date: '2090-01-02', startTime: '12:00', endTime: '12:30', location: 'Library' })).status, 200);
            const booked = await book(slots[0]);
            assert.equal(booked.appointment.duration, 30);
            assert.equal(booked.appointment.location, 'Library');
            assert.equal((await api('advisor', 'DELETE', `/slots/${slots[1]._id}`)).status, 200);
            assert.equal((await book(slots[1])).status, 409);
        });
        await t.test('simultaneous office-hour edits and bookings cannot lose a confirmed meeting', async () => {
            const { hourId, slots } = await fixture();
            const [booking, removal] = await Promise.all([book(slots[0]), api('advisor', 'DELETE', `/office-hours/${hourId}`)]);
            assert.equal(removal.status, 200);
            assert.ok([201, 409].includes(booking.status));
            assert.equal(await Appointment.countDocuments(), booking.status === 201 ? 1 : 0);
            if (booking.status === 201) assert.equal((await api('student', 'GET')).appointments[0].status, 'Confirmed');
        });
        await t.test('cancellation requires a reason, sends the student an event and frees a current slot', async () => {
            const { slots } = await fixture();
            const { appointment } = await book(slots[0]);
            const route = `/${appointment._id}/cancel`;
            assert.equal((await api('advisor', 'POST', route, { reason: ' ' })).status, 400);
            assert.equal((await api('other', 'POST', route, { reason: 'No' })).status, 409);
            assert.equal((await api('outside', 'POST', route, { reason: 'No' })).status, 409);
            const cancelled = await api('advisor', 'POST', route, { reason: 'Department meeting' });
            assert.equal(cancelled.status, 200);
            assert.equal(cancelled.appointment.status, 'Cancelled');
            assert.equal(cancelled.appointment.cancellationReason, 'Department meeting');
            const notification = await Notification.findOne({ type: 'advising_appointment_cancelled' }).lean();
            assert.equal(String(notification.recipient), String(users.student._id));
            assert.match(notification.message, /Department meeting/);
            const email = await Email.findOne({ kind: 'cancellation' }).lean();
            assert.match(email.text, /Department meeting/);
            assert.match(email.text, /book another available appointment/);
            assert.equal(await Email.countDocuments({ kind: 'reminder', status: 'Skipped' }), 2);
            assert.equal((await book(slots[0])).status, 201);
            const history = await api('student', 'GET', '?status=Cancelled&date=2090-01-02');
            assert.equal(history.appointments.length, 1);
            assert.equal(history.appointments[0].cancellationReason, 'Department meeting');
        });
        await t.test('email failure keeps the booking and successful messages/reminders are not duplicated', async () => {
            const { slots } = await fixture();
            const { appointment } = await book(slots[0]);
            const now = new Date(appointment.createdAt);
            const failing = await jobs.deliverEmails({ now: new Date(+now + 1000), mailer: async () => { throw Object.assign(new Error('synthetic SMTP failure'), { code: 'EAUTH' }); } });
            assert.equal(failing.failed, 2);
            assert.equal((await Appointment.findById(appointment._id)).status, 'Confirmed');
            const sent = [];
            const mailer = async message => { sent.push(message); };
            const retryAt = new Date(+now + 61000);
            await Promise.all([jobs.deliverEmails({ now: retryAt, mailer }), jobs.deliverEmails({ now: retryAt, mailer })]);
            assert.equal(sent.length, 2);
            assert.ok(sent.every(message => /confirmed/.test(message.subject) && /C3.201/.test(message.text) && /Test advisor/.test(message.text) && /Test student/.test(message.text)));
            const due = new Date(+new Date(appointment.startsAt) - 86400000);
            await jobs.deliverEmails({ now: new Date(+due - 1), mailer });
            assert.equal(sent.length, 2);
            await Promise.all([jobs.deliverEmails({ now: due, mailer }), jobs.deliverEmails({ now: due, mailer })]);
            assert.equal(sent.length, 4);
            await jobs.deliverEmails({ now: new Date(+due + 60000), mailer });
            assert.equal(sent.length, 4);
        });
        await t.test('cancelled meetings never send reminders and start/end times cannot be booked in the past', async () => {
            const { slots } = await fixture();
            const { appointment } = await book(slots[0]);
            await api('advisor', 'POST', `/${appointment._id}/cancel`, { reason: 'Unavailable' });
            const sent = [];
            await jobs.deliverEmails({ now: new Date(+new Date(appointment.startsAt) - 86400000), mailer: async email => sent.push(email) });
            assert.equal(sent.length, 1);
            assert.match(sent[0].subject, /cancelled/);
            await Calendar.updateOne({ _id: users.advisor._id }, { $set: { 'slots.1.startsAt': new Date(Date.now() - 60000), 'slots.1.endsAt': new Date(Date.now() + 60000) } });
            assert.equal((await book(slots[1])).status, 409);
        });
        await t.test('completion runs at the first minute after the end and catches overdue meetings after restart', async () => {
            const { slots } = await fixture();
            const first = (await book(slots[0])).appointment;
            const second = (await book(slots[1])).appointment;
            await api('advisor', 'POST', `/${second._id}/cancel`, { reason: 'Unavailable' });
            assert.equal(await jobs.completeAppointments(new Date(+new Date(first.endsAt) + 59000)), 0);
            assert.equal(await jobs.completeAppointments(new Date(first.completeAt)), 1);
            assert.equal((await Appointment.findById(first._id)).status, 'Completed');
            assert.equal((await Appointment.findById(second._id)).status, 'Cancelled');
            const third = (await book(slots[2])).appointment;
            const later = new Date(+new Date(third.endsAt) + 86400000);
            assert.equal((await jobs.runAppointmentJobs({ now: later, mailer: async () => {} })).completed, 1);
            assert.equal((await jobs.runAppointmentJobs({ now: later, mailer: async () => {} })).completed, 0);
            assert.equal((await service.list(users.advisor, { status: 'Completed' })).appointments.length, 2);
        });
        await t.test('a changed advisor blocks old slots and deactivated accounts cannot book', async () => {
            const { slots } = await fixture();
            await Student.updateOne({ user: users.student._id }, { $set: { assignedAdvisor: users.other._id } });
            assert.equal((await book(slots[0])).status, 409);
            await User.updateOne({ _id: users.second._id }, { $set: { enrollmentStatus: 'inactive' } });
            assert.equal((await api('second', 'POST', '', { slotId: slots[0]._id, reason: 'Meeting' })).status, 403);
        });
        await t.test('ambiguous SMTP outcomes retain the claim so another worker cannot duplicate a reminder', async () => {
            const { slots } = await fixture();
            const { appointment } = await book(slots[0]);
            // Booking messages are irrelevant to this reminder-only crash case.
            await Email.updateMany({ kind: 'booking' }, { $set: { status: 'Sent' } });
            const now = new Date(+new Date(appointment.startsAt) - 86400000);
            let attempts = 0;
            await jobs.deliverEmails({ now, mailer: async () => { attempts++; throw Object.assign(new Error('Ambiguous SMTP timeout'), { code: 'ETIMEDOUT' }); } });
            assert.equal(attempts, 2);
            assert.equal(await Email.countDocuments({ kind: 'reminder', status: 'Sending' }), 2);
            await jobs.deliverEmails({ now: new Date(+now + 60000), mailer: async () => { attempts++; } });
            assert.equal(attempts, 2);
        });
        await t.test('actual server startup catches overdue confirmed meetings without a browser', async () => {
            const { slots } = await fixture();
            const confirmed = (await book(slots[0])).appointment;
            const cancelled = (await book(slots[1])).appointment;
            await api('advisor', 'POST', `/${cancelled._id}/cancel`, { reason: 'Unavailable' });
            const endsAt = new Date(Date.now() - 120000);
            await Appointment.updateMany({}, { $set: { startsAt: new Date(+endsAt - 1200000), endsAt, completeAt: new Date(+endsAt + 60000) } });
            // No live email leaves this test process or the startup child.
            await Email.deleteMany({});
            const { spawn } = require('node:child_process');
            const child = spawn(process.execPath, ['server.js'], {
                cwd: path.resolve(__dirname, '..'), windowsHide: true,
                env: { ...process.env, MONGO_URI: repl.getUri(mongoose.connection.name), PORT: '0',
                    SCHEDULED_JOBS_DISABLED: 'false', APPLICATION_PROTECTED_TESTING: 'false', SUMMER_REQUESTS_ENABLED: 'false' },
                stdio: ['ignore', 'pipe', 'pipe'],
            });
            let output = '';
            child.stdout.on('data', chunk => { output += chunk; });
            child.stderr.on('data', chunk => { output += chunk; });
            try {
                let completed = false;
                for (let i = 0; i < 80; i++) {
                    if (child.exitCode !== null) throw new Error(`Isolated startup failed: ${output}`);
                    if ((await Appointment.findById(confirmed._id)).status === 'Completed') { completed = true; break; }
                    await new Promise(resolve => setTimeout(resolve, 100));
                }
                assert.ok(completed, `Startup worker did not complete the overdue appointment: ${output}`);
                assert.equal((await Appointment.findById(cancelled._id)).status, 'Cancelled');
                assert.match(output, /MongoDB connected successfully/);
            } finally {
                child.kill();
                await new Promise(resolve => child.once('exit', resolve));
            }
        });
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await mongoose.disconnect(); await repl.stop();
        if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret;
        if (oldZone === undefined) delete process.env.UNIVERSITY_TIMEZONE; else process.env.UNIVERSITY_TIMEZONE = oldZone;
    }
});
