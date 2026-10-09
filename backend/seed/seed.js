const path = require("path");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });

const User = require("../models/User");
const Student = require("../models/Student");
const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");
const AcademicRecord = require("../models/AcademicRecord");
const users = require("./data/users");
const students = require("./data/students");
const courses = require("./data/courses");
const terms = require("./data/terms");
const wallets = require("./data/walletTransactions");
const { validateWalletData, seedWallets } = require("./helpers/walletSeeder");
const academicRecords = require("./data/academicRecords");

function unique(records, key, label) {
    const keys = records.map(key);
    if (new Set(keys).size !== keys.length) throw new Error(`Duplicate ${label} in seed data`);
}

async function prepare() {
    unique(users, u => u.email.toLowerCase(), "email");
    unique(students, s => s.studentId, "student ID");
    unique(students, s => s.userEmail.toLowerCase(), "student account");
    unique(courses, c => c.code, "course code");
    unique(terms, t => `${t.academicYear}:${t.season}`, "term");
    validateWalletData(wallets, students);
    const userDocs = new Map();
    for (const data of users) {
        const student = data.role.endsWith("_student");
        if (!data.email.endsWith(student ? "@student.guc.edu.eg" : "@guc.edu.eg")) {
            throw new Error(`Invalid email domain: ${data.email}`);
        }
        const doc = new User({ ...data, password: await bcrypt.hash(data.password, 12) });
        await doc.validate();
        userDocs.set(doc.email, doc);
    }
    const courseDocs = new Map();
    for (const { prerequisiteCodes, ...data } of courses) {
        const doc = new Course(data);
        await doc.validate();
        courseDocs.set(doc.code, doc);
    }
    for (const data of courses) {
        const doc = courseDocs.get(data.code);
        doc.prerequisites = (data.prerequisiteCodes || []).map(code => {
            if (!courseDocs.has(code) || code === data.code) throw new Error(`Invalid prerequisite ${code} for ${data.code}`);
            return courseDocs.get(code)._id;
        });
        await doc.validate();
    }
    const studentDocs = [];
    for (const { userEmail, advisorEmail, ...data } of students) {
        const user = userDocs.get(userEmail.toLowerCase());
        const advisor = advisorEmail && userDocs.get(advisorEmail.toLowerCase());
        if (!user || user.role !== `${data.studentType}_student`) throw new Error(`Invalid student account: ${userEmail}`);
        if (advisorEmail && (!advisor || advisor.role !== "advisor" || !advisor.isInAdvisingSystem)) throw new Error(`Invalid advisor: ${advisorEmail}`);
        const doc = new Student({
            ...data, user: user._id, assignedAdvisor: advisor?._id,
            advisorHistory: advisor ? [{ advisor: advisor._id }] : []
        });
        await doc.validate();
        studentDocs.push({ doc, userEmail, advisorEmail });
    }
    const termDocs = terms.map(t => new AcademicTerm(t));
    if (terms.filter(t => t.isActive).length > 1) throw new Error("Only one seeded term may be active");
    for (const doc of termDocs) {
        await doc.validate();
        if (!(doc.termStart <= doc.teachingStart && doc.teachingStart < doc.teachingEnd && doc.teachingEnd <= doc.termEnd && doc.advisingDeadline < doc.teachingStart && doc.swapDeadline <= doc.teachingEnd)) {
            throw new Error(`Invalid dates for ${doc.season}`);
        }
    }
    // Academic records must point to a seeded student, course and term.
    const studentIds = new Set(students.map(s => s.studentId));
    const termKeys = new Set(terms.map(t => `${t.academicYear}:${t.season}`));
    unique(academicRecords, r => [r.studentId, r.courseCode, r.academicYear, r.season, r.assessmentPeriod, r.attemptNumber].join("|"), "academic record");
    for (const r of academicRecords) {
        if (!studentIds.has(r.studentId)) throw new Error(`Academic record for unknown student: ${r.studentId}`);
        if (!courseDocs.has(r.courseCode)) throw new Error(`Academic record for unknown course: ${r.courseCode}`);
        if (!termKeys.has(`${r.academicYear}:${r.season}`)) throw new Error(`Academic record for unknown term: ${r.academicYear} ${r.season}`);
    }
    return { userDocs, courseDocs, studentDocs, termDocs };
}

// Existing records are preserved. Inserts use stable unique keys and never delete data.
async function insertIfMissing(Model, key, doc) {
    const values = doc.toObject();
    delete values.__v;
    return Model.findOneAndUpdate(key, { $setOnInsert: values }, {
        upsert: true, returnDocument: "after", runValidators: true, timestamps: false
    });
}

