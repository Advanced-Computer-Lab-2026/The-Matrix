const { termKey, recordKey } = require("../utils/academicHistory");
const idOf = value => String(value?._id || value || "");
const codeOf = course => String(course.code || "").replace(/\s+/g, "").toUpperCase();
// All four appear under "English courses" in the workbook's curriculum.
const ENGLISH_CODES = ["AS102", "SM101", "CPS402", "RPW401"];
const isEnglish = course => ENGLISH_CODES.includes(codeOf(course)) ||
    /^(ENG|ENGL|RPW)\d/.test(codeOf(course)) || /\benglish\b|research paper writing/i.test(course.name || "");
const semesterFor = (course, major) => Number(course.recommendedSemestersByMajor?.[major] ?? course.recommendedSemester);
const describe = (course, status) => ({ _id: course._id, code: course.code, name: course.name, status });

function bachelorProjectEligibility(student, catalogue, records, term) {
    const issues = [];
    const missingInformation = [];
    if (!["CSEN", "DMET"].includes(student.major)) missingInformation.push("A declared CSEN or DMET major is required.");
    const courses = catalogue.filter(course => (course.majors || []).includes(student.major));
    const firstSix = courses.filter(course => semesterFor(course, student.major) >= 1 && semesterFor(course, student.major) <= 6);
    const english = courses.filter(isEnglish);
    const missingEnglishCodes = ENGLISH_CODES.filter(code => !english.some(course => codeOf(course) === code));
    const missingSemesters = [1, 2, 3, 4, 5, 6].filter(semester => !firstSix.some(course => semesterFor(course, student.major) === semester));
    if (missingSemesters.length) missingInformation.push(`Curriculum data is missing for semesters: ${missingSemesters.join(", ")}.`);
    if (missingEnglishCodes.length) missingInformation.push(`English curriculum data is missing: ${missingEnglishCodes.join(", ")}.`);

    const completed = new Set();
    const latest = new Map();
    const current = new Set();
    const missingTerms = new Set();
    const required = [...new Map([...firstSix, ...english].map(course => [idOf(course), course])).values()];
    for (const record of records) {
        // The details view is scoped to a term. Future results cannot prove eligibility.
        const key = idOf(record.course);
        if (!record.term?.academicYear || !Number.isFinite(termKey(record.term))) { missingTerms.add(key); continue; }
        if (termKey(record.term) > termKey(term)) continue;
        if (record.status === "current") { current.add(key); continue; }
        if (record.status === "completed") completed.add(key);
        const rank = recordKey({ ...record, attemptNumber: record.attemptNumber || 1, assessmentPeriod: record.assessmentPeriod || "Regular" });
        if (!latest.has(key) || latest.get(key).rank < rank) latest.set(key, { status: record.status, rank });
    }
    // Requirement 59 has two answers: Eligible or Not eligible. A required course with no result has
    // simply not been completed ("not taken"), so it makes the student not eligible; it is not missing data.
    // Only a record whose term is unknown leaves a course genuinely undetermined.
    const statusOf = course => completed.has(idOf(course)) ? "completed" : latest.get(idOf(course))?.status ||
        (current.has(idOf(course)) ? "current" : missingTerms.has(idOf(course)) ? "unknown" : "not taken");
    const missingRecords = required.filter(course => statusOf(course) === "unknown").map(course => describe(course, "unknown"));
    if (missingRecords.length) missingInformation.push(`Academic-term information is missing from records for: ${missingRecords.map(course => course.code).join(", ")}.`);
    const remainingCourses = firstSix.filter(course => !completed.has(idOf(course)))
        .map(course => describe(course, statusOf(course)));
    const incompleteEnglish = english.filter(course => !completed.has(idOf(course)))
        .map(course => describe(course, statusOf(course)));
    const failedCourseException = remainingCourses.length >= 1 && remainingCourses.length <= 2 &&
        remainingCourses.every(course => course.status === "failed") && incompleteEnglish.length === 0;
    const knownIncompleteEnglish = incompleteEnglish.filter(course => course.status !== "unknown");
    if (knownIncompleteEnglish.length) issues.push(`Complete all English courses, including RPW: ${knownIncompleteEnglish.map(course => course.code).join(", ")}.`);
    if (remainingCourses.some(course => course.status !== "unknown") && !failedCourseException) issues.push("Complete semesters 1–6. Only one or two failed courses may remain, and all English courses must be complete.");
    // A definite reason (a course not completed, English incomplete) makes the student not eligible even when
    // other data is missing; "Cannot determine" is left only for real data gaps with no definite reason.
    const eligible = issues.length ? false : missingInformation.length ? null : true;
    return { eligible, determined: eligible !== null, status: eligible === null ? "Cannot determine eligibility" : eligible ? "Eligible" : "Not eligible",
        failedCourseException: eligible === true && failedCourseException,
        remainingCourses, incompleteEnglish, missingEnglishCodes, missingSemesters, missingRecords, missingInformation, issues };
}

module.exports = { bachelorProjectEligibility };
