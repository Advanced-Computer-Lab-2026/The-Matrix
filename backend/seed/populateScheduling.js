// Populate scheduling for existing students and catalogue courses only.
// Default: read-only plan. Writes require --apply --database=test.
const path = require('node:path');
const fs = require('node:fs');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const Schedule = require('../models/Schedule');
const { collectAdvisingIssues } = require('../services/advisingValidation');
const copyData = value => {
    if (value instanceof mongoose.Types.ObjectId) return value;
    if (value instanceof Date) return new Date(value);
    if (Array.isArray(value)) return value.map(copyData);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copyData(v)]));
    return value;
};
const key = value => String(value?._id || value);
const major = value => ({ met: 'CSEN', csen: 'CSEN', dmet: 'DMET' }[String(value).toLowerCase()] || value);
const mins = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const time = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
const overlaps = (a, b) => a.day === b.day && mins(a.startTime) < mins(b.endTime) && mins(b.startTime) < mins(a.endTime);
const intersects = (a, b) => a.some(value => b.includes(value));
const standardHours = s => {
    const normal = s.currentSemester >= 8 ? 24 : s.currentSemester === 7 ? 28 : s.currentSemester >= 5 ? 30 : 34;
    return s.academicStanding === 'Probation' || s.gpa >= 3.7 ? Math.ceil(normal * .75) : normal;
};
async function main() {
    if (!process.argv.includes('--database=test')) throw new Error('Specify --database=test for the existing main project database');
    await mongoose.connect(process.env.MONGO_URI, { dbName: 'test', serverSelectionTimeoutMS: 10000 });
    const db = mongoose.connection;
    const names = ['students', 'courses', 'academicrecords', 'academicterms', 'courseofferings', 'schedules', 'mandatoryremovalrequests', 'extrahoursrequests'];
    const data = {};
    for (const name of names) data[name] = await db.collection(name).find().toArray();
    const users = await db.collection('users').find({}, { projection: { fullName: 1, email: 1, role: 1 } }).toArray();
    const term = data.academicterms.find(t => t.isActive);
    if (!term) throw new Error('No active academic term');
    const originalCourses = [];
    for (const course of data.courses) {
        const values = [...new Set((course.majors || []).map(major))];
        const semesters = Object.fromEntries(Object.entries(course.recommendedSemestersByMajor || {}).map(([k, v]) => [major(k), v]));
        if (JSON.stringify(values) !== JSON.stringify(course.majors) || JSON.stringify(semesters) !== JSON.stringify(course.recommendedSemestersByMajor || {})) {
            originalCourses.push(copyData(course)); course.majors = values;
            if (Object.keys(semesters).length) course.recommendedSemestersByMajor = semesters;
        }
    }
    const catalogue = new Map(data.courses.map(c => [key(c), c]));
    const activeOfferings = data.courseofferings.filter(o => key(o.term) === key(term));
    const originalOfferings = new Map();
    const plans = [];
    const termRank = t => Number(String(t?.academicYear).slice(0, 4)) * 10 + ({ Winter: 0, Spring: 1, Summer: 2 }[t?.season] || 0);
    for (const student of data.students.filter(s => s.studentType === 'advising')) {
        if (data.schedules.some(s => key(s.student) === key(student) && key(s.term) === key(term))) continue;
        const records = data.academicrecords.filter(r => key(r.student) === key(student) && termRank(data.academicterms.find(t => key(t) === key(r.term))) <= termRank(term));
        const completed = new Set(records.filter(r => r.status === 'completed').map(r => key(r.course)));
        const waived = new Set(data.mandatoryremovalrequests.filter(r => key(r.student) === key(student) && r.status === 'Approved').map(r => key(r.course)));
        const mandatory = new Set(records.filter(r => ['failed', 'unattended'].includes(r.status) && !completed.has(key(r.course)) && !waived.has(key(r.course))).map(r => key(r.course)));
        const current = records.filter(r => r.status === 'current' && key(r.term) === key(term)).map(r => key(r.course));
        const candidates = [...new Set([...mandatory, ...current])];
        let hours = 0;
        const chosen = [];
        for (const id of candidates) {
            const course = catalogue.get(id);
            if (!course || /^(DEMO|TEST)/.test(course.code) || completed.has(id) ||
                !course.majors.includes(student.major) || !course.offeringSeasons.includes(term.season) ||
                (course.recommendedSemestersByMajor?.[student.major] || course.recommendedSemester || 1) > student.currentSemester ||
                course.prerequisites.some(p => !completed.has(key(p))) || hours + course.creditHours > standardHours(student)) continue;
            let offering = activeOfferings.find(o => key(o.course) === id);
            // Existing unpublished drafts remain unpublished and are not scheduled.
            if (offering && !offering.isPublished) continue;
            if (!offering) {
                const source = data.courseofferings.find(o => key(o.course) === id);
                offering = { _id: new mongoose.Types.ObjectId(), course: course._id, term: term._id,
                    instructors: source?.instructors || [], eligibleMajors: [], eligibleSemesters: [], isPublished: true, slots: [], isNew: true };
                activeOfferings.push(offering);
            } else if (!offering.isNew && !originalOfferings.has(id)) originalOfferings.set(id, copyData(offering));
            offering.eligibleMajors = [...new Set([...offering.eligibleMajors.map(major), student.major])];
            offering.eligibleSemesters = [...new Set([...offering.eligibleSemesters.map(Number), student.currentSemester])];
            chosen.push({ course, offering, mandatory: mandatory.has(id) }); hours += course.creditHours;
        }
        plans.push({ student, records, chosen });
    }
    const days = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
    const rooms = [...new Set(data.courseofferings.flatMap(o => o.slots.map(s => s.room)).filter(Boolean))];
    if (!rooms.length) throw new Error('No existing room references are available');
    for (const offering of activeOfferings.filter(o => o.isNew)) {
        const course = catalogue.get(key(offering.course));
        for (const groupNumber of ['1', '2']) for (const type of ['lecture', 'tutorial', 'lab']) {
            let chosen;
            search: for (const day of days) for (const period of require('../services/teachingPeriods').TEACHING_PERIODS) {
                for (const room of type === 'lecture' ? require('../../shared/campusRooms.json').lecture.halls : rooms) {
                    const candidate = { _id: new mongoose.Types.ObjectId(), type, groupNumber, day,
                        startTime: period.start, endTime: period.end, room, maximumCapacity: 40, assignedStudentCount: 0 };
                    const conflict = activeOfferings.some(other => other.slots.some(slot => overlaps(candidate, slot) &&
                        (String(slot.room).trim().toLowerCase() === String(room).trim().toLowerCase() ||
                        (key(other) === key(offering) ? slot.groupNumber === groupNumber :
                            intersects(offering.eligibleMajors, other.eligibleMajors) && intersects(offering.eligibleSemesters, other.eligibleSemesters)))));
                    if (!conflict) { chosen = candidate; break search; }
                }
            }
            if (!chosen) throw new Error(`Unable to place ${course.code} ${type} group ${groupNumber} without conflicts`);
            offering.slots.push(chosen);
        }
    }
    const results = [];
    for (const plan of plans) {
        const sessions = [], courses = [];
        for (const item of plan.chosen) {
            const selectedSlots = [];
            for (const type of [...new Set(item.offering.slots.map(s => s.type))]) {
                const groups = [...new Set(item.offering.slots.filter(s => s.type === type).map(s => s.groupNumber))];
                for (const group of groups) {
                    const candidate = item.offering.slots.filter(s => s.type === type && s.groupNumber === group);
                    if (candidate.every(s => s.assignedStudentCount < s.maximumCapacity && !sessions.some(other => overlaps(s, other)))) {
                        for (const slot of candidate) { slot.assignedStudentCount++; selectedSlots.push(slot._id); sessions.push(slot); }
                        break;
                    }
                }
            }
            courses.push({ course: item.course._id, offering: item.offering._id, selectedSlots, mandatory: item.mandatory, extraHours: false });
        }
        const schedule = new Schedule({ student: plan.student._id, term: term._id, scheduleType: 'advising', courses,
            status: 'Draft', createdBy: plan.student.assignedAdvisor, allowedCreditHours: standardHours(plan.student),
            selectedCreditHours: plan.chosen.reduce((sum, item) => sum + item.course.creditHours, 0) });
        await schedule.validate();
        const populated = { ...schedule.toObject(), courses: courses.map(item => ({ ...item, course: catalogue.get(key(item.course)), offering: activeOfferings.find(o => key(o) === key(item.offering)) })) };
        const validation = collectAdvisingIssues({ schedule: populated, student: plan.student, term,
            records: plan.records.map(r => ({ ...r, term: data.academicterms.find(t => key(t) === key(r.term)) })), courses: data.courses,
            removals: data.mandatoryremovalrequests.filter(r => key(r.student) === key(plan.student)), extraRequests: data.extrahoursrequests.filter(r => key(r.student) === key(plan.student) && key(r.term) === key(term)) });
        const name = users.find(u => key(u) === key(plan.student.user))?.fullName;
        console.log(JSON.stringify({ studentId: plan.student.studentId, name, courses: plan.chosen.map(c => c.course.code), hours: schedule.selectedCreditHours, validationIssues: validation.issues.map(i => i.message) }));
        results.push(schedule);
    }
    const newOfferings = activeOfferings.filter(o => o.isNew);
    console.log(`Plan: ${results.length} new drafts; ${newOfferings.length} new offerings; ${originalCourses.length} legacy major-label normalizations. Existing schedules remain unchanged.`);
    if (!process.argv.includes('--apply')) return;
    const backup = { createdAt: new Date(), database: 'test', term, courses: originalCourses,
        offerings: [...originalOfferings.values()], newOfferingIds: newOfferings.map(o => o._id), newScheduleIds: results.map(s => s._id),
        existingSchedules: data.schedules, studentIds: data.students.map(s => s._id), academicRecordCount: data.academicrecords.length };
    const backupPath = path.join(__dirname, '..', '..', '..', 'matrix-main-scheduling-backup.json');
    if (fs.existsSync(backupPath)) throw new Error('A population backup already exists; review it before rerunning --apply');
    fs.writeFileSync(backupPath, JSON.stringify(backup, null, 2), { flag: 'wx', mode: 0o600 });
    const session = await mongoose.startSession();
    try {
        await session.withTransaction(async () => {
            for (const old of originalCourses) {
                const fixed = catalogue.get(key(old));
                const changed = await db.collection('courses').updateOne({ _id: old._id, majors: old.majors }, { $set: { majors: fixed.majors,
                    ...(fixed.recommendedSemestersByMajor ? { recommendedSemestersByMajor: fixed.recommendedSemestersByMajor } : {}) } }, { session });
                if (changed.matchedCount !== 1) throw new Error('Course metadata changed during planning; rerun the plan');
            }
            for (const offering of activeOfferings) {
                if (!offering.isNew && !originalOfferings.has(key(offering.course))) continue;
                const { isNew, ...values } = offering;
                if (isNew) await CourseOffering.create([values], { session });
                else {
                    const before = originalOfferings.get(key(offering.course));
                    const changed = await db.collection('courseofferings').updateOne({ _id: offering._id, slots: before.slots,
                        eligibleMajors: before.eligibleMajors, eligibleSemesters: before.eligibleSemesters }, { $set: {
                    eligibleMajors: values.eligibleMajors, eligibleSemesters: values.eligibleSemesters, slots: values.slots
                } }, { session });
                    if (changed.matchedCount !== 1) throw new Error('Offering seats or eligibility changed during planning; rerun the plan');
                }
            }
            for (const schedule of results) {
                if (await Schedule.exists({ student: schedule.student, term: schedule.term }).session(session)) throw new Error('A schedule was created during planning; rerun the plan');
                await schedule.save({ session });
            }
            if (process.argv.includes('--extend-deadline')) await db.collection('academicterms').updateOne({ _id: term._id }, {
                $set: { advisingDeadline: new Date('2026-11-15T23:59:59+02:00'), updatedAt: new Date() }
            }, { session });
        });
        console.log('Main database population committed. Backup saved outside the repository.');
    } finally { await session.endSession(); }
}
main().catch(error => { console.error('Population failed:', error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
