const { bachelorProjectEligibility } = require("./bachelorProjectEligibility");
const idOf = value => String(value?._id || value || "");
const normalized = value => String(value || "").trim().replace(/\s+/g, " ").toLowerCase();

function companionCategory(course) {
    const name = normalized(course?.name);
    const code = String(course?.code || "").replace(/\s+/g, "").toUpperCase();
    // The workbook's humanities definition takes precedence over catalogue type.
    if (/^DE\d/.test(code) || /^german(?:\b|\d)/.test(name) ||
        ["seminar", "introduction to management", "project management"].includes(name)) return "humanities";
    return course?.courseType === "core" ? "core" : null;
}

function companionSummary(courses) {
    const items = courses.map(item => item.course || item);
    return { total: items.length, core: items.filter(c => companionCategory(c) === "core").length,
        humanities: items.filter(c => companionCategory(c) === "humanities").length,
        hours: items.reduce((sum, c) => sum + Number(c.creditHours || 0), 0) };
}

function companionIssues(courses) {
    const summary = companionSummary(courses);
    const issues = [];
    if (summary.total > 4 || summary.core > 2 || summary.humanities > 2) {
        issues.push("A bachelor project permits at most four companion courses: two core courses and two humanities.");
    }
    for (const item of courses) {
        const course = item.course || item;
        if (!companionCategory(course)) issues.push(`${course.code || "Course"}: only core courses, German courses, Seminar, Introduction to Management and Project Management may accompany the bachelor project.`);
    }
    return issues;
}

function companionSettlements(courses, approvals = [], probation = false) {
    return courses.map(item => {
        const course = item.course || item;
        const matching = approvals.filter(request => (request.courses || []).some(entry => idOf(entry.course) === idOf(course)));
        const covering = request => (request.courses || []).some(entry => idOf(entry.course) === idOf(course) && Number(entry.hours) >= Number(course.creditHours));
        const active = matching.find(request => request.requestStatus === "Approved" &&
            ["Paid", "Deferred to Next Installment"].includes(request.settlementStatus) && covering(request));
        const request = active || matching.find(request => request.requestStatus === "Approved") || matching.find(request => request.requestStatus === "Pending") || matching[0];
        return { courseId: idOf(course), code: course.code, name: course.name, category: companionCategory(course),
            creditHours: Number(course.creditHours), requestStatus: request?.requestStatus || "Not requested",
            settlementStatus: request?.settlementStatus || "Not settled", activated: !probation && Boolean(active) };
    });
}

function bachelorProjectIssues({ schedule, student, term, catalogue, records, approvals = [], requireSettlement = true }) {
    if (!schedule?.bachelorProject) return [];
    const issues = [];
    const add = (code, message, courseCode = null) => issues.push({ code, message, courseCode });
    if (!["Winter", "Spring"].includes(schedule.bachelorProject.season) || schedule.bachelorProject.season !== term.season) {
        add("BACHELOR_SEASON", "The bachelor project must be taken in its selected Winter or Spring term.");
    }
    const eligibility = bachelorProjectEligibility(student, catalogue, records, term);
    for (const message of eligibility.missingInformation || []) add("BACHELOR_ELIGIBILITY", `Cannot determine eligibility: ${message}`);
    for (const message of eligibility.issues) add("BACHELOR_ELIGIBILITY", message);
    for (const message of companionIssues(schedule.courses || [])) add("BACHELOR_COMPANIONS", message);
    const probation = Number(student.gpa) >= 3.7;
    if (probation && schedule.courses?.length) add("BACHELOR_PROBATION", "Probation students cannot receive extra hours for bachelor-project companion courses.");
    if (requireSettlement) {
        for (const item of companionSettlements(schedule.courses || [], approvals, probation)) {
            if (!item.activated) add("BACHELOR_SETTLEMENT", `${item.code}: all ${item.creditHours} companion-course hours require Coordinator approval and successful payment or confirmed installment deferral.`, item.code);
        }
    }
    return issues;
}

module.exports = { companionCategory, companionSummary, companionIssues, companionSettlements, bachelorProjectIssues };
