// Graduation-plan rules shared by Requirements 103-109 and 115.
//
// The functions are split in two layers so the logic can be unit-tested
// without a database:
//   1. PURE functions (buildPlanningContext, validatePlan, earliestPlacement ...)
//      work on plain data.
//   2. loadPlanningContext() is the only function that talks to MongoDB. It
//      loads the data and hands it to buildPlanningContext().
//
// "The next Winter, Spring or Summer term" = the active term and the two terms
// after it. That is exactly one Winter, one Spring and one Summer, and it matches
// the one-year rule the Coordinator applies when accepting a plan (Req 113).

const mongoose = require("mongoose");
const AcademicRecord = require("../models/AcademicRecord");
const AcademicTerm = require("../models/AcademicTerm");
const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const { buildAcademicHistory } = require("../utils/academicHistory");
const { creditAllowance } = require("./advisingDraft");

const SEASONS = ["Winter", "Spring", "Summer"];
const SEASON_ORDER = { Winter: 0, Spring: 1, Summer: 2 };
const MAX_TOTAL_HOURS = 34;

const idOf = value => (value == null ? "" : String(value._id || value));
const termLabel = term => `${term.season} ${term.academicYear}`;

function fail(status, message, errors) {
    throw Object.assign(new Error(message), { status, ...(errors ? { errors } : {}) });
}

// Chronological position of a term: academic year "2026/2027" starts with
// Winter 2026, followed by Spring and Summer 2027.
function termIndex({ academicYear, season } = {}) {
    const match = /^(\d{4})\/(\d{4})$/.exec(String(academicYear || ""));
    if (!match || !(season in SEASON_ORDER)) return null;
    return Number(match[1]) * 3 + SEASON_ORDER[season];
}

// The three terms a plan may use, oldest first. Empty when no term is active.
function upcomingTerms(terms) {
    const indexed = terms
        .map(term => ({ term, index: termIndex(term) }))
        .filter(item => item.index !== null)
        .sort((a, b) => a.index - b.index);
    const active = indexed.find(item => item.term.isActive);
    if (!active) return { upcoming: [], activeIndex: null };
    return {
        upcoming: indexed
            .filter(item => item.index >= active.index && item.index <= active.index + 2)
            .map(item => item.term),
        activeIndex: active.index
    };
}

// Credit-hour limit for one planned term: the standard allowance, or the higher
// limit of an approved and settled extra-hours request for that term.
function termCreditLimit(student, term, approvals) {
    const allowance = creditAllowance(student); // throws before semester 3
    let limit = allowance.allowed;
    if (!allowance.probation) {
        for (const approval of approvals) {
            if (idOf(approval.term) !== idOf(term)) continue;
            if (approval.requestStatus !== "Approved") continue;
            if (!["Paid", "Deferred to Next Installment"].includes(approval.settlementStatus)) continue;
            const maximum = Number(approval.eligibilityChecks?.maximumAllowedHours);
            if (Number.isFinite(maximum)) limit = Math.max(limit, Math.min(MAX_TOTAL_HOURS, maximum));
        }
    }
    return limit;
}

/**
 * Turns raw data into everything the rules need.
 * @param student    { studentId, major, currentSemester, gpa, ... }
 * @param records    the student's academic records, course and term populated
 * @param courses    the full course catalogue
 * @param terms      every academic term
 * @param offerings  PUBLISHED offerings of the upcoming terms ({ term, course })
 * @param approvals  the student's approved extra-hours requests
 */
