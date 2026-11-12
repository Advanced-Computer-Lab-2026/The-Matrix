const idOf = value => String(value?._id || value);
const periodOrder = { Regular: 0, "First Makeup": 1, "Second Makeup": 2 };
const termRank = record => {
    const year = Number(String(record.term?.academicYear || "").slice(0, 4));
    const season = { Winter: 0, Spring: 1, Summer: 2 }[record.term?.season];
    return year && season !== undefined ? year * 10 + season : 0;
};

function secondMakeupEligibility(student, courseId, records = []) {
    const own = records.filter(r => !r.student || !student._id || idOf(r.student) === idOf(student));
    const target = own.filter(r => idOf(r.course) === idOf(courseId));
    const latest = [...target].sort((a, b) => termRank(b) - termRank(a) ||
        Number(b.attemptNumber || 1) - Number(a.attemptNumber || 1) ||
        (periodOrder[b.assessmentPeriod] || 0) - (periodOrder[a.assessmentPeriod] || 0))[0];
    const denied = message => ({ eligible: false, message });
    if (!latest?.term) return denied("Second Makeup requires a recorded First Makeup attempt.");
    // attemptNumber is per course, not a shared exam-session identifier. Include
    // every course's relevant attempt in this term, even when their numbers differ.
    const inTerm = own.filter(r => r.term && idOf(r.term) === idOf(latest.term));
    const group = inTerm.filter(r => r.assessmentPeriod === "First Makeup" &&
        !inTerm.some(other => idOf(other.course) === idOf(r.course) &&
            Number(other.attemptNumber || 1) > Number(r.attemptNumber || 1)));
    // Only explicit final results establish eligibility. Unattended is not a pass.
    if (group.some(r => !["failed", "completed"].includes(r.status))) {
        return denied("Second Makeup eligibility is unavailable until all First Makeup results are complete.");
    }
    const failed = new Set(group.filter(r => r.status === "failed").map(r => idOf(r.course)));
    if (failed.size > 2) return denied("You are not eligible for Second Makeup because you failed more than two courses in First Makeup.");
    if (!failed.size) return denied("No Second Makeup is needed: there are no failed First Makeup courses.");
    if (!failed.has(idOf(courseId)) || target.some(r => r.status === "completed") ||
        target.some(r => idOf(r.term) === idOf(latest.term) &&
            Number(r.attemptNumber || 1) === Number(latest.attemptNumber || 1) && r.assessmentPeriod === "Second Makeup")) {
        return denied("Second Makeup requires a failed First Makeup result for this student's latest course attempt.");
    }
    return { eligible: true, failedCourseIds: [...failed], message: "Eligible for Second Makeup." };
}

// A makeup belongs to a particular term and course attempt. Retaking a course
// starts a new attempt; an old makeup must not exhaust that attempt's makeup.
function removalCases(student, courseId, records, restrictedPairs = []) {
    const target = records.filter(r => idOf(r.course) === idOf(courseId) &&
        (!r.student || !student._id || idOf(r.student) === idOf(student)));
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
        const newerAttempt = target.some(r => termRank(r) > termRank(latest) ||
            (idOf(r.term) === idOf(latest.term) && Number(r.attemptNumber || 1) > Number(latest.attemptNumber || 1)));
        if (latest.term && !newerAttempt && secondMakeupEligibility(student, courseId, records).eligible) cases.push("second_makeup");
    }
    if (Number(student.completedCreditHours) > 157) cases.push("deferral_hours");
    if (restrictedPairs.length) cases.push("restricted_pair");
    return cases;
}

function secondMakeupSelection(requests = []) {
    const courseIds = [...new Set(requests.filter(request => request.removalCase === "second_makeup" &&
        ["Pending", "Approved"].includes(request.status)).map(request => idOf(request.course)))];
    return { courseIds, count: courseIds.length, maximum: 2, remaining: Math.max(0, 2 - courseIds.length) };
}

module.exports = { removalCases, secondMakeupSelection, secondMakeupEligibility };
