// Test fixture for Requirements 123-126 (schedule activity history).
// Run the base seed first, then: `npm run seed:activity`.
// Adds sample "Processed" / "Reopened" history entries for every advising
// student. Entries use fixed IDs, so re-running replaces only this fixture's
// entries and never touches real history. They point at placeholder schedule
// IDs that match no real schedule, so they can never change a student's derived
// workflow status (which only reads activities of the student's live schedule).
const path = require("path");
const mongoose = require("mongoose");
require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });

const User = require("../models/User");
const Student = require("../models/Student");
const ScheduleActivity = require("../models/ScheduleActivity");

const ID_PREFIX = "5c4ed0a1ac71000000000"; // 21 hex chars + 3-digit index
const placeholderSchedule = index => new mongoose.Types.ObjectId("5c4ed0a1ac72000000000" + index.toString(16).padStart(3, "0"));
const fixtureId = index => new mongoose.Types.ObjectId(ID_PREFIX + index.toString(16).padStart(3, "0"));
const DAY = 86400000;
const REASONS = [
    "Student failed a prerequisite in the makeup exam; schedule must change.",
    "Coordinator approved extra hours after processing.",
    "Clash discovered after a lab slot moved.",
    "Mandatory-course removal approved after processing."
];

async function main() {
    if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing from backend/.env");
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });

    const removed = await ScheduleActivity.deleteMany({ _id: { $in: Array.from({ length: 4096 }, (_, i) => fixtureId(i)) } });
    if (removed.deletedCount) console.log(`Removed ${removed.deletedCount} earlier fixture entries`);

    const coordinator = await User.findOne({ role: "coordinator", enrollmentStatus: "active" }).sort({ createdAt: 1 });
    const anyAdvisor = await User.findOne({ role: "advisor", enrollmentStatus: "active" }).sort({ createdAt: 1 });
    if (!coordinator || !anyAdvisor) throw new Error("Run the base seed first; a coordinator and an advisor are required");

    const students = await Student.find({ studentType: "advising" }).sort({ studentId: 1 });
    const entries = [];
    let index = 0;
    for (const [n, student] of students.entries()) {
        const advisor = (student.assignedAdvisor && await User.findById(student.assignedAdvisor)) || anyAdvisor;
        // 2 to 4 alternating actions, each producing the next schedule version.
        const versions = Array.from({ length: 2 + (n % 3) }, (_, i) => i + 2);
        versions.forEach((version, i) => {
            const action = i % 2 === 0 ? "Processed" : "Reopened";
            const staff = (i + n) % 2 === 0 ? advisor : coordinator;
            entries.push({
                _id: fixtureId(index++),
                student: student._id,
                schedule: placeholderSchedule(n),
                action,
                scheduleVersion: version,
                performedBy: staff._id,
                staffName: staff.fullName,
                staffEmail: staff.email,
                staffRole: staff.role,
                reopeningReason: action === "Reopened" ? REASONS[(n + i) % REASONS.length] : null,
                performedAt: new Date(Date.now() - (30 - n * 4 - i * 2) * DAY - (n * 37 + i * 11) * 60000)
            });
        });
    }

    if (!entries.length) throw new Error("Run the base seed first; no advising students exist");
    await ScheduleActivity.insertMany(entries);
    for (const e of entries) {
        const student = students.find(s => String(s._id) === String(e.student));
        console.log(`${student.studentId}  ${e.action.padEnd(9)} v${e.scheduleVersion}  ${e.staffName} (${e.staffRole})  ${e.performedAt.toISOString().slice(0, 16)}`);
    }
    console.log(`Created ${entries.length} schedule activity entries.`);
}

main()
    .catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
