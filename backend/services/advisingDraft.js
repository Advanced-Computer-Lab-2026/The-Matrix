const AcademicRecord = require("../models/AcademicRecord");
const MandatoryRemovalRequest = require("../models/MandatoryRemovalRequest");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const SchedulingPreference = require("../models/SchedulingPreference");
const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const Schedule = require("../models/Schedule");
const { validateScheduleItems } = require("./scheduleValidation");
const { companionCategory, companionSettlements, bachelorProjectIssues } = require("./bachelorProjectPolicy");
const { mandatoryCourseState } = require("./mandatoryCourseCandidates");
const { restrictedPairCourses } = require("./restrictedCoursePairs");
const { removalCases, secondMakeupSelection, secondMakeupEligibility } = require("./mandatoryRemovalPolicy");

const idOf = value => String(value?._id || value);
const plain = value => value?.toObject ? value.toObject({ virtuals: true }) : value;
function fail(message, status = 409) { throw Object.assign(new Error(message), { status }); }

function creditAllowance(student) {
    const semester = Number(student.currentSemester);
    if (!Number.isInteger(semester) || semester < 3) {
        fail("The advising credit-hour allowance is configured for semester 3 onward");
    }
    const standard = semester <= 4 ? 34 : semester <= 6 ? 30 : semester === 7 ? 28 : 24;
    const probation = Number(student.gpa) >= 3.7;
    return { standard, probation, allowed: probation ? Math.ceil(standard * 0.75) : standard };
}

function academicPolicy(student, records, removals, approvals, term = null) {
    const allowance = creditAllowance(student);
    const { completed, uncertainCompletions, mandatory, candidates } = mandatoryCourseState(records, removals, term);
    const extraByCourse = new Map();
    let maximumApprovedTotal = allowance.allowed;
    if (!allowance.probation) {
        for (const approval of approvals) {
            if (approval.requestStatus !== "Approved" || !["Paid", "Deferred to Next Installment"].includes(approval.settlementStatus)) continue;
            const maximum = Number(approval.eligibilityChecks?.maximumAllowedHours);
            if (!Number.isFinite(maximum) || maximum < allowance.allowed ||
                (maximum === allowance.allowed && !approval.eligibilityChecks?.bachelorProject)) continue;
            maximumApprovedTotal = Math.max(maximumApprovedTotal, Math.min(34, maximum));
            for (const item of approval.courses || []) {
                const hours = Number(item.hours);
                if (Number.isFinite(hours) && hours > 0) {
                    const id = idOf(item.course);
                    // Repeated approval records must not multiply the same course's allowance.
                    extraByCourse.set(id, Math.max(extraByCourse.get(id) || 0, hours));
                }
            }
        }
    }
    return { ...allowance, completed, uncertainCompletions, mandatory, candidates, extraByCourse, maximumApprovedTotal };
}

function calculateCreditHours(items, policy, { bachelorProject = false } = {}) {
    let selectedCreditHours = 0, settledExtra = 0;
    for (const item of items) {
        const hours = Number(item.course?.creditHours);
        if (item.course?.creditHours == null || !Number.isFinite(hours) || hours < 0) fail("A selected course has missing or invalid credit hours");
        selectedCreditHours += hours;
        const approved = policy.extraByCourse.get(idOf(item.course)) || 0;
        settledExtra += bachelorProject && approved < hours ? 0 : Math.min(hours, approved);
    }
    const allowedCreditHours = Math.min(bachelorProject ? settledExtra : policy.allowed + settledExtra, policy.maximumApprovedTotal, 34);
    return { selectedCreditHours, allowedCreditHours,
        extraCreditHours: bachelorProject ? selectedCreditHours : Math.max(0, selectedCreditHours - policy.allowed),
        approvedExtraCreditHours: bachelorProject ? allowedCreditHours : Math.max(0, allowedCreditHours - policy.allowed),
        remainingCreditHours: Math.max(0, allowedCreditHours - selectedCreditHours),
        uncoveredCreditHours: Math.max(0, selectedCreditHours - allowedCreditHours) };
}

