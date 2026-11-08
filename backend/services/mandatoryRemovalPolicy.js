const idOf = value => String(value?._id || value);
const periodOrder = { Regular: 0, "First Makeup": 1, "Second Makeup": 2 };
const termRank = record => {
    const year = Number(String(record.term?.academicYear || "").slice(0, 4));
    const season = { Winter: 0, Spring: 1, Summer: 2 }[record.term?.season];
    return year && season !== undefined ? year * 10 + season : 0;
};

// A makeup belongs to a particular term and course attempt. Retaking a course
// starts a new attempt; an old makeup must not exhaust that attempt's makeup.
function removalCases(student, courseId, records) {
    const target = records.filter(r => idOf(r.course) === idOf(courseId));
    if (!target.length || target.some(r => r.status === "completed")) return [];
    const past = target.filter(r => ["failed", "unattended"].includes(r.status));
    if (!past.length) return [];
    const latest = [...past].sort((a, b) =>
        termRank(b) - termRank(a) ||
        Number(b.attemptNumber || 1) - Number(a.attemptNumber || 1) ||
        (periodOrder[b.assessmentPeriod] || 0) - (periodOrder[a.assessmentPeriod] || 0) ||
        new Date(b.createdAt || 0) - new Date(a.createdAt || 0))[0];
    const attempt = target.filter(r => idOf(r.term) === idOf(latest.term) &&
        Number(r.attemptNumber || 1) === Number(latest.attemptNumber || 1));
    const cases = [];
    if (!attempt.some(r => ["First Makeup", "Second Makeup"].includes(r.assessmentPeriod))) {
        cases.push("first_makeup");
    } else if (attempt.some(r => r.assessmentPeriod === "First Makeup" && r.status === "failed") &&
        !attempt.some(r => r.assessmentPeriod === "Second Makeup")) {
        // Count distinct still-failed courses in the same exam term after the
        // first makeup. Completed courses and unattended-only courses aren't failures.
        const byCourse = new Map();
        for (const record of records.filter(r => idOf(r.term) === idOf(latest.term))) {
            const key = idOf(record.course);
            const previous = byCourse.get(key);
            const rank = r => Number(r.attemptNumber || 1) * 10 + (periodOrder[r.assessmentPeriod] || 0);
            if (!previous || rank(record) >= rank(previous)) byCourse.set(key, record);
        }
        const failures = [...byCourse.values()].filter(r => r.status === "failed" &&
            !records.some(other => idOf(other.course) === idOf(r.course) && other.status === "completed")).length;
        if (failures >= 1 && failures <= 2) cases.push("second_makeup");
    }
    if (Number(student.completedCreditHours) > 157) cases.push("deferral_hours");
    // Pair-based deferral intentionally awaits an authoritative course-pair list.
    return cases;
}

module.exports = { removalCases };
