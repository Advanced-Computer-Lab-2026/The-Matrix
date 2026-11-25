// Demo advising students that cover every Member 3 scenario (Requirements 59, 60, 62, 63, 70, 73, 74)
// so they can be tested by hand. Each demo student is clearly named ("Demo M3 ...", 99-8000x) and
// everything they own can be removed again with one command.
//
//   node seed/member3Demo.js            remove old demo data, then create it fresh
//   node seed/member3Demo.js --remove   delete the demo students and everything linked to them
//
// All demo accounts use the password Password123!. Their assigned advisor is Ahmed Hassan.
//
//   99-80001  Extra hours        CSEN sem 5, 5 failed courses; draft above the 30-hour allowance with a paid extra-hours request
//   99-80002  Semester 7         CSEN sem 7, probation (21 h); no draft yet; submitted scheduling preferences
//   99-80003  Bachelor eligible  CSEN sem 8 (24 h); all semester 1-6 and English courses completed
//   99-80004  Bachelor exception DMET sem 8; only two failed semester 1-6 courses, English complete
//   99-80005  Undeclared major   semester 3 (34 h); advising reason "undeclared major"
//   99-80006  Not eligible       DMET sem 8, probation (18 h); RPW401 failed, so English is incomplete
//   99-80007  Semester 2         CSEN sem 2; one unattended course; no allowance is defined for semesters 1-2
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const User = require("../models/User");
const Student = require("../models/Student");
const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");
const AcademicRecord = require("../models/AcademicRecord");
const SchedulingPreference = require("../models/SchedulingPreference");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const FinancialRecord = require("../models/FinancialRecord");
const Schedule = require("../models/Schedule");
const Notification = require("../models/Notification");
const { refreshDraftSeats } = require("../services/draftSeats");

// Load every model so --remove can clear any collection that points at a demo student.
const fs = require("fs");
for (const file of fs.readdirSync(path.join(__dirname, "../models"))) {
    if (file.endsWith(".js")) require(path.join(__dirname, "../models", file));
}

const PASSWORD = "Password123!";
const ADVISOR_EMAIL = "ahmed.hassan@guc.edu.eg";
const ENGLISH_CODES = ["AS102", "SM101", "CPS402", "RPW401"];
const DEMO = [
    { key: "extra", studentId: "99-80001", fullName: "Demo M3 Extra Hours", major: "CSEN", semester: 5, gpa: 2.45,
        standing: "Good Academic Standing", reasons: ["more_than_two_failed_courses_in_a_season"] },
    { key: "sem7", studentId: "99-80002", fullName: "Demo M3 Semester Seven", major: "CSEN", semester: 7, gpa: 3.8,
        standing: "Probation", reasons: ["probation"] },
    { key: "eligible", studentId: "99-80003", fullName: "Demo M3 Bachelor Eligible", major: "CSEN", semester: 8, gpa: 2.2,
        standing: "Good Academic Standing", reasons: ["transfer"] },
    { key: "exception", studentId: "99-80004", fullName: "Demo M3 Bachelor Exception", major: "DMET", semester: 8, gpa: 2.6,
        standing: "Good Academic Standing", reasons: ["transfer"] },
    { key: "undeclared", studentId: "99-80005", fullName: "Demo M3 Undeclared", major: "undeclared", semester: 3, gpa: 2.4,
        standing: "Good Academic Standing", reasons: ["undeclared_major"] },
    { key: "notEligible", studentId: "99-80006", fullName: "Demo M3 Not Eligible", major: "DMET", semester: 8, gpa: 3.9,
        standing: "Probation", reasons: ["probation"] },
    { key: "sem2", studentId: "99-80007", fullName: "Demo M3 Semester Two", major: "CSEN", semester: 2, gpa: 2.5,
        standing: "Good Academic Standing", reasons: ["unattended_courses"] }
].map((demo, index) => ({ ...demo, email: `demo.m3.${index + 1}@student.guc.edu.eg` }));

const codeOf = course => String(course.code || "").replace(/\s+/g, "").toUpperCase();
const semesterFor = (course, major) => Number(course.recommendedSemestersByMajor?.[major] ?? course.recommendedSemester);