function validateCreditHours(items, policy, { bachelorProject = false, allowUnsettled = false } = {}) {
    const summary = calculateCreditHours(items, policy, { bachelorProject });
    if (bachelorProject && policy.probation && items.length) fail("Probation students cannot receive extra hours for bachelor-project companion courses");
    const limit = bachelorProject && allowUnsettled ? Math.min(34, Math.max(policy.allowed, policy.maximumApprovedTotal)) : summary.allowedCreditHours;
    if (summary.selectedCreditHours > limit) fail("Selected credit hours exceed the allowance and settled extra hours");
    return { selectedCreditHours: summary.selectedCreditHours, allowedCreditHours: summary.allowedCreditHours };
}

async function assertSettledCreditHours(schedule, student, term, session) {
    const approvals = await ExtraHoursRequest.find({ student: student._id, term: term._id, requestStatus: "Approved" }).session(session);
    if (schedule.bachelorProject && companionSettlements(schedule.courses, approvals, creditAllowance(student).probation).some(item => !item.activated)) {
        fail("Bachelor-project companion courses require approval and settlement of all course hours");
    }
    return validateCreditHours(schedule.courses, academicPolicy(student, [], [], approvals), { bachelorProject: Boolean(schedule.bachelorProject) });
}

function courseIssues(course, offering, student, term, policy) {
    const issues = [];
    if (!course) return ["Course catalogue information is missing"];
    if (policy.completed.has(idOf(course))) issues.push("Course is already completed");
    if (!policy.completed.has(idOf(course)) && policy.uncertainCompletions?.has(idOf(course))) {
        issues.push("Completed course record has missing academic-term information");
    }
    if (!(course.majors || []).includes(student.major)) issues.push("Course is unavailable for this major");
    if (!(course.offeringSeasons || []).includes(term.season)) issues.push("Course is unavailable in this season");
    const semester = course.recommendedSemestersByMajor?.[student.major] ?? course.recommendedSemester;
    if (!policy.mandatory.has(idOf(course))) {
        if (!Number.isInteger(Number(semester)) || Number(semester) < 1) issues.push("Curriculum semester information is missing or invalid for this major");
        else if (Number(semester) > Number(student.currentSemester)) issues.push("Course is ahead of the student's semester progression");
    }
    if ((course.prerequisites || []).some(prerequisite => !policy.completed.has(idOf(prerequisite)))) {
        issues.push("Course prerequisites have not been completed");
    }
    if (policy.bachelorProject && !companionCategory(course)) issues.push("This course is not a permitted bachelor-project companion");
    if (!offering?.isPublished || idOf(offering?.term) !== idOf(term)) issues.push("A published offering in this term is required");
    if (offering && (!(offering.eligibleMajors || []).includes(student.major) ||
        !(offering.eligibleSemesters || []).map(Number).includes(Number(student.currentSemester)))) {
        issues.push("Offering is unavailable for this major or semester");
    }
    return issues;
}