function buildPlanningContext({ student, records, courses, terms, offerings = [], approvals = [] }) {
    const history = buildAcademicHistory({ student, records, courses, terms });
    const courseById = new Map(courses.map(course => [idOf(course), course]));
    const courseByCode = new Map(courses.map(course => [course.code, course]));
    const idsOfCodes = list => new Set(list.map(item => idOf(courseByCode.get(item.code))).filter(Boolean));

    const completedIds = idsOfCodes(history.completedCourses);
    const currentIds = idsOfCodes(history.currentCourses);

    const remaining = history.remainingCourses
        .filter(item => item.kind === "course")
        .map(item => ({ ...item, course: courseByCode.get(item.code) }))
        .filter(item => item.course);
    const electiveSlots = history.remainingCourses.filter(item => item.kind === "elective_slot").length;

    const electiveChoices = electiveSlots === 0 ? [] : courses.filter(course =>
        course.courseType === "elective"
        && !completedIds.has(idOf(course)) && !currentIds.has(idOf(course))
        && (student.major === "undeclared" || (course.majors || []).includes(student.major)));

    // Only these courses may appear in a plan.
    const allowedIds = new Set([...remaining.map(item => idOf(item.course)), ...electiveChoices.map(idOf)]);

    const { upcoming, activeIndex } = upcomingTerms(terms);
    const published = new Map(upcoming.map(term => [idOf(term), new Set()]));
    for (const offering of offerings) published.get(idOf(offering.term))?.add(idOf(offering.course));

    const limits = new Map(upcoming.map(term => [idOf(term), termCreditLimit(student, term, approvals)]));

    return {
        courseById,
        termsByKey: new Map(terms.map(term => [`${term.academicYear}:${term.season}`, term])),
        completedIds,
        currentIds,
        remaining,
        failed: remaining.filter(item => item.reason === "failed"),
        electiveSlots,
        electiveChoices,
        allowedIds,
        upcoming,
        activeIndex,
        published,
        limits
    };
}

// Checks the shape of the request body (400 errors) and returns a clean list.
// Terms without courses are dropped so an unfinished draft can still be saved.
function parsePlannedTerms(raw) {
    if (!Array.isArray(raw)) fail(400, "plannedTerms must be a list of terms");
    const result = [];
    for (const entry of raw) {
        const { season, academicYear, courses } = entry || {};
        if (!SEASONS.includes(season) || typeof academicYear !== "string") {
            fail(400, "Each planned term needs a valid season and academic year");
        }
        if (!Array.isArray(courses)) fail(400, "Each planned term needs a list of courses");
        const ids = courses.map(String);
        if (ids.some(id => !mongoose.isValidObjectId(id))) fail(400, "Each planned term must contain valid course IDs");
        if (ids.length) result.push({ season, academicYear, courses: ids });
    }
    return result;
}

// Same shape as parsePlannedTerms, built from a saved plan document.
function normalizeSavedTerms(plannedTerms = []) {
    return plannedTerms.map(term => ({
        season: term.season,
        academicYear: term.academicYear,
        courses: (term.courses || []).map(idOf)
    }));
}

/**
 * Returns a list of { code, message } issues; an empty list means the plan is valid.
 *   - Always checked (create, update, submit): terms, remaining courses, season,
 *     published offering, prerequisite order, credit-hour limit, no duplicates.
 *   - requireComplete (submit, Req 107): every remaining course is assigned, unless
 *     it is the single failed course covered by an APPROVED exit exam.
 * @param plannedTerms [{ season, academicYear, courses: [courseId] }]
 * @param exitExam     the ExitExamRequest linked to the plan, or null
 */
