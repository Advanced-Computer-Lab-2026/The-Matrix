// Adds three demo NORMAL students (CSEN, semester 6) so whole-schedule swaps
// (Requirements 35-39) can be tried by hand. It only creates these demo
// accounts; assign their schedule groups through the Coordinator UI.
//
//   node seed/swapDemo.js            create or reset the demo students
//   node seed/swapDemo.js --remove   delete them and everything they created
//   node seed/swapDemo.js --recount  recalculate seat counts for the active term's offerings
//
// All demo accounts use the password Password123!
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const SwapRequest = require("../models/SwapRequest");
const Notification = require("../models/Notification");
const CourseOffering = require("../models/CourseOffering");
const AcademicTerm = require("../models/AcademicTerm");

// Same rule the coordinator assignment uses: a slot's count is the number of
// schedules that select it.
async function recount(offeringIds) {
    const offerings = await CourseOffering.find({ _id: { $in: offeringIds } });
    const schedules = await Schedule.find({ "courses.offering": { $in: offeringIds } }).select("courses").lean();
    const counts = new Map();
    for (const schedule of schedules) {
        for (const item of schedule.courses) {
            for (const slot of item.selectedSlots) counts.set(String(slot), (counts.get(String(slot)) || 0) + 1);
        }
    }
    let changed = 0;
    for (const offering of offerings) {
        const set = {};
        offering.slots.forEach((slot, index) => {
            const count = counts.get(String(slot._id)) || 0;
            if (Number(slot.assignedStudentCount || 0) !== count) {
                set[`slots.${index}.assignedStudentCount`] = count;
                changed += 1;
            }
        });
        if (Object.keys(set).length) await CourseOffering.updateOne({ _id: offering._id }, { $set: set, $inc: { __v: 1 } });
    }
    console.log(`Seat counts checked for ${offerings.length} offerings; ${changed} slot counts corrected.`);
}

const DEMO = [
    { fullName: "Swap Demo One", email: "swap.demo1@student.guc.edu.eg", studentId: "99-90001" },
    { fullName: "Swap Demo Two", email: "swap.demo2@student.guc.edu.eg", studentId: "99-90002" },
    { fullName: "Swap Demo Three", email: "swap.demo3@student.guc.edu.eg", studentId: "99-90003" }
];

async function remove() {
    const users = await User.find({ email: { $in: DEMO.map(d => d.email) } }).select("_id");
    const students = await Student.find({ user: { $in: users.map(u => u._id) } }).select("_id");
    const studentIds = students.map(s => s._id);
    const demoSchedules = await Schedule.find({ student: { $in: studentIds } }).select("courses.offering").lean();
    const offeringIds = [...new Set(demoSchedules.flatMap(s => s.courses.map(c => String(c.offering))))];
    const swaps = await SwapRequest.deleteMany({ $or: [{ requester: { $in: studentIds } }, { completedWith: { $in: studentIds } }] });
    const schedules = await Schedule.deleteMany({ student: { $in: studentIds } });
    const notes = await Notification.deleteMany({ recipient: { $in: users.map(u => u._id) } });
    await Student.deleteMany({ _id: { $in: studentIds } });
    await User.deleteMany({ _id: { $in: users.map(u => u._id) } });
    console.log(`Removed ${users.length} demo users, ${schedules.deletedCount} schedules, ${swaps.deletedCount} swap requests, ${notes.deletedCount} notifications.`);
    await recount(offeringIds);
}

async function create() {
    const password = await bcrypt.hash("Password123!", 12);
    for (const demo of DEMO) {
        const user = await User.findOneAndUpdate(
            { email: demo.email },
            { $set: { fullName: demo.fullName, role: "normal_student", enrollmentStatus: "active", password } },
            { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
        );
        await Student.findOneAndUpdate(
            { user: user._id },
            { $set: { studentId: demo.studentId, studentType: "normal", major: "CSEN", currentSemester: 6 },
              $setOnInsert: { studyGroup: 1, gpa: 2.5, academicStanding: "Good Academic Standing", workflowStatus: "Awaiting Schedule Assignment" } },
            { upsert: true, returnDocument: "after", setDefaultsOnInsert: true, runValidators: true }
        );
        console.log(`  ${demo.studentId}  ${demo.email}  (CSEN, semester 6)`);
    }
    console.log("\nDemo students ready (password Password123!).");
    console.log("Next: log in as the Coordinator, open each student, and assign a standard schedule group (G2 or G3).");
}

(async () => {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
    if (process.argv.includes("--recount")) {
        const term = await AcademicTerm.findOne({ isActive: true }).select("_id");
        const ids = term ? (await CourseOffering.find({ term: term._id }).select("_id").lean()).map(o => o._id) : [];
        await recount(ids);
    } else if (process.argv.includes("--remove")) await remove();
    else await create();
})().catch(error => {
    console.error("Error:", error.message);
    process.exitCode = 1;
}).finally(() => mongoose.disconnect());