async function loadDraftContext(student, term, session = null) {
    const queries = [
        AcademicRecord.find({ student: student._id }).populate("term").session(session).lean(),
        MandatoryRemovalRequest.find({ student: student._id, status: "Approved", $or: [{ term: term._id }, { term: null }] }).session(session),
        ExtraHoursRequest.find({ student: student._id, term: term._id, requestStatus: "Approved" }).session(session),
        SchedulingPreference.findOne({ student: student._id, term: term._id }).populate("preferences.course", "code name").session(session),
        Course.find({}).session(session),
        CourseOffering.find({ term: term._id, isPublished: true }).populate("course").session(session),
        Schedule.findOne({ student: student._id, term: term._id }).session(session),
        MandatoryRemovalRequest.find({ student: student._id, removalCase: "second_makeup", status: { $in: ["Pending", "Approved"] },
            $or: [{ term: term._id }, { term: null }] }).session(session)
    ];
    // The MongoDB driver does not support parallel operations in a transaction.
    const results = [];
    if (session) { for (const query of queries) results.push(await query); }
    else results.push(...await Promise.all(queries));
    const [records, removals, approvals, preference, catalogue, offerings, schedule, makeupRequests] = results;
    const policy = academicPolicy(student, records, removals, approvals, term);
    policy.bachelorProject = Boolean(schedule?.bachelorProject);
    const occupancy = new Map();
    if (offerings.length) {
        const schedules = await Schedule.find({ "courses.offering": { $in: offerings.map(offering => offering._id) } })
            .select("student courses").session(session);
        for (const existing of schedules) {
            if (idOf(existing.student) === idOf(student)) continue;
            for (const item of existing.courses || []) {
                for (const selectedId of item.selectedSlots || []) {
                    const key = `${idOf(item.offering)}:${idOf(selectedId)}`;
                    if (!occupancy.has(key)) occupancy.set(key, new Set());
                    occupancy.get(key).add(idOf(existing.student));
                }
            }
        }
    }
    const preferences = preference ? plain(preference) : { preferences: [], note: "", lastUpdatedAt: null };
    preferences.preferences = [...(preferences.preferences || [])].sort((a, b) => a.priority - b.priority);
    return { student, term, policy, catalogue, records, approvals, offerings, schedule, occupancy, preferences,
        secondMakeupSelection: secondMakeupSelection(makeupRequests) };
}

// Requirement 63: a mandatory course only has to be selected first when the
// student can actually take it this term. Returns the reasons a mandatory
// course cannot be taken (an empty list means it is available).
function mandatoryUnavailability(context, id) {
    const { student, term, policy } = context;
    const course = context.catalogue.find(course => idOf(course) === id);
    if (!course) return ["Course catalogue information is missing"];
    const offerings = context.offerings.filter(offering => idOf(offering.course) === id);
    if (!offerings.length) return ["No published offering in the selected term"];
    const perOffering = offerings.map(offering => courseIssues(course, offering, student, term, policy));
    return perOffering.some(issues => !issues.length) ? [] : [...new Set(perOffering.flat())];
}

