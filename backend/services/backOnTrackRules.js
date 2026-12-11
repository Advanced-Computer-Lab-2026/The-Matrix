// Back on Track: the rules behind the AI monitor (UC-4) and the path tracker (UC-14).
// Pure functions over plain data, so they can be unit-tested without a database.
//
// GUC grade scale: 0.7 is the best grade, 4.0 the lowest pass, above 4.0 a fail.
// A higher GPA is WORSE, so "dropping" means the number goes up.

const SEASON_ORDER = { Winter: 0, Spring: 1, Summer: 2 };
const PERIOD_ORDER = { "Regular": 0, "First Makeup": 1, "Second Makeup": 2 };

// Decided by the team (see the use-case doc, "Team decisions").
const THRESHOLDS = Object.freeze({
    slippingPercent: 0.15,     // latest term at least 15% worse than the student's own average
    slippingPoints: 0.3,       // ... and at least 0.3 points worse
    closeToProbationGpa: 3.3,  // cumulative GPA 3.30 or worse
    probationGpa: 3.7,         // GUC probation line (req 59)
    bestGrade: 0.7
});

const idOf = value => (value ? String(value._id || value) : null);
const round2 = value => Math.round(value * 100) / 100;

function termOrder(term) {
    const year = Number(String(term?.academicYear || "").slice(0, 4));
    const season = SEASON_ORDER[term?.season];
    if (!Number.isFinite(year) || season === undefined) return null;
    return year * 10 + season;
}

const termLabel = term => (term ? `${term.season} ${term.academicYear}` : "");

/**
 * Credit-weighted GPA of each finished term, oldest first.
 * Within a term, each course counts once with its final graded result
 * (a makeup replaces the regular attempt). Current courses are ignored.
 *
 * @param records academic records with `course` ({ code, creditHours }) and `term` populated
 * @returns [{ termId, label, order, gpa, hours, failedCourses: [code], courses: [{ code, grade }] }]
 */
function termGpas(records) {
    const byTermCourse = new Map();
    for (const record of records || []) {
        if (record.status === "current" || record.grade == null) continue;
        const grade = Number(record.grade);
        const order = termOrder(record.term);
        if (!Number.isFinite(grade) || order == null) continue;
        const key = `${idOf(record.term)}|${idOf(record.course)}`;
        const rank = (record.attemptNumber || 1) * 10 + (PERIOD_ORDER[record.assessmentPeriod] ?? 0);
        const existing = byTermCourse.get(key);
        if (!existing || rank > existing.rank) byTermCourse.set(key, { record, grade, rank, order });
    }

    const terms = new Map();
    for (const { record, grade, order } of byTermCourse.values()) {
        const termId = idOf(record.term);
        if (!terms.has(termId)) {
            terms.set(termId, { termId, label: termLabel(record.term), order, points: 0, hours: 0, failedCourses: [], courses: [] });
        }
        const entry = terms.get(termId);
        const hours = Number(record.course?.creditHours) || 0;
        entry.points += grade * hours;
        entry.hours += hours;
        entry.courses.push({ code: record.course?.code || "", grade });
        if (record.status === "failed" || grade > 4.0) entry.failedCourses.push(record.course?.code || "");
    }

    return [...terms.values()]
        .filter(entry => entry.hours > 0)
        .sort((a, b) => a.order - b.order)
        .map(({ points, ...entry }) => ({ ...entry, gpa: round2(points / entry.hours) }));
}

/**
 * UC-4: decide whether the AI monitor should warn a student.
 * Any one of three signals is enough. Returns { termKey, signals, latest, previousAverage }.
 */
function evaluateStudent({ student, records }) {
    const history = termGpas(records);
    const latest = history.at(-1) || null;
    const signals = [];
    let previousAverage = null;

    if (latest && history.length >= 2) {
        const previous = history.slice(0, -1);
        previousAverage = round2(previous.reduce((sum, term) => sum + term.gpa, 0) / previous.length);
        const worseBy = latest.gpa - previousAverage;
        if (previousAverage > 0
            && worseBy >= THRESHOLDS.slippingPoints - 1e-9
            && worseBy / previousAverage >= THRESHOLDS.slippingPercent - 1e-9) {
            signals.push({
                type: "slipping",
                detail: `Term GPA went from an average of ${previousAverage.toFixed(2)} to ${latest.gpa.toFixed(2)} in ${latest.label} `
                    + `(${Math.round((worseBy / previousAverage) * 100)}% worse).`
            });
        }
    }

    if (latest && latest.failedCourses.length) {
        signals.push({ type: "failed_course", detail: `Failed in ${latest.label}: ${latest.failedCourses.join(", ")}.` });
    }

    const gpa = Number(student?.gpa);
    if (Number.isFinite(gpa) && gpa >= THRESHOLDS.closeToProbationGpa - 1e-9) {
        signals.push({ type: "close_to_probation", detail: `Cumulative GPA is ${gpa.toFixed(2)}; probation starts at ${THRESHOLDS.probationGpa.toFixed(2)}.` });
    }

    // Courses whose grade got worse compared with the student's earlier average, for the email.
    const droppedCourses = latest && previousAverage != null
        ? latest.courses.filter(course => course.grade - previousAverage >= THRESHOLDS.slippingPoints).map(course => course.code)
        : [];

    return {
        termKey: latest?.termId || "no-graded-term",
        termLabel: latest?.label || "",
        latestGpa: latest?.gpa ?? null,
        previousAverage,
        signals,
        droppedCourses
    };
}

