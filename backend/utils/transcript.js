// Builds a student's transcript for one academic year (Req 55) from plain data,
// so the logic can be tested without a database.
const { termKey, SEASON_ORDER, PERIOD_ORDER } = require("./academicHistory");

const PERIODS = ["Regular", "First Makeup", "Second Makeup"];
const yearStart = y => Number(String(y).slice(0, 4));

// Academic years the student attended (has at least one record in), oldest first.
function attendedYears(records) {
    return [...new Set(records.map(r => r.term.academicYear))].sort((a, b) => yearStart(a) - yearStart(b));
}

/**
 * @param records academic records with course and term populated
 * @param year    "2025/2026"
 * @returns null if the student has no records in that year
 */
function buildTranscript({ records, year }) {
    const inYear = records.filter(r => r.term.academicYear === year);
    if (!inYear.length) return null;

    // One block per season the student attended (Winter, Spring, Summer), in order.
    const seasons = [...new Set(inYear.map(r => r.term.season))].sort((a, b) => SEASON_ORDER[a] - SEASON_ORDER[b]);

    const blocks = seasons.map(season => {
        const rs = inYear.filter(r => r.term.season === season);
        const term = rs[0].term;

        // Results grouped by assessment period; only periods that have results are shown.
        const periods = PERIODS
            .map(period => ({
                assessmentPeriod: period,
                results: rs
                    .filter(r => r.assessmentPeriod === period)
                    .sort((a, b) => a.course.code.localeCompare(b.course.code))
                    .map(r => ({
                        code: r.course.code,
                        name: r.course.name,
                        creditHours: r.course.creditHours,
                        grade: r.grade,
                        status: r.status,                  // completed / failed / unattended / current
                        result: r.status === "current" ? "In progress"
                            : r.status === "completed" ? "Passed"
                            : r.status === "failed" ? "Failed" : "Unattended",
                        attemptNumber: r.attemptNumber
                    }))
            }))
            .filter(p => p.results.length);

        // Season summary uses each course's final result in this term (its last period).
        const finalByCourse = new Map();
        for (const r of [...rs].sort((a, b) =>
            Number(a.attemptNumber || 0) - Number(b.attemptNumber || 0) ||
            PERIOD_ORDER[a.assessmentPeriod] - PERIOD_ORDER[b.assessmentPeriod]
        ))
            finalByCourse.set(r.course.code, r);
        const finals = [...finalByCourse.values()];
        const graded = finals.filter(r => r.grade !== null && !isNaN(Number(r.grade)));
        const gradedHours = graded.reduce((a, r) => a + r.course.creditHours, 0);

        return {
            season,
            term: `${season} ${year}`,
            isCurrent: !!term.isActive,
            periods,
            summary: {
                courses: finals.length,
                attemptedHours: finals.reduce((a, r) => a + r.course.creditHours, 0),
                earnedHours: finals.filter(r => r.status === "completed").reduce((a, r) => a + r.course.creditHours, 0),
                // GUC scale: credit-weighted average of final grades in this term (null if nothing graded yet)
                termGpa: gradedHours ? Math.round(graded.reduce((a, r) => a + Number(r.grade) * r.course.creditHours, 0) / gradedHours * 100) / 100 : null
            },
            _key: termKey(term)
        };
    }).sort((a, b) => a._key - b._key).map(({ _key, ...b }) => b);

    return {
        academicYear: year,
        seasons: blocks,
        summary: {
            attemptedHours: blocks.reduce((a, b) => a + b.summary.attemptedHours, 0),
            earnedHours: blocks.reduce((a, b) => a + b.summary.earnedHours, 0)
        }
    };
}

module.exports = { attendedYears, buildTranscript };