function prepareDraft(context, courses) {
    if (!Array.isArray(courses)) fail("courses must be an array", 400);
    const { student, term, policy, offerings } = context;
    const offeringMap = new Map(offerings.map(offering => [idOf(offering), offering]));
    const items = courses.map(item => {
        if (!item || !Array.isArray(item.selectedSlots)) fail("Every course must include an offering and selectedSlots array", 400);
        const offering = offeringMap.get(idOf(item.offering));
        if (!offering?.course) fail("Only published offerings from the selected term can be scheduled");
        const course = offering.course;
        const issues = courseIssues(course, offering, student, term, policy);
        if (issues.length) fail(`${course.code}: ${issues.join("; ")}`);
        return { course, offering, selectedSlots: item.selectedSlots.map(idOf) };
    });
    const validation = validateScheduleItems(items, {
        term: term._id, major: student.major, semester: student.currentSemester,
        requireComplete: false, requirePublished: true, errorStatus: 409
    });
    const bachelorProject = context.schedule?.bachelorProject;
    const projectIssues = bachelorProjectIssues({ schedule: { bachelorProject, courses: items }, student, term,
        catalogue: context.catalogue, records: context.records || [], approvals: context.approvals || [] });
    const blockingProjectIssues = projectIssues.filter(issue => issue.code !== "BACHELOR_SETTLEMENT");
    if (blockingProjectIssues.length) fail(blockingProjectIssues.map(issue => issue.message).join("; "));
    const settlements = bachelorProject ? companionSettlements(items, context.approvals || [], policy.probation) : [];
    for (const item of items) {
        if (item.selectedSlots.length && settlements.some(entry => entry.courseId === idOf(item.course) && !entry.activated)) {
            fail(`${item.course.code}: settle all companion-course extra hours before assigning teaching groups`);
        }
    }
    const { allowedCreditHours } = validateCreditHours(items, policy, { bachelorProject: Boolean(bachelorProject), allowUnsettled: true });
    const selected = new Set(items.map(item => idOf(item.course)));
    const missingMandatory = [...policy.mandatory].filter(id => !selected.has(id));
    // Partial drafts may select mandatory courses incrementally, but a replacement
    // array (even []) cannot remove an already selected mandatory course.
    if ((context.schedule?.courses || []).some(item =>
        policy.mandatory.has(idOf(item.course)) && !selected.has(idOf(item.course)))) {
        fail("A mandatory course can only be removed through an approved removal request");
    }
    // Mandatory courses that cannot be taken this term (no offering, or not open to
    // this major/semester) are shown as warnings and do not block other courses.
    const unavailable = new Map(missingMandatory.map(id => [id, mandatoryUnavailability(context, id)]));
    const missingAvailable = missingMandatory.filter(id => !unavailable.get(id).length);
    if (missingAvailable.length && items.some(item => !policy.mandatory.has(idOf(item.course)))) {
        fail("Select all mandatory courses offered this term before adding other courses");
    }
    for (const item of items) {
        for (const selectedId of item.selectedSlots) {
            const slot = item.offering.slots.find(slot => idOf(slot) === selectedId);
            const count = context.occupancy.get(`${idOf(item.offering)}:${selectedId}`)?.size || 0;
            if (!Number.isFinite(Number(slot.maximumCapacity)) || count >= Number(slot.maximumCapacity)) {
                fail(`${item.course.code}: the selected ${slot.type} group has no remaining capacity`);
            }
        }
    }
    const validationIssues = missingAvailable.map(id => {
        const course = context.catalogue.find(course => idOf(course) === id);
        return `Missing mandatory course: ${course?.code || id}`;
    });
    const warnings = missingMandatory.filter(id => unavailable.get(id).length).map(id => {
        const course = context.catalogue.find(course => idOf(course) === id);
        return `Mandatory course ${course?.code || id} cannot be taken this term (${unavailable.get(id).join("; ")})`;
    });
    validationIssues.push(...projectIssues.map(issue => issue.message));
    if (!items.length && !bachelorProject) validationIssues.push("Select at least one course before sending the schedule for review");
    for (const item of items) {
        try {
            validateScheduleItems([item], { requireComplete: true, requirePublished: true, errorStatus: 409 });
        } catch (error) { validationIssues.push(`${item.course.code}: ${error.message}`); }
    }
    return { items, validationIssues, warnings, selectedCreditHours: validation.selectedCreditHours,
        allowedCreditHours, extraCreditHours: bachelorProject ? validation.selectedCreditHours : Math.max(0, validation.selectedCreditHours - policy.allowed) };
}