async function remove() {
    const users = await User.find({ email: { $in: DEMO.map(demo => demo.email) } }).select("_id");
    const userIds = users.map(user => user._id);
    const students = await Student.find({ $or: [{ user: { $in: userIds } }, { studentId: { $in: DEMO.map(demo => demo.studentId) } }] }).select("_id");
    const studentIds = students.map(student => student._id);
    const schedules = await Schedule.find({ student: { $in: studentIds } }).select("courses.offering").lean();
    const offeringIds = [...new Set(schedules.flatMap(schedule => (schedule.courses || []).map(item => String(item.offering))))];

    const removed = {};
    for (const model of Object.values(mongoose.models)) {
        if (model === Student || !model.schema.path("student")) continue;
        const result = await model.deleteMany({ student: { $in: studentIds } });
        if (result.deletedCount) removed[model.modelName] = result.deletedCount;
    }
    const notes = await Notification.deleteMany({ recipient: { $in: userIds } });
    if (notes.deletedCount) removed.Notification = notes.deletedCount;
    await Student.deleteMany({ _id: { $in: studentIds } });
    await User.deleteMany({ _id: { $in: userIds } });
    if (offeringIds.length) await refreshDraftSeats(offeringIds, null);
    console.log(`Removed ${studentIds.length} demo students and ${userIds.length} demo users.`, removed);
}

