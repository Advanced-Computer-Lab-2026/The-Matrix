const AcademicRecord = require("../models/AcademicRecord");
const Student = require("../models/Student");

function number(value) {
    if (!(typeof value === "number" || (typeof value === "string" && value.trim()))) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function normalizeEligibility(value) {
    const invalid = message => { throw Object.assign(new Error(message), { status: 400 }); };
    if (value == null) return {};
    if (typeof value !== "object" || Array.isArray(value)) invalid("Invalid academic eligibility criteria");
    if (value.completedCourse !== undefined && typeof value.completedCourse !== "boolean") {
        invalid("Course completion must be enabled or disabled");
    }
    const criteria = { completedCourse: Boolean(value.completedCourse) };
    for (const [key, min, max, label] of [
        ["maxCourseGrade", 0.7, 4, "Course grade"],
        ["maxGpa", 0.7, 5, "GPA"],
        ["minSemester", 1, 30, "Semester"]
    ]) {
        if (value[key] == null || value[key] === "") continue;
        const parsed = number(value[key]);
        if (parsed == null || parsed < min || parsed > max || (key === "minSemester" && !Number.isInteger(parsed))) {
            invalid(`${label} must be ${key === "minSemester" ? "a whole number " : ""}between ${min} and ${max}`);
        }
        criteria[key] = parsed;
    }
    return criteria;
}

const id = value => String(value?._id ?? value);

function courseResult(records) {
    const grades = records.map(record => number(record.grade)).filter(grade => grade !== null && grade >= 0.7 && grade <= 4);
    return { completed: records.length > 0, grade: grades.length ? Math.min(...grades) : null };
}

function evaluateEligibility(criteria, student, records = []) {
    const { completed, grade } = courseResult(records);
    const checks = [];
    const check = (key, label, required, actual, met) => {
        checks.push({ key, label, required, actual, status: actual == null ? "unknown" : met ? "met" : "unmet" });
    };
    if (criteria?.completedCourse || criteria?.maxCourseGrade != null) {
        check("completion", "Completed the target course", true, student ? completed : null, completed);
    }
    if (criteria?.maxCourseGrade != null) {
        check("grade", "Course grade at or below", criteria.maxCourseGrade, grade, grade <= criteria.maxCourseGrade);
    }
    if (criteria?.maxGpa != null) {
        const recorded = number(student?.gpa);
        const gpa = recorded >= 0.7 && recorded <= 5 ? recorded : null;
        check("gpa", "GPA at or below", criteria.maxGpa, gpa, gpa <= criteria.maxGpa);
    }
    if (criteria?.minSemester != null) {
        const recorded = number(student?.currentSemester);
        const semester = Number.isInteger(recorded) && recorded > 0 ? recorded : null;
        check("semester", "Minimum semester", criteria.minSemester, semester, semester >= criteria.minSemester);
    }
    const status = checks.some(item => item.status === "unmet") ? "ineligible"
        : checks.some(item => item.status === "unknown") ? "unknown" : "eligible";
    return { status, checks };
}

async function eligibilityForJobs(jobs, userId, student) {
    const configured = jobs.filter(job => job.type === "junior_ta" && evaluateEligibility(job.eligibility).checks.length);
    if (!configured.length) return new Map();
    const academicStudent = student ?? await Student.findOne({ user: userId }).select("gpa currentSemester");
    const courseIds = [...new Set(configured.map(job => job.course && id(job.course)).filter(Boolean))];
    const records = academicStudent && courseIds.length
        ? await AcademicRecord.find({ student: academicStudent._id, course: { $in: courseIds }, status: "completed" }).select("course grade")
        : [];
    const byCourse = new Map();
    for (const record of records) {
        const course = id(record.course);
        if (!byCourse.has(course)) byCourse.set(course, []);
        byCourse.get(course).push(record);
    }
    return new Map(configured.map(job => [
        id(job), evaluateEligibility(job.eligibility, academicStudent, byCourse.get(id(job.course)))
    ]));
}

module.exports = { normalizeEligibility, evaluateEligibility, eligibilityForJobs, courseResult };
