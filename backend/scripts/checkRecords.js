// DEVELOPMENT ONLY: read-only check of a student's academic records in the database.
// Usage: node scripts/checkRecords.js 61-10001
const path = require("path");
const mongoose = require("mongoose");
require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });
const Student = require("../models/Student");
const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");
const AcademicRecord = require("../models/AcademicRecord");

async function main() {
    const studentId = process.argv[2] || "61-10001";
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
    console.log("Database:", mongoose.connection.name);

    const student = await Student.findOne({ studentId });
    if (!student) throw new Error("Student not found: " + studentId);

    const all = await AcademicRecord.countDocuments();
    const mine = await AcademicRecord.find({ student: student._id }).lean();
    const courseIds = new Set((await Course.find().select("_id").lean()).map(c => String(c._id)));
    const termIds = new Set((await AcademicTerm.find().select("_id").lean()).map(t => String(t._id)));
    const brokenCourse = mine.filter(r => !courseIds.has(String(r.course))).length;
    const brokenTerm = mine.filter(r => !termIds.has(String(r.term))).length;

    console.log("Academic records in database (all students):", all);
    console.log(`Records for ${studentId}:`, mine.length);
    console.log("  pointing to a course that no longer exists:", brokenCourse);
    console.log("  pointing to a term that no longer exists:", brokenTerm);
    console.log("Courses:", courseIds.size, "| Terms:", termIds.size);

    const codes = ["CSEN102", "TEST101", "CSEN 704", "CSEN 705"];
    for (const c of await Course.find({ code: { $in: codes } }).select("code createdAt updatedAt").lean())
        console.log(`  course ${c.code} created ${c.createdAt && c.createdAt.toISOString()} updated ${c.updatedAt && c.updatedAt.toISOString()}`);
}

main().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