function validatePlan(context, plannedTerms, { requireComplete = false, exitExam = null } = {}) {
    const issues = [];
    const add = (code, message) => issues.push({ code, message });
    const upcomingIds = new Set(context.upcoming.map(idOf));

    // Pass 1: resolve terms and courses, and find duplicates.
    const seenTerms = new Set();
    const plannedAt = new Map(); // courseId -> term index
    const resolved = [];
    for (const entry of plannedTerms) {
        const key = `${entry.academicYear}:${entry.season}`;
        if (seenTerms.has(key)) { add("DUPLICATE_TERM", `${entry.season} ${entry.academicYear} appears more than once`); continue; }
        seenTerms.add(key);
        const term = context.termsByKey.get(key);
        if (!term) { add("TERM_NOT_FOUND", `${entry.season} ${entry.academicYear} does not exist`); continue; }
        if (!upcomingIds.has(idOf(term))) {
            add("TERM_NOT_UPCOMING", `${termLabel(term)} is not one of the next Winter, Spring or Summer terms`);
            continue;
        }
        const index = termIndex(term);
        const courses = [];
        for (const courseId of entry.courses) {
            const course = context.courseById.get(courseId);
            if (!course) { add("COURSE_NOT_FOUND", "A selected course does not exist"); continue; }
            if (plannedAt.has(courseId)) { add("DUPLICATE_COURSE", `${course.code} is assigned to more than one term`); continue; }
            plannedAt.set(courseId, index);
            courses.push(course);
        }
        resolved.push({ term, index, courses });
    }

    // Pass 2: rules for every planned course and every term.
    for (const { term, index, courses } of resolved) {
        let hours = 0;
        for (const course of courses) {
            const courseId = idOf(course);
            hours += Number(course.creditHours) || 0;

            if (!context.allowedIds.has(courseId)) {
                add("COURSE_NOT_REMAINING", `${course.code} is not one of the student's remaining courses`);
            }
            if (!(course.offeringSeasons || []).includes(term.season)) {
                add("NOT_OFFERED_IN_SEASON", `${course.code} is only offered in ${(course.offeringSeasons || []).join(", ")}, not in ${term.season}`);
            } else if (!context.published.get(idOf(term))?.has(courseId)) {
                add("UNPUBLISHED_OFFERING", `${course.code} has no published offering in ${termLabel(term)}`);
            }
            for (const prerequisite of course.prerequisites || []) {
                const prerequisiteId = idOf(prerequisite);
                const satisfied = context.completedIds.has(prerequisiteId)
                    // A course being taken now is finished before every later term.
                    || (context.currentIds.has(prerequisiteId) && index > context.activeIndex)
                    // A planned prerequisite must be in a strictly earlier term.
                    || (plannedAt.has(prerequisiteId) && plannedAt.get(prerequisiteId) < index);
                if (!satisfied) {
                    const name = context.courseById.get(prerequisiteId)?.code || "a prerequisite";
                    add("UNMET_PREREQUISITE", `${course.code} needs ${name} to be completed or planned in an earlier term`);
                }
            }
        }
        const limit = context.limits.get(idOf(term));
        if (limit != null && hours > limit) {
            add("CREDIT_LIMIT", `${termLabel(term)} has ${hours} credit hours, above the limit of ${limit}`);
        }
    }

    if ( exitExam && plannedAt.has(idOf(exitExam.course)) ) {
        const examCourse = context.courseById.get(idOf(exitExam.course));
        add("EXIT_EXAM_COURSE_PLANNED", `${examCourse?.code || "The exit-exam course"} is covered by an exit-exam request and cannot also be assigned to a term`);
    }

    if (requireComplete) {
        const approvedExitCourse = exitExam?.status === "Approved" ? idOf(exitExam.course) : null;
        if (!plannedAt.size && !approvedExitCourse) add("EMPTY_PLAN", "The plan has no courses");
        const missing = context.remaining.filter(item =>
            !plannedAt.has(idOf(item.course)) && idOf(item.course) !== approvedExitCourse);
        if (missing.length) {
            const unapproved = exitExam && exitExam.status !== "Approved"
                ? ` The exit-exam request is ${String(exitExam.status).toLowerCase()}, so it cannot replace a course yet.`
                : "";
            add("MISSING_COURSES", `Every remaining course must be assigned to a term. Missing: ${missing.map(item => item.code).join(", ")}.${unapproved}`);
        }
        if (approvedExitCourse && !(context.failed.length === 1 && idOf(context.failed[0].course) === approvedExitCourse)) {
            add("EXIT_EXAM_MISMATCH", "An exit exam can only replace the student's single remaining failed course");
        }

        const plannedElectives = [...plannedAt.keys()]
            .filter(id => context.courseById.get(id)?.courseType === "elective").length;
        if (plannedElectives < context.electiveSlots) {
            add("MISSING_ELECTIVES", `${context.electiveSlots - plannedElectives} elective slot(s) are still unassigned`);
        }
    }
    return issues;
}

/**
 * Earliest term index at which `course` could still be taken, or null when it
 * cannot be placed in any of the upcoming terms (used by Req 108).
 */
