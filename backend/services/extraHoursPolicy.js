const { creditAllowance } = require("./advisingDraft");
const { companionIssues } = require("./bachelorProjectPolicy");
const idOf = value => String(value?._id || value);
function fail(status, message) { throw Object.assign(new Error(message), { status }); }
const money = value => Math.round((value + Number.EPSILON) * 100) / 100;

// The advisor declares graduation proximity; the coordinator confirms it.
// Course categories, rates, hours and totals are computed from academic records.
function prepareExtraHours({ student, catalogue, records, schedule, reservations = [], inputCourses, graduatingWithinOneYear = false }) {
    const allowance = creditAllowance(student);
    if (typeof graduatingWithinOneYear !== "boolean") fail(400, "Graduation proximity must be true or false");
    if (allowance.probation) fail(409, "Probation students cannot receive extra hours");
    if (!Array.isArray(inputCourses) || !inputCourses.length || inputCourses.length > 34) fail(400, "Request between 1 and 34 unique courses");
    const courseMap = new Map(catalogue.map(c => [idOf(c), c]));
    const completed = new Set(records.filter(r => r.status === "completed").map(r => idOf(r.course)));
    const repeated = new Set(records.filter(r => ["failed", "unattended"].includes(r.status)).map(r => idOf(r.course)));
    const reserved = new Set(reservations.flatMap(r => (r.courses || []).map(c => idOf(c.course))));
    const seen = new Set();
    const courses = inputCourses.map(item => {
        const id = idOf(item?.course);
        if (seen.has(id)) fail(400, "Each requested course must be unique");
        seen.add(id);
        const course = courseMap.get(id);
        if (!course) fail(404, "One or more requested courses were not found");
        if (completed.has(id)) fail(409, "Completed courses cannot be requested");
        if (reserved.has(id)) fail(409, "A pending or approved request already includes this course");
        if (!(course.majors || []).includes(student.major)) fail(409, "A requested course is unavailable for this major");
        const creditHours = Number(course.creditHours);
        if (!Number.isInteger(creditHours) || creditHours < 1) fail(409, "Requested courses must have positive whole credit hours");
        const hours = item.hours === undefined ? creditHours : item.hours;
        if (!Number.isInteger(hours) || hours < 1 || hours > creditHours) fail(400, "Requested hours must be a positive whole number within the course credit hours");
        if (schedule?.bachelorProject && hours !== creditHours) fail(400, "Request all credit hours of each bachelor-project companion course");
        const category = repeated.has(id) ? "repeated" : "new";
        if (item.courseCategory !== undefined && item.courseCategory !== category) fail(400, "Course category must match the academic record");
        const rate = category === "repeated" ? 1000 : 800;
        return { course: course._id, courseCategory: category, hours, pricePerHour: rate, subtotal: money(hours * rate) };
    });
    // Count the union: selected courses count once; other pending and approved
    // requests reserve hours so separate requests cannot bypass the limit.
    const selected = new Set((schedule?.courses || []).map(c => idOf(c.course)));
    function hoursFor(ids) {
        let sum = 0;
        for (const id of ids) {
            const hours = Number(courseMap.get(id)?.creditHours);
            if (!Number.isFinite(hours) || hours <= 0) fail(409, "An existing selected or requested course has invalid credit hours");
            sum += hours;
        }
        return sum;
    }
    const maximumAllowedHours = graduatingWithinOneYear ? 34 : Math.min(34, allowance.allowed + 3);
    if (schedule?.bachelorProject) {
        const issues = companionIssues([...new Set([...selected, ...reserved, ...seen])].map(id => courseMap.get(id)).filter(Boolean));
        if (issues.length) fail(409, issues.join("; "));
    }
    if (hoursFor(new Set([...selected, ...reserved, ...seen])) > maximumAllowedHours) fail(409,
        `Selected and requested courses may not exceed ${maximumAllowedHours} total credit hours${graduatingWithinOneYear ? "" : " (at most three above the standard allowance)"}`);
    const requestedHours = courses.reduce((sum, c) => sum + c.hours, 0);
    const reservedHours = reservations.reduce((sum, r) => sum + r.courses.reduce((hours, c) => hours + c.hours, 0), 0);
    if (requestedHours + reservedHours > maximumAllowedHours - (schedule?.bachelorProject ? 0 : allowance.allowed)) fail(409,
        schedule?.bachelorProject ? `Bachelor-project requests may cover at most ${maximumAllowedHours} companion-course hours` :
            `Extra-hours requests may add at most ${maximumAllowedHours - allowance.allowed} hours above the standard allowance`);
    return { courses, requestedHours,
        totalCost: money(courses.reduce((sum, c) => sum + c.subtotal, 0)),
        eligibilityChecks: { isOnProbation: false, graduatingWithinOneYear,
            bachelorProject: Boolean(schedule?.bachelorProject),
            standardAllowance: allowance.allowed, maximumAllowedHours,
            currentSelectedHours: hoursFor(selected), eligible: true } };
}
module.exports = { prepareExtraHours };
