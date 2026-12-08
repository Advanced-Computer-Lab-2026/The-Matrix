// Demo data for Back on Track (Sprint 3), so the feature can be shown end to end.
// Run AFTER the normal seed (it reuses the seeded terms, courses and advisor).
//
//   node seed/backOnTrackDemo.js            remove old demo data, then create it fresh
//   node seed/backOnTrackDemo.js --remove   delete everything this script created
//
// All demo accounts use the password Password123!
//
//   nour.elsayed@guc.edu.eg            Counselor  Ms. Nour El-Sayed
//   hany.fouad@guc.edu.eg              Counselor  Mr. Hany Fouad
//   omar.backontrack@student.guc.edu.eg  Advising student 99-81001 (Omar): grades fell last term with two failed courses, probation, advisor Ahmed Hassan
//   mona.backontrack@student.guc.edu.eg  Normal student   99-81002 (Mona): failed a course last term
//
// Then, as an Administrator or Coordinator: Back on Track > Run AI monitoring now.
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const User = require("../models/User");
const Student = require("../models/Student");
const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");
const AcademicRecord = require("../models/AcademicRecord");
const Notification = require("../models/Notification");
const SupportCase = require("../models/SupportCase");
const SupportOffer = require("../models/SupportOffer");
const CounselingSession = require("../models/CounselingSession");
const CounselingNote = require("../models/CounselingNote");
const SupportResource = require("../models/SupportResource");
const SupportPlanItem = require("../models/SupportPlanItem");
const AdvisorRecommendation = require("../models/AdvisorRecommendation");
const AdvisingReasonClearance = require("../models/AdvisingReasonClearance");

const PASSWORD = "Password123!";
const COUNSELORS = [
    { fullName: "Ms. Nour El-Sayed", email: "nour.elsayed@guc.edu.eg" },
    { fullName: "Mr. Hany Fouad", email: "hany.fouad@guc.edu.eg" }
];
const STUDENTS = [
    { key: "omar", fullName: "Omar Khaled (Back on Track demo)", email: "omar.backontrack@student.guc.edu.eg", studentId: "99-81001" },
    { key: "mona", fullName: "Mona Adel (Back on Track demo)", email: "mona.backontrack@student.guc.edu.eg", studentId: "99-81002" }
];
// Marks catalog entries made by this script so --remove deletes only those.
const RESOURCE_TAG = " (demo)";
const RESOURCES = [
    { name: "English academic support", type: "english_support", schedule: "Sunday 2:00 PM", location: "C7.201" },
    { name: "Peer study group: CS core courses", type: "peer_study_group", schedule: "Wednesday 4:00 PM", location: "Library, room 3" },
    { name: "TA office hours (any course)", type: "office_hours", schedule: "Weekly, see course page", location: "Course TA's office" },
    { name: "Math tutoring", type: "tutoring", schedule: "Monday and Thursday 1:00 PM", location: "C3.110" },
    { name: "Study skills and time management workshop", type: "workshop", schedule: "Tuesday 12:00 PM, every two weeks", location: "Online" }
];

async function remove() {
    const studentUsers = await User.find({ email: { $in: STUDENTS.map(s => s.email) } }).select("_id").lean();
    const students = await Student.find({ user: { $in: studentUsers.map(u => u._id) } }).select("_id").lean();
    const counselors = await User.find({ email: { $in: COUNSELORS.map(c => c.email) } }).select("_id").lean();
    const studentIds = students.map(s => s._id);
    const counselorIds = counselors.map(c => c._id);
    const cases = await SupportCase.find({ $or: [{ student: { $in: studentIds } }, { counselor: { $in: counselorIds } }] }).select("_id").lean();
    const caseIds = cases.map(c => c._id);
    await Promise.all([
        AcademicRecord.deleteMany({ student: { $in: studentIds } }),
        SupportOffer.deleteMany({ student: { $in: studentIds } }),
        SupportPlanItem.deleteMany({ supportCase: { $in: caseIds } }),
        AdvisorRecommendation.deleteMany({ supportCase: { $in: caseIds } }),
        CounselingNote.deleteMany({ $or: [{ supportCase: { $in: caseIds } }, { author: { $in: counselorIds } }] }),
        CounselingSession.deleteMany({ counselor: { $in: counselorIds } }),
        AdvisingReasonClearance.deleteMany({ student: { $in: studentIds } }),
        SupportResource.deleteMany({ name: { $in: RESOURCES.map(r => r.name + RESOURCE_TAG) } }),
        Notification.deleteMany({ recipient: { $in: [...studentUsers, ...counselors].map(u => u._id) } })
    ]);
    await SupportCase.deleteMany({ _id: { $in: caseIds } });
    await Student.deleteMany({ _id: { $in: studentIds } });
    await User.deleteMany({ _id: { $in: [...studentUsers, ...counselors].map(u => u._id) } });
    console.log(`Removed ${students.length} demo students, ${counselors.length} counselors and their Back on Track data.`);
}

async function create() {
    const password = await bcrypt.hash(PASSWORD, 10);
    const advisor = await User.findOne({ email: "ahmed.hassan@guc.edu.eg" });
    if (!advisor) throw new Error("Run the normal seed first: advisor ahmed.hassan@guc.edu.eg was not found.");

    const term = async (academicYear, season) => {
        const found = await AcademicTerm.findOne({ academicYear, season });
        if (!found) throw new Error(`Run the normal seed first: term ${season} ${academicYear} was not found.`);
        return found;
    };
    const W24 = await term("2024/2025", "Winter"), S25 = await term("2024/2025", "Spring"), W25 = await term("2025/2026", "Winter");
    const active = await AcademicTerm.findOne({ isActive: true });

    const courses = await Course.find({ creditHours: { $gte: 2 } }).sort({ code: 1 }).limit(9).lean();
    if (courses.length < 9) throw new Error("Run the normal seed first: not enough courses.");

    for (const counselor of COUNSELORS) await User.create({ ...counselor, password, role: "counselor" });
    for (const resource of RESOURCES) await SupportResource.create({ ...resource, name: resource.name + RESOURCE_TAG });

    const users = {};
    for (const s of STUDENTS) users[s.key] = await User.create({ fullName: s.fullName, email: s.email, password, role: s.key === "omar" ? "advising_student" : "normal_student" });

    // Omar: around 2.4 in earlier terms, two failed courses last term, cumulative 3.85 (probation).
    const omar = await Student.create({
        user: users.omar._id, studentId: "99-81001", studentType: "advising", major: "CSEN", currentSemester: 5, studyGroup: 1,
        gpa: 3.85, academicStanding: "Probation", completedCreditHours: 120, assignedAdvisor: advisor._id,
        advisorHistory: [{ advisor: advisor._id }], advisingReasons: ["probation"],
        workflowStatus: "Not Started"
    });
    // Mona: a normal student who failed a course last term.
    const mona = await Student.create({
        user: users.mona._id, studentId: "99-81002", studentType: "normal", major: "CSEN", currentSemester: 3, studyGroup: 1,
        gpa: 2.1, academicStanding: "Good Academic Standing", completedCreditHours: 60, workflowStatus: "Schedule Assigned"
    });

    const record = (student, t, course, grade, status) => AcademicRecord.create({
        student: student._id, course: course._id, term: t._id, status: status || (Number(grade) > 4 ? "failed" : "completed"),
        grade: grade == null ? null : String(grade), creditHoursEarned: status === "current" || Number(grade) > 4 ? 0 : course.creditHours
    });
    await record(omar, W24, courses[0], "2.3"); await record(omar, W24, courses[1], "2.3");
    await record(omar, S25, courses[2], "2.7"); await record(omar, S25, courses[3], "2.3");
    await record(omar, W25, courses[4], "5.0"); await record(omar, W25, courses[5], "5.0"); await record(omar, W25, courses[6], "2.0");
    if (active) {
        await record(omar, active, courses[4], null, "current");
        await record(omar, active, courses[5], null, "current");
        await record(omar, active, courses[7], null, "current");
        await record(omar, active, courses[8], null, "current");
    }
    await record(mona, W24, courses[0], "2.0"); await record(mona, W25, courses[1], "1.7"); await record(mona, W25, courses[2], "5.0");

    // Free 30-minute slots for both counselors over the next two weeks.
    const counselors = await User.find({ email: { $in: COUNSELORS.map(c => c.email) } }).lean();
    const day = 24 * 60 * 60 * 1000;
    let slots = 0;
    for (const [index, counselor] of counselors.entries()) {
        for (let d = 1; d <= 14; d += 1) {
            const date = new Date(Date.now() + d * day);
            if (date.getDay() === 5) continue; // no Friday sessions
            for (const hour of index === 0 ? [10, 11] : [12, 13]) {
                date.setHours(hour, 0, 0, 0);
                await CounselingSession.create({ counselor: counselor._id, start: new Date(date), end: new Date(date.getTime() + 30 * 60 * 1000), place: index === 0 ? "C7.215" : "Online" });
                slots += 1;
            }
        }
    }
    console.log(`Created 2 counselors, ${RESOURCES.length} catalog resources, ${slots} free slots and demo students 99-81001 (Omar) and 99-81002 (Mona).`);
    console.log(`All passwords: ${PASSWORD}. Next: log in as an Administrator or Coordinator and run AI monitoring from the Back on Track page.`);
}

(async () => {
    await mongoose.connect(process.env.MONGO_URI);
    try {
        await remove();
        if (!process.argv.includes("--remove")) await create();
    } finally {
        await mongoose.disconnect();
    }
})().catch(error => {
    console.error(error.message);
    process.exit(1);
});