function earliestPlacement(context, course, visiting = new Set()) {
    const courseId = idOf(course);
    if (visiting.has(courseId)) return null;
    visiting.add(courseId);

    let notBefore = -Infinity;
    for (const prerequisite of course.prerequisites || []) {
        const prerequisiteId = idOf(prerequisite);
        if (context.completedIds.has(prerequisiteId)) continue;
        if (context.currentIds.has(prerequisiteId)) { notBefore = Math.max(notBefore, context.activeIndex + 1); continue; }
        const remainingPrerequisite = context.remaining.find(item => idOf(item.course) === prerequisiteId);
        if (!remainingPrerequisite) return null;
        const earliest = earliestPlacement(context, remainingPrerequisite.course, visiting);
        if (earliest === null) return null;
        notBefore = Math.max(notBefore, earliest + 1);
    }
    for (const term of context.upcoming) {
        const index = termIndex(term);
        if (index >= notBefore
            && (course.offeringSeasons || []).includes(term.season)
            && context.published.get(idOf(term))?.has(courseId)) return index;
    }
    return null;
}

// The exit-exam rule (Req 108): exactly one remaining failed course that cannot
// be placed in the upcoming terms. Returns { eligible, course, reason }.
function exitExamEligibility(context) {
    if (context.failed.length !== 1) {
        return {
            eligible: false, course: null,
            reason: context.failed.length === 0
                ? "The student has no remaining failed course."
                : `The student has ${context.failed.length} remaining failed courses. An exit exam is only possible when exactly one remains.`
        };
    }
    const course = context.failed[0].course;
    const placement = earliestPlacement(context, course);
    if (placement !== null) {
        const term = context.upcoming.find(item => termIndex(item) === placement);
        return {
            eligible: false, course,
            reason: `${course.code} can still be taken in ${termLabel(term)}. Place it in the graduation plan instead.`
        };
    }
    return { eligible: true, course, reason: null };
}

// What the planning screen needs, in plain JSON.
function describeContext(context) {
    const placeableTermIds = course => context.upcoming
        .filter(term => (course.offeringSeasons || []).includes(term.season)
            && context.published.get(idOf(term))?.has(idOf(course)))
        .map(idOf);
    const summary = (course, extra = {}) => ({
        _id: idOf(course), code: course.code, name: course.name, creditHours: course.creditHours,
        offeringSeasons: course.offeringSeasons,
        prerequisites: (course.prerequisites || []).map(p => context.courseById.get(idOf(p))?.code || String(p)),
        placeableTermIds: placeableTermIds(course),
        ...extra
    });
    return {
        upcomingTerms: context.upcoming.map(term => ({
            _id: idOf(term), academicYear: term.academicYear, season: term.season,
            creditLimit: context.limits.get(idOf(term))
        })),
        remainingCourses: context.remaining.map(item => summary(item.course, { reason: item.reason })),
        electiveSlots: context.electiveSlots,
        electiveChoices: context.electiveChoices.map(course => summary(course)),
        exitExam: (({ eligible, reason, course }) => ({
            eligible,
            reason,
            course: course ? { _id: idOf(course), code: course.code, name: course.name } : null
        }))(exitExamEligibility(context))
    };
}

async function loadPlanningContext(student) {
    const [records, courses, terms, approvals] = await Promise.all([
        AcademicRecord.find({ student: student._id }).populate("course").populate("term").lean(),
        Course.find().lean(),
        AcademicTerm.find().lean(),
        ExtraHoursRequest.find({ student: student._id, requestStatus: "Approved" })
            .select("term requestStatus settlementStatus eligibilityChecks").lean()
    ]);
    const { upcoming } = upcomingTerms(terms);
    const offerings = upcoming.length
        ? await CourseOffering.find({ term: { $in: upcoming.map(idOf) }, isPublished: true }).select("term course").lean()
        : [];
    return buildPlanningContext({
        student,
        // skip records whose course or term was deleted
        records: records.filter(record => record.course && record.term),
        courses, terms, offerings, approvals
    });
}

module.exports = {
    buildPlanningContext,
    loadPlanningContext,
    parsePlannedTerms,
    normalizeSavedTerms,
    validatePlan,
    earliestPlacement,
    exitExamEligibility,
    describeContext,
    upcomingTerms,
    termIndex,
    termLabel,
    fail,
    idOf
};
