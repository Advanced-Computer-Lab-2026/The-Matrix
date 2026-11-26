// Run from backend with node seed/financialRecordCases.js.
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
const User = require('../models/User');
const Student = require('../models/Student');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const Request = require('../models/ExtraHoursRequest');
const Record = require('../models/FinancialRecord');
const Wallet = require('../models/WalletTransaction');
const { prepareExtraHours } = require('../services/extraHoursPolicy');
const { nextInstallment } = require('../services/settlementPolicy');
const { listFinancialRecords, getFinancialRecordDetails } = require('../controllers/extraHoursPaymentController');

const studentId = '99-00800';
const email = 'financial.records.00800@example.invalid';
const references = ['QA-800-PAID', 'QA-800-DEFERRED', 'QA-800-REFUNDED'];

async function seed(session) {
    const existing = await Student.findOne({ studentId }).session(session);
    if (existing) {
        assert.ok(await User.exists({ _id: existing.user, email }).session(session), 'Student ID already belongs to another account');
        return false; // Preserve any actions the tester already performed.
    }
    const term = await AcademicTerm.findOne({ season: 'Winter', academicYear: '2026/2027' }).session(session);
    const advisor = await User.findOne({ role: 'advisor', enrollmentStatus: 'active' }).session(session);
    const staff = await User.findOne({ role: 'coordinator', enrollmentStatus: 'active' }).session(session);
    assert.ok(term && advisor && staff, 'Missing winter term or staff');
    const courses = await Course.find({ majors: 'CSEN', creditHours: 1, offeringSeasons: 'Winter' }).sort({ code: 1 }).limit(2).session(session);
    while (courses.length < 2) {
        const number = courses.length + 1;
        const [course] = await Course.create([{ code: 'QA800' + number, name: 'Financial QA practicum ' + number,
            creditHours: 1, courseType: 'elective', majors: ['CSEN'], offeringSeasons: ['Winter'], recommendedSemester: 7 }], { session });
        courses.push(course);
        console.log('Fixture course:', course.code);
    }
    const [user] = await User.create([{ fullName: 'Financial Records Test Student', email, role: 'advising_student',
        password: await bcrypt.hash(randomBytes(32).toString('hex'), 10), isInAdvisingSystem: true }], { session });
    const [student] = await Student.create([{ user: user._id, studentId, studentType: 'advising', major: 'CSEN',
        currentSemester: 7, studyGroup: 1, gpa: 2, academicStanding: 'Good Academic Standing', assignedAdvisor: advisor._id,
        advisorHistory: [{ advisor: advisor._id }], advisingReasons: ['transfer'], workflowStatus: 'Not Started',
        walletBalance: 4200 }], { session });
    for (const [i, status] of ['Paid', 'Deferred', 'Refunded'].entries()) {
        const deferred = status === 'Deferred';
        const refunded = status === 'Refunded';
        const at = new Date(Date.now() - (4 - i) * 60000);
        const later = new Date(at.getTime() + 30000);
        const course = courses[deferred ? 1 : 0];
        const reason = 'Test refund for cancelled extra hours';
        const pricing = prepareExtraHours({ student, catalogue: courses, records: [], inputCourses: [{ course: course._id }] });
        assert.equal(pricing.totalCost, 800);
        const [request] = await Request.insertMany([{ ...pricing, student: student._id, advisor: advisor._id, term: term._id,
            submittedAt: at, decidedAt: at, decidedBy: staff._id, requestStatus: refunded ? 'Cancelled' : 'Approved',
            settlementOption: deferred ? 'Next Installment' : 'Pay Now', settlementStatus: deferred ? 'Deferred to Next Installment' : status,
            statusHistory: [{ status: 'Pending', changedBy: advisor._id, changedAt: at }, { status: 'Approved', changedBy: staff._id, changedAt: at },
                ...(refunded ? [{ status: 'Cancelled', changedBy: staff._id, changedAt: later, note: reason }] : [])] }], { session });
        const [record] = await Record.insertMany([{ student: student._id, extraHoursRequest: request._id, amount: 800, status,
            createdAt: at, settlementOption: deferred ? 'deferred' : 'wallet',
            ...(deferred ? { deferredChargeReference: references[i], confirmedAt: at, installment: nextInstallment(term) }
                : { transactionReference: references[i], paidAt: at }),
            ...(refunded ? { refundedAt: later, reversalHistory: [{ type: 'refund', reason, amount: 800, performedBy: staff._id, createdAt: later }] } : {}) }], { session });
        if (!deferred) {
            const link = { student: student._id, relatedExtraHoursRequest: request._id, relatedFinancialRecord: record._id, amount: 800 };
            await Wallet.insertMany([{ ...link, type: 'debit', reason: 'payment', balanceAfter: refunded ? 3400 : 4200, createdAt: at },
                ...(refunded ? [{ ...link, type: 'credit', reason: 'refund', balanceAfter: 4200, createdAt: later }] : [])], { session });
        }
    }
    return true;
}

async function main() {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
    const created = await mongoose.connection.transaction(seed);
    const read = async (handler, input) => {
        let result;
        await handler({ user: { role: 'coordinator' }, ...input }, { json(data) { result = data; }, status(code) { throw Error('Financial records returned ' + code); } });
        return result;
    };
    const { records } = await read(listFinancialRecords, { query: { search: studentId } });
    for (const ref of references) {
        const row = records.find(item => (item.transactionRef || item.deferredChargeRef) === ref);
        assert.ok(row, 'Missing ' + ref);
        const { record } = await read(getFinancialRecordDetails, { params: { recordId: String(row.id) } });
        assert.equal(record.amount, 800);
        if (created) {
            const refunded = ref === references[2];
            assert.equal(record.canCancelRequest, !refunded);
            assert.equal(record.canReverse, false);
            assert.equal(record.reversalHistory.length, refunded ? 1 : 0);
        }
        console.log(studentId, ref, record.status, record.amount, 'history:', record.reversalHistory.length);
    }
}
main().catch(error => { console.error(error.name + ': ' + error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, '[database]')); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
