// Isolated requirement-75 fixture. Never overwrites an existing schedule or offering.
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
const User = require('../models/User');
const Student = require('../models/Student');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const Schedule = require('../models/Schedule');

async function main() {
    const uri = process.env.MONGO_URI;
    const match = uri && uri.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)(?:\?|$)/);
    const database = match && match[1];
    if (database !== 'matrix_member5_test') throw new Error('This fixture only runs against matrix_member5_test');
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
    const session = await mongoose.startSession();
    try {
        await session.withTransaction(async () => {
            const student = await Student.findOne({ studentId: '61-10001' }).session(session);
            const advisor = await User.findOne({ email: 'ahmed.hassan@guc.edu.eg', role: 'advisor' }).session(session);
            const term = await AcademicTerm.findOne({ isActive: true }).session(session);
            if (!student || !advisor || !term) throw new Error('Finish the base seed first');
            const existing = await Schedule.findOne({ student: student._id, term: term._id }).session(session);
            if (existing) {
                console.log('An existing schedule was preserved; no fixture changes were made.');
                return;
            }
            const course = await Course.findOne({ majors: student.major, recommendedSemester: student.currentSemester, offeringSeasons: term.season }).session(session);
            if (!course) throw new Error('No matching seeded course');
            if (await CourseOffering.exists({ course: course._id, term: term._id }).session(session)) throw new Error('An offering already exists; stopped without overwriting it');
            const slots = [];
            for (const [type, day] of [['lecture', 'Sunday'], ['tutorial', 'Monday'], ['lab', 'Tuesday']]) {
                for (const group of [1, 2]) slots.push({
                    type, groupNumber: String(group), day,
                    startTime: group === 1 ? '08:15' : '10:00',
                    endTime: group === 1 ? '09:45' : '11:30',
                    room: type === 'lecture' ? require('../../shared/campusRooms.json').lecture.halls[group - 1]
                        : `${type === 'tutorial' ? 'C2' : 'D3'}.10${group}`,
                    maximumCapacity: group === 1 ? 20 : 1,
                    assignedStudentCount: group === 1 ? 1 : 0
                });
            }
            const [offering] = await CourseOffering.create([{
                course: course._id, term: term._id,
                instructors: [{ name: 'Member 5 Test Instructor', email: 'member5.test@guc.edu.eg' }],
                eligibleMajors: [student.major], eligibleSemesters: [student.currentSemester],
                isPublished: true, slots
            }], { session });
            await Schedule.create([{
                student: student._id, term: term._id, scheduleType: 'advising', status: 'Draft',
                courses: [{ course: course._id, offering: offering._id,
                    selectedSlots: offering.slots.filter(s => s.groupNumber === '1').map(s => s._id) }],
                selectedCreditHours: course.creditHours, allowedCreditHours: course.creditHours,
                createdBy: advisor._id
            }], { session });
            console.log(`Fixture created: student 61-10001, course ${course.code}, six slots. Group 1 has 19 seats remaining; group 2 has 1.`);
        });
    } finally { await session.endSession(); }
}
main().catch(e => { console.error('Fixture failed:', e.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