async function main() {
    const prepared = await prepare();
    console.log(`Validated ${users.length} users, ${students.length} students, ${courses.length} courses, ${terms.length} terms and ${academicRecords.length} academic records.`);
    if (process.argv.includes("--validate-only")) return;
    if (!process.env.MONGO_URI) throw new Error("Set MONGO_URI in backend/.env");
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
    console.log("Connected to database:", mongoose.connection.name);
    await Promise.all([User.init(), Student.init(), Course.init(), AcademicTerm.init(), AcademicRecord.init()]);

    const savedUsers = new Map();
    for (const [email, doc] of prepared.userDocs) {
        const saved = await insertIfMissing(User, { email }, doc);
        if (saved.role !== doc.role) throw new Error(`Existing user role mismatch: ${email}`);
        savedUsers.set(email, saved);
    }
    console.log("Users done.");
    const savedCourses = new Map();
    const missingCourses = [];
    // Allocate IDs before inserting so new courses can reference one another.
    for (const [code, doc] of prepared.courseDocs) {
        const existing = await Course.findOne({ code });
        if (existing) savedCourses.set(code, existing);
        else { savedCourses.set(code, doc); missingCourses.push(doc); }
    }
    for (const doc of missingCourses) {
        const source = courses.find(c => c.code === doc.code);
        doc.prerequisites = (source.prerequisiteCodes || []).map(code => savedCourses.get(code)._id);
        const saved = await insertIfMissing(Course, { code: doc.code }, doc);
        if (!saved._id.equals(doc._id)) throw new Error("Concurrent seeding detected; rerun after the other runner finishes");
    }
    console.log("Courses done.");
    const savedTerms = new Map();
    for (const doc of prepared.termDocs) {
        if (doc.isActive && await AcademicTerm.exists({ isActive: true, $or: [{ academicYear: { $ne: doc.academicYear } }, { season: { $ne: doc.season } }] })) doc.isActive = false;
        const savedTerm = await insertIfMissing(AcademicTerm, { academicYear: doc.academicYear, season: doc.season }, doc);
        savedTerms.set(`${doc.academicYear}:${doc.season}`, savedTerm);
    }
    console.log("Terms done.");
    const savedStudents = new Map();
    for (const { doc, userEmail, advisorEmail } of prepared.studentDocs) {
        doc.user = savedUsers.get(userEmail.toLowerCase())._id;
        const advisor = advisorEmail && savedUsers.get(advisorEmail.toLowerCase());
        if (advisor && !advisor.isInAdvisingSystem) throw new Error(`Advisor is not enabled: ${advisorEmail}`);
        doc.assignedAdvisor = advisor?._id || null;
        doc.advisorHistory = advisor ? [{ advisor: advisor._id }] : [];
        await doc.validate();
        const existing = await Student.findOne({ studentId: doc.studentId });
        if (existing && !existing.user.equals(doc.user)) throw new Error(`Student ID belongs to another account: ${doc.studentId}`);
        const savedStudent = await insertIfMissing(Student, { studentId: doc.studentId }, doc);
        savedStudents.set(doc.studentId, savedStudent);
    }
    console.log("Students done. Saving academic records...");
    // Academic records (completed, failed, unattended and current courses per term).
    let savedRecords = 0;
    for (const r of academicRecords) {
        const doc = new AcademicRecord({
            student: savedStudents.get(r.studentId)._id,
            course: savedCourses.get(r.courseCode)._id,
            term: savedTerms.get(`${r.academicYear}:${r.season}`)._id,
            assessmentPeriod: r.assessmentPeriod,
            status: r.status,
            grade: r.grade,
            attemptNumber: r.attemptNumber,
            creditHoursEarned: r.status === "completed" ? courses.find(c => c.code === r.courseCode).creditHours : 0
        });
        await doc.validate();
        const { student, course, term, assessmentPeriod, attemptNumber } = doc;
        await insertIfMissing(AcademicRecord, { student, course, term, assessmentPeriod, attemptNumber }, doc);
        if (++savedRecords % 100 === 0) console.log(`  ${savedRecords}/${academicRecords.length} records`);
    }

    // Wallet transactions (advising students only).
    // Keep transaction history and student balances consistent.
    const session = await mongoose.startSession();

    try {
        await session.withTransaction(async () => {
            await seedWallets(wallets, students, { session });
        });
    } finally {
        await session.endSession();
    }

    console.log("Database seed complete. Existing records were preserved.");
}

main().catch(error => {
    console.error(`Seed failed: ${error.name}.`);
    if (error.name === "ValidationError") console.error(Object.keys(error.errors).join(", "));
    else if (!error.name.startsWith("Mongo")) console.error(error.message);
    process.exitCode = 1;
}).finally(() => mongoose.disconnect());