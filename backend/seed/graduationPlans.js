// Test fixture for Requirements 110-114 (graduation plan review).
// Run the base seed first (`npm run seed`), then: `npm run seed:graduation`.
// It replaces ONLY the graduation plans and exit-exam requests of the seeded
// advising students 61-10001 … 61-10005, so it is safe to run repeatedly.
const path = require("path");
const mongoose = require("mongoose");
require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });

const User = require("../models/User");
const Student = require("../models/Student");
const Course = require("../models/Course");
const GraduationPlan = require("../models/GraduationPlan");
const ExitExamRequest = require("../models/ExitExamRequest");

const DAY = 86400000;
const ago = days => new Date(Date.now() - days * DAY);

async function main() {
    if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing from backend/.env");
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });

    const studentIds = ["61-10001", "61-10002", "61-10003", "61-10004", "61-10005"];
    const students = Object.fromEntries((await Student.find({ studentId: { $in: studentIds } }))
        .map(s => [s.studentId, s]));
    const missing = studentIds.filter(id => !students[id]);
    if (missing.length) throw new Error(`Run the base seed first; missing students ${missing.join(", ")}`);

    const userByEmail = async email => {
        const user = await User.findOne({ email });
        if (!user) throw new Error(`Run the base seed first; missing user ${email}`);
        return user;
    };
    const coordinator = await User.findOne({ role: "coordinator" }).sort({ createdAt: 1 });
    if (!coordinator) throw new Error("Run the base seed first; no coordinator account exists");
    // Each plan belongs to the student's currently assigned advisor, so the
    // fixture matches whatever advisor assignments the database already has.
    const advisorOf = {};
    for (const [studentId, fallbackEmail] of Object.entries({
        "61-10001": "ahmed.hassan@guc.edu.eg",
        "61-10002": "nour.mahmoud@guc.edu.eg",
        "61-10003": "sara.mohamed@guc.edu.eg",
        "61-10004": "karim.adel@guc.edu.eg",
        "61-10005": "yasmine.khaled@guc.edu.eg"
    })) {
        const assigned = students[studentId].assignedAdvisor
            && await User.findOne({ _id: students[studentId].assignedAdvisor, role: "advisor" });
        advisorOf[studentId] = assigned || await userByEmail(fallbackEmail);
    }

    const codes = ["CSEN501", "CSEN502", "CSEN503", "CSEN601", "CSEN605", "DMET501", "DMET502", "MATH501", "COMM401", "CSEN401", "CSEN403", "ELCT401"];
    const courses = Object.fromEntries((await Course.find({ code: { $in: codes } })).map(c => [c.code, c._id]));
    const missingCourses = codes.filter(code => !courses[code]);
    if (missingCourses.length) throw new Error(`Run the base seed first; missing courses ${missingCourses.join(", ")}`);
    const c = (...list) => list.map(code => courses[code]);
    const year = "2026/2027";

    const ids = Object.values(students).map(s => s._id);
    const removedPlans = await GraduationPlan.deleteMany({ student: { $in: ids } });
    const removedExams = await ExitExamRequest.deleteMany({ student: { $in: ids } });
    console.log(`Removed ${removedPlans.deletedCount} old fixture plans and ${removedExams.deletedCount} exit-exam requests`);

    const approvedExam = await ExitExamRequest.create({
        student: students["61-10002"]._id, advisor: advisorOf["61-10002"]._id, course: courses.CSEN403,
        reason: "CSEN403 is not offered in any of the next three terms.",
        status: "Approved", coordinator: coordinator._id,
        responseNote: "Approved: the course is not offered before graduation.",
        submittedAt: ago(6), decidedAt: ago(5)
    });
    const pendingExam = await ExitExamRequest.create({
        student: students["61-10005"]._id, advisor: advisorOf["61-10005"]._id, course: courses.CSEN401,
        reason: "No valid placement remains for CSEN401 before graduation.",
        status: "Pending", submittedAt: ago(2)
    });

    const plans = [
        {
            label: "A  61-10001 Submitted (ready to accept)",
            student: students["61-10001"]._id, advisor: advisorOf["61-10001"]._id, status: "Submitted", submittedAt: ago(0),
            plannedTerms: [
                { season: "Winter", academicYear: year, courses: c("CSEN501", "CSEN503", "MATH501") },
                { season: "Spring", academicYear: year, courses: c("CSEN601", "CSEN605") },
                { season: "Summer", academicYear: year, courses: c("COMM401") }
            ]
        },
        {
            label: "B  61-10001 Draft (private, never visible to the coordinator)",
            student: students["61-10001"]._id, advisor: advisorOf["61-10001"]._id, status: "Draft",
            plannedTerms: [{ season: "Winter", academicYear: year, courses: c("CSEN501") }]
        },
        {
            label: "C  61-10002 Submitted with an approved exit exam",
            student: students["61-10002"]._id, advisor: advisorOf["61-10002"]._id, status: "Submitted", submittedAt: ago(3),
            exitExamRequest: approvedExam._id,
            plannedTerms: [
                { season: "Winter", academicYear: year, courses: c("DMET501", "CSEN502") },
                { season: "Spring", academicYear: year, courses: c("DMET502") }
            ]
        },
        {
            label: "D  61-10003 Accepted (student can already view it)",
            student: students["61-10003"]._id, advisor: advisorOf["61-10003"]._id, status: "Accepted",
            submittedAt: ago(10), acceptedAt: ago(7),
            plannedTerms: [
                { season: "Winter", academicYear: year, courses: c("CSEN501", "CSEN502") },
                { season: "Spring", academicYear: year, courses: c("CSEN601") }
            ],
            decisionHistory: [
                { decision: "Rejected", coordinator: coordinator._id, responseNote: "Please move CSEN601 to Spring.", decidedAt: ago(9) },
                { decision: "Accepted", coordinator: coordinator._id, responseNote: "The student can graduate within one year.", decidedAt: ago(7) }
            ]
        },
        {
            label: "E  61-10004 Submitted but spans more than one year (acceptance blocked)",
            student: students["61-10004"]._id, advisor: advisorOf["61-10004"]._id, status: "Submitted", submittedAt: ago(5),
            plannedTerms: [
                { season: "Winter", academicYear: year, courses: c("CSEN501") },
                { season: "Spring", academicYear: year, courses: c("CSEN601") },
                { season: "Summer", academicYear: year, courses: c("COMM401") },
                { season: "Winter", academicYear: "2027/2028", courses: c("ELCT401") }
            ]
        },
        {
            label: "F  61-10005 Submitted with a pending exit exam (acceptance blocked)",
            student: students["61-10005"]._id, advisor: advisorOf["61-10005"]._id, status: "Submitted", submittedAt: ago(1),
            exitExamRequest: pendingExam._id,
            plannedTerms: [
                { season: "Winter", academicYear: year, courses: c("CSEN503") },
                { season: "Spring", academicYear: year, courses: c("CSEN605") }
            ]
        }
    ];

    for (const { label, ...plan } of plans) {
        await GraduationPlan.create(plan);
        const advisor = Object.values(advisorOf).find(a => String(a._id) === String(plan.advisor));
        console.log(`Created plan ${label}  [advisor: ${advisor.fullName} <${advisor.email}>]`);
    }
}

main()
    .then(() => console.log("Graduation plan fixture ready."))
    .catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