/**
 * The semester GPA needed to bring the cumulative GPA under the probation line.
 * Returns { status: "possible" | "not_this_term" | "any_pass" | "unknown", neededGpa }.
 */
function gradeNeededToLeaveProbation({ gpa, completedHours, registeredHours }) {
    const current = Number(gpa);
    const done = Number(completedHours) || 0;
    const registered = Number(registeredHours) || 0;
    if (!Number.isFinite(current) || registered <= 0) return { status: "unknown", neededGpa: null };
    // Strictly under 3.70: (gpa*done + x*registered) / (done + registered) < 3.70
    const limit = (THRESHOLDS.probationGpa * (done + registered) - current * done) / registered;
    if (limit <= THRESHOLDS.bestGrade + 1e-9) return { status: "not_this_term", neededGpa: round2(limit) };
    if (limit > 4.0) return { status: "any_pass", neededGpa: round2(limit) };
    return { status: "possible", neededGpa: round2(limit) };
}

/**
 * UC-14: the student's path back to normal status, one entry per advising reason.
 *
 * @param student      { gpa, completedCreditHours, major, advisingReasons }
 * @param records      academic records with course and term populated
 * @param clearances   [{ reason }] cleared by an advisor (transfer)
 */
function buildPath({ student, records, clearances = [] }) {
    const reasons = Array.isArray(student?.advisingReasons) ? student.advisingReasons : [];
    const cleared = new Set(clearances.map(entry => entry.reason));

    const latestByCourse = new Map();
    for (const record of records || []) {
        const key = idOf(record.course);
        const rank = (termOrder(record.term) ?? 0) * 1000 + (record.attemptNumber || 1) * 10 + (PERIOD_ORDER[record.assessmentPeriod] ?? 0);
        const existing = latestByCourse.get(key);
        if (!existing || rank > existing.rank) latestByCourse.set(key, { record, rank });
    }
    const latest = [...latestByCourse.values()].map(entry => entry.record);
    const outstanding = status => latest.filter(record => record.status === status).map(record => record.course?.code || "");
    const everStatus = status => [...new Set((records || []).filter(r => r.status === status).map(r => idOf(r.course)))];
    const coursesWith = status => everStatus(status).map(courseId => {
        const final = latestByCourse.get(courseId)?.record;
        return { code: final?.course?.code || "", passed: final?.status === "completed", retaking: final?.status === "current" };
    });
    const registeredHours = (records || []).filter(r => r.status === "current").reduce((sum, r) => sum + (Number(r.course?.creditHours) || 0), 0);

    const items = reasons.map(reason => {
        switch (reason) {
            case "probation": {
                const gpa = Number(student.gpa);
                const done = Number.isFinite(gpa) && gpa < THRESHOLDS.probationGpa;
                return {
                    reason,
                    label: "Probation",
                    cleared: done,
                    target: done ? null : gradeNeededToLeaveProbation({ gpa, completedHours: student.completedCreditHours, registeredHours }),
                    currentGpa: Number.isFinite(gpa) ? gpa : null,
                    registeredHours
                };
            }
            case "more_than_two_failed_courses_in_a_season": {
                const courses = coursesWith("failed");
                return { reason, label: "Failed courses", cleared: courses.every(course => course.passed), courses };
            }
            case "unattended_courses": {
                const courses = coursesWith("unattended");
                return { reason, label: "Unattended courses", cleared: courses.every(course => course.passed), courses };
            }
            case "undeclared_major":
                return { reason, label: "Undeclared major", cleared: student.major && student.major !== "undeclared", target: "Declare a CS or DMET major." };
            case "transfer":
                return { reason, label: "Transfer", cleared: cleared.has("transfer"), target: "Your advisor clears this once your previous courses are matched to GUC courses." };
            default:
                return { reason, label: reason, cleared: false };
        }
    });

    const clearedCount = items.filter(item => item.cleared).length;
    return {
        items,
        clearedCount,
        total: items.length,
        allCleared: items.length > 0 && clearedCount === items.length,
        outstandingFailed: outstanding("failed"),
        registeredHours
    };
}

module.exports = { THRESHOLDS, termGpas, evaluateStudent, gradeNeededToLeaveProbation, buildPath, termOrder };
