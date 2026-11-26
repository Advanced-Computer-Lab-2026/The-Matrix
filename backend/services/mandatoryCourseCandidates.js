const idOf = value => String(value?._id || value);
const { termKey } = require("../utils/academicHistory");
const knownTerm = term => typeof term?.academicYear === "string" && ["Winter", "Spring", "Summer"].includes(term.season) && Number.isFinite(termKey(term));

// Requirement 61 is also the source of mandatory courses for the draft editor.
// A completed retake/makeup clears the requirement; only approved removals waive it.
function hasOppositeSemester(course, student) {
    const semester = course?.recommendedSemestersByMajor?.[student?.major] ?? course?.recommendedSemester;
    return Number.isInteger(semester) && semester > 0 && Number.isInteger(student?.currentSemester) &&
        semester % 2 !== student.currentSemester % 2;
}

function mandatoryCourseState(records, removals, term = null, student, catalogue = []) {
    const byId = new Map(catalogue.map(course => [idOf(course), course]));
    const scoped = !knownTerm(term) ? records : records.filter(record => knownTerm(record.term)
        ? termKey(record.term) <= termKey(term) : record.status !== "completed");
    const uncertainCompletions = new Set(!knownTerm(term) ? [] : records.filter(record => record.course &&
        record.status === "completed" && !knownTerm(record.term)).map(record => idOf(record.course)));
    const completed = new Set(scoped.filter(record => record.course && record.status === "completed")
        .map(record => idOf(record.course)));
    const removed = new Set(removals.filter(request => request.status === "Approved" &&
        (!term || !request.term || idOf(request.term) === idOf(term))).map(request => idOf(request.course)));
    const candidates = new Map();
    for (const record of scoped) {
        if (!record.course || !["failed", "unattended"].includes(record.status)) continue;
        const courseId = idOf(record.course);
        if (hasOppositeSemester(byId.get(courseId) || record.course, student)) continue;
        if (completed.has(courseId) || removed.has(courseId)) continue;
        if (!candidates.has(courseId)) candidates.set(courseId, {
            courseId, courseCode: record.course.code, courseName: record.course.name,
            creditHours: record.course.creditHours, academicStatuses: [], mandatory: true
        });
        const candidate = candidates.get(courseId);
        if (!candidate.academicStatuses.includes(record.status)) candidate.academicStatuses.push(record.status);
    }
    return { completed, uncertainCompletions, mandatory: new Set(candidates.keys()), candidates };
}

module.exports = { mandatoryCourseState, hasOppositeSemester };