async function create() {
    const [advisor, coordinator, catalogue, terms] = await Promise.all([
        User.findOne({ email: ADVISOR_EMAIL, role: "advisor" }),
        User.findOne({ role: "coordinator", enrollmentStatus: "active" }),
        Course.find({}).lean(),
        AcademicTerm.find({}).lean()
    ]);
    if (!advisor) throw new Error(`Advisor ${ADVISOR_EMAIL} not found`);
    if (!coordinator) throw new Error("No active coordinator found");
    const term = (season, academicYear) => {
        const found = terms.find(t => t.season === season && t.academicYear === academicYear);
        if (!found) throw new Error(`Academic term ${season} ${academicYear} not found`);
        return found;
    };
    const activeTerm = terms.find(t => t.isActive);
    if (!activeTerm) throw new Error("No active academic term");
    // Past terms used for a student's history: semester 1 -> Winter 2022/2023 ... semester 7 -> Winter 2025/2026.
    const historyTerms = [
        term("Winter", "2022/2023"), term("Spring", "2022/2023"),
        term("Winter", "2023/2024"), term("Spring", "2023/2024"),
        term("Winter", "2024/2025"), term("Spring", "2024/2025"),
        term("Winter", "2025/2026")
    ];
    const lastTerm = historyTerms[6];
    const course = code => {
        const found = catalogue.find(c => codeOf(c) === code);
        if (!found) throw new Error(`Course ${code} not found in the catalogue`);
        return found;
    };
    // Every course of semesters 1-6 for the major, plus all English courses (the bachelor-project rule).
    const curriculum = major => {
        const list = catalogue.filter(c => (c.majors || []).includes(major) &&
            semesterFor(c, major) >= 1 && semesterFor(c, major) <= 6);
        for (const code of ENGLISH_CODES) {
            const english = catalogue.find(c => codeOf(c) === code);
            if (english && !list.some(c => String(c._id) === String(english._id))) list.push(english);
        }
        return list;
    };
    const record = (student, c, status, t) => ({
        student: student._id, course: c._id, term: t._id, assessmentPeriod: "Regular", attemptNumber: 1,
        status, grade: status === "completed" ? "B" : status === "failed" ? "F" : null,
        creditHoursEarned: status === "completed" ? Number(c.creditHours || 0) : 0
    });
    const historyTerm = (c, major) => historyTerms[Math.min(6, Math.max(1, semesterFor(c, major) || 1) - 1)];

    const password = await bcrypt.hash(PASSWORD, 12);
    const created = {};
    for (const demo of DEMO) {
        const user = await User.create({ fullName: demo.fullName, email: demo.email, password, role: "advising_student" });
        const student = await Student.create({
            user: user._id, studentId: demo.studentId, studentType: "advising", major: demo.major,
            currentSemester: demo.semester, studyGroup: 1, gpa: demo.gpa, academicStanding: demo.standing,
            advisingReasons: demo.reasons, assignedAdvisor: advisor._id,
            advisorHistory: [{ advisor: advisor._id, assignedAt: new Date() }],
            workflowStatus: "Not Started", blockingStep: null
        });
        created[demo.key] = { demo, user, student };
    }

    const records = [];
    // 99-80001: five failed courses in one season -> all five are mandatory this term.
    const extra = created.extra.student;
    for (const code of ["ELCT301", "DE101", "DE303", "CHEMP102", "PHYSP301"]) records.push(record(extra, course(code), "failed", lastTerm));

    // 99-80002 and 99-80003: everything in semesters 1-6 and English completed.
    for (const key of ["sem7", "eligible"]) {
        const { demo, student } = created[key];
        for (const c of curriculum(demo.major)) records.push(record(student, c, "completed", historyTerm(c, demo.major)));
    }

    // 99-80004: everything completed except two non-English semester 1-6 courses, which were failed.
    {
        const { demo, student } = created.exception;
        const list = curriculum(demo.major);
        const failed = list.filter(c => !ENGLISH_CODES.includes(codeOf(c)) && !/^(TEST|DEMO)/.test(codeOf(c)))
            .sort((a, b) => semesterFor(b, demo.major) - semesterFor(a, demo.major)).slice(0, 2).map(c => String(c._id));
        for (const c of list) records.push(record(student, c, failed.includes(String(c._id)) ? "failed" : "completed", historyTerm(c, demo.major)));
        created.exception.failedCodes = list.filter(c => failed.includes(String(c._id))).map(codeOf);
    }

    // 99-80006: everything completed except RPW401, which was failed (English incomplete).
    {
        const { demo, student } = created.notEligible;
        for (const c of curriculum(demo.major)) {
            records.push(record(student, c, codeOf(c) === "RPW401" ? "failed" : "completed", historyTerm(c, demo.major)));
        }
    }

    // 99-80007: one unattended semester-1 course.
    records.push(record(created.sem2.student, course("MATH103"), "unattended", lastTerm));

    await AcademicRecord.insertMany(records);
    const completedHours = new Map();
    for (const r of records) if (r.status === "completed") completedHours.set(String(r.student), (completedHours.get(String(r.student)) || 0) + r.creditHoursEarned);
    for (const { student } of Object.values(created)) {
        await Student.updateOne({ _id: student._id }, { $set: { completedCreditHours: completedHours.get(String(student._id)) || 0 } });
    }

    // 99-80002: submitted scheduling preferences for the active term (Requirement 62).
    const now = new Date();
    await SchedulingPreference.create({
        student: created.sem7.student._id, term: activeTerm._id,
        preferences: [
            { type: "preferred_day", day: "Sunday", priority: 1 },
            { type: "desired_day_off", day: "Thursday", priority: 2 },
            { type: "preferred_time", startTime: "10:00", endTime: "13:15", priority: 3 }
        ],
        note: "Please keep Thursday free; I work part-time.", submittedAt: now, lastUpdatedAt: now
    });

    // 99-80001: 2 extra hours for CSEN605, approved by the Coordinator and paid from the wallet (Requirement 73).
    const csen605 = course("CSEN605");
    const request = await ExtraHoursRequest.create({
        student: extra._id, advisor: advisor._id, term: activeTerm._id,
        courses: [{ course: csen605._id, courseCategory: "new", hours: 2, pricePerHour: 800, subtotal: 1600 }],
        requestedHours: 2, totalCost: 1600,
        eligibilityChecks: { bachelorProject: false, isOnProbation: false, graduatingWithinOneYear: false,
            standardAllowance: 30, maximumAllowedHours: 32, currentSelectedHours: 30, eligible: true },
        requestStatus: "Approved", responseNote: "Demo: approved to reach 32 hours.",
        decidedBy: coordinator._id, decidedAt: now, settlementOption: "Pay Now", settlementStatus: "Paid",
        submittedAt: now,
        statusHistory: [
            { status: "Pending", changedBy: advisor._id, note: "Demo request", changedAt: now },
            { status: "Approved", changedBy: coordinator._id, note: "Demo approval", changedAt: now },
            { status: "Awaiting Payment Choice", changedBy: coordinator._id, note: "Coordinator confirmed eligibility and itemized cost", changedAt: now },
            { status: "Paid", changedBy: created.extra.user._id, note: "Paid from wallet (demo)", changedAt: now }
        ]
    });
    await FinancialRecord.create({
        student: extra._id, extraHoursRequest: request._id, amount: 1600, settlementOption: "wallet", status: "Paid",
        transactionReference: `DEMO-M3-${String(request._id).slice(-6).toUpperCase()}`, paidAt: now, confirmedAt: now
    });

    console.log(`Demo students created for ${activeTerm.season} ${activeTerm.academicYear} (password ${PASSWORD}, advisor ${ADVISOR_EMAIL}):`);
    for (const { demo } of Object.values(created)) console.log(`  ${demo.studentId}  ${demo.fullName.padEnd(28)} ${demo.email}`);
    console.log(`  99-80004 failed courses: ${created.exception.failedCodes.join(", ")}`);
    console.log(`  ${records.length} academic records, 1 scheduling preference, 1 paid extra-hours request.`);
    console.log("Next: build 99-80001's draft (see the Member 3 test plan). Remove everything with: node seed/member3Demo.js --remove");
}

(async () => {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
    await remove();
    if (!process.argv.includes("--remove")) await create();
})().catch(error => {
    console.error("Error:", error.message);
    process.exitCode = 1;
}).finally(async () => {
    // Let model hooks that run after a save finish before closing the connection.
    await new Promise(resolve => setTimeout(resolve, 1500));
    await mongoose.disconnect();
});
