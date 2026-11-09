// Read-only check: is there data to try whole-schedule swaps (Reqs 35-39)?
// Usage (from backend/): node scripts/checkSwapData.js
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const mongoose = require("mongoose");
const AcademicTerm = require("../models/AcademicTerm");
const ScheduleTemplate = require("../models/ScheduleTemplate");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
require("../models/User");
require("../models/CourseOffering");
require("../models/Course");

(async () => {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
    const term = await AcademicTerm.findOne({ isActive: true }).lean();
    if (!term) { console.log("No active term."); return; }
    console.log(`Active term: ${term.season} ${term.academicYear}`);
    console.log(`  swap deadline:     ${term.swapDeadline ? new Date(term.swapDeadline).toLocaleString() : "NOT SET"}`);
    console.log(`  advising deadline: ${term.advisingDeadline ? new Date(term.advisingDeadline).toLocaleString() : "NOT SET"}`);

    const templates = await ScheduleTemplate.find({ term: term._id })
        .populate({ path: "courses.courseOffering", populate: { path: "course", select: "code" } }).lean();
    console.log(`\nSchedule groups (templates) in this term: ${templates.length}`);
    const byCohort = new Map();
    for (const t of templates) {
        const codes = t.courses.map(c => c.courseOffering?.course?.code).filter(Boolean).sort().join(", ");
        console.log(`  ${t.major} sem ${t.semester} ${t.studyGroup} ${t.isPublished ? "published" : "NOT published"} [${codes}]`);
        if (!t.isPublished) continue;
        const key = `${t.major} sem ${t.semester} | ${codes}`;
        byCohort.set(key, [...(byCohort.get(key) || []), t]);
    }

    const schedules = await Schedule.find({ term: term._id, scheduleType: "standard" })
        .populate({ path: "student", select: "studentId major currentSemester user", populate: { path: "user", select: "email" } })
        .populate("standardGroup", "studyGroup").lean();
    console.log(`\nNormal students with a standard schedule: ${schedules.length}`);
    for (const s of schedules) {
        console.log(`  ${s.student?.studentId} ${s.student?.user?.email} ${s.student?.major} sem ${s.student?.currentSemester} -> ${s.standardGroup?.studyGroup} (${s.status})`);
    }
    const normals = await Student.countDocuments({ studentType: "normal" });
    console.log(`\nNormal students in total: ${normals}`);

    console.log("\nSwap-ready cohorts (2+ published groups with identical courses):");
    let ready = false;
    for (const [key, list] of byCohort) {
        if (list.length < 2) continue;
        const ids = new Set(list.map(t => String(t._id)));
        const people = schedules.filter(s => s.status === "Processed" && ids.has(String(s.standardGroup?._id)));
        const groupsWithPeople = new Set(people.map(s => s.standardGroup.studyGroup));
        console.log(`  ${key}: groups ${list.map(t => t.studyGroup).join(", ")}; processed students in ${groupsWithPeople.size} of them`);
        if (groupsWithPeople.size >= 2) ready = true;
    }
    console.log(ready ? "\nREADY: you can test swaps." : "\nNOT READY: need 2+ processed normal students in different groups of one cohort.");
})().catch(e => console.error("Error:", e.message)).finally(() => mongoose.disconnect());