function draftResponse(context) {
    const { policy, student, term, schedule, preferences } = context;
    let validationIssues = [], warnings = [];
    try { ({ validationIssues, warnings } = prepareDraft(context, schedule?.courses || [])); }
    catch (error) { validationIssues = [error.message]; }
    const offerings = context.offerings.map(offering => ({
        ...plain(offering), mandatory: policy.mandatory.has(idOf(offering.course)),
        approvedExtraHours: policy.extraByCourse.get(idOf(offering.course)) || 0,
        eligibilityIssues: courseIssues(offering.course, offering, student, term, policy),
        ...(schedule?.bachelorProject && offering.course ? { companionCategory: companionCategory(offering.course),
            companionSettlement: companionSettlements([{ course: offering.course }], context.approvals || [], policy.probation)[0] } : {}),
        slots: offering.slots.map(slot => ({ ...plain(slot),
            // Seats available to THIS student include their current reservation.
            remainingCapacity: Math.max(0, Number(slot.maximumCapacity) -
                (context.occupancy.get(`${idOf(offering)}:${idOf(slot)}`)?.size || 0))
        }))
    }));
    const exclusionReasons = new Map();
    const publishedCourseIds = new Set(offerings.map(offering => idOf(offering.course)));
    const exclusions = offerings.map(offering => offering.eligibilityIssues);
    for (const course of context.catalogue) {
        if (!publishedCourseIds.has(idOf(course))) exclusions.push(courseIssues(course, null, student, term, policy));
    }
    for (const issues of exclusions) for (const reason of issues) exclusionReasons.set(reason, (exclusionReasons.get(reason) || 0) + 1);
    const eligibilitySummary = { catalogueCourses: context.catalogue.length, publishedOfferings: offerings.length,
        eligibleOfferings: offerings.filter(offering => !offering.eligibilityIssues.length).length,
        exclusionReasons: [...exclusionReasons].map(([reason, count]) => ({ reason, count })) };
    // Recalculate read totals from the saved selections and current policy, never cached totals.
    // Keep saved courses represented even when their offerings are no longer published.
    const savedCourseDetails = (schedule?.courses || []).map(item => {
        const course = context.catalogue.find(course => idOf(course) === idOf(item.course));
        return { _id: idOf(item.offering), course: course ? { _id: course._id, code: course.code,
            name: course.name, creditHours: course.creditHours } : null,
            approvedExtraHours: policy.extraByCourse.get(idOf(item.course)) || 0 };
    });
    let creditHours;
    try { creditHours = calculateCreditHours(savedCourseDetails, policy, { bachelorProject: Boolean(schedule?.bachelorProject) }); }
    catch (error) { creditHours = { selectedCreditHours: null, allowedCreditHours: null, extraCreditHours: null,
        approvedExtraCreditHours: null, remainingCreditHours: null, uncoveredCreditHours: null, issue: error.message }; }
    return {
        studentId: student.studentId, term: plain(term), schedule: plain(schedule) || null,
        policyVersion: Number(student.advisingRevision || 0),
        allowance: { standard: policy.standard, allowed: policy.allowed, probation: policy.probation,
            maximumApprovedTotal: policy.maximumApprovedTotal },
        preferences, validationIssues, warnings, eligibilitySummary, creditHours, savedCourseDetails,
        secondMakeupSelection: context.secondMakeupSelection || secondMakeupSelection(),
        mandatoryCourses: [...policy.mandatory].map(id => {
            const course = context.catalogue.find(course => idOf(course) === id);
            const offerings = context.offerings.filter(offering => idOf(offering.course) === id);
            const eligibilityIssues = !course ? ["Course catalogue information is missing"] : !offerings.length
                ? ["No published offering in the selected term"]
                : [...new Set(offerings.flatMap(offering => courseIssues(course, offering, student, term, policy)))];
            const availableThisTerm = !mandatoryUnavailability(context, id).length;
            const restrictedPairs = restrictedPairCourses(context, id);
            return { _id: id, code: course?.code || id, name: course?.name || "Unavailable course",
                restrictedPairs, secondMakeupEligibility: secondMakeupEligibility(student, id, context.records || []),
                removalCases: removalCases(student, id, context.records || [], restrictedPairs)
                    .filter(reason => reason !== "second_makeup" || (context.secondMakeupSelection?.remaining ?? 2) > 0),
                creditHours: course?.creditHours, academicStatuses: policy.candidates.get(id)?.academicStatuses || [], eligibilityIssues, availableThisTerm };
        }),
        offerings
    };
}

module.exports = { idOf, creditAllowance, academicPolicy, calculateCreditHours, validateCreditHours, assertSettledCreditHours, courseIssues, loadDraftContext, prepareDraft, draftResponse };
