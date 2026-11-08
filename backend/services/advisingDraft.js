const AcademicRecord = require("../models/AcademicRecord");
const MandatoryRemovalRequest = require("../models/MandatoryRemovalRequest");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const SchedulingPreference = require("../models/SchedulingPreference");
const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const Schedule = require("../models/Schedule");
const { validateScheduleItems } = require("./scheduleValidation");

const idOf = value => String(value?._id || value);
const plain = value => value?.toObject ? value.toObject({ virtuals: true }) : value;
function fail(message, status = 409) { throw Object.assign(new Error(message), { status }); }

function creditAllowance(student) {
    const semester = Number(student.currentSemester);
    if (!Number.isInteger(semester) || semester < 3) {
        fail("The advising credit-hour allowance is configured for semester 3 onward");
    }
    const standard = semester <= 4 ? 34 : semester <= 6 ? 30 : semester === 7 ? 28 : 24;
    const probation = student.academicStanding === "Probation" || Number(student.gpa) >= 3.7;
    return { standard, probation, allowed: probation ? Math.ceil(standard * 0.75) : standard };
}

function academicPolicy(student, records, removals, approvals) {
    const allowance = creditAllowance(student);
    const completed = new Set(records.filter(record => record.status === "completed").map(record => idOf(record.course)));
    const removed = new Set(removals.map(request => idOf(request.course)));
    const mandatory = new Set(records.filter(record => ["failed", "unattended"].includes(record.status))
        .map(record => idOf(record.course)).filter(id => !completed.has(id) && !removed.has(id)));
    const extraByCourse = new Map();
    let maximumApprovedTotal = allowance.allowed;
    if (!allowance.probation) {
        for (const approval of approvals) {
            if (approval.requestStatus !== "Approved" || !["Paid", "Deferred to Next Installment"].includes(approval.settlementStatus)) continue;
            const maximum = Number(approval.eligibilityChecks?.maximumAllowedHours);
            if (!Number.isFinite(maximum) || maximum <= allowance.allowed) continue;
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
    return { ...allowance, completed, mandatory, extraByCourse, maximumApprovedTotal };
}

function validateCreditHours(items, policy) {
    let selectedCreditHours = 0, settledExtra = 0;
    for (const item of items) {
        const hours = Number(item.course?.creditHours);
        if (!Number.isFinite(hours) || hours < 0) fail("A selected course has invalid credit hours");
        selectedCreditHours += hours;
        settledExtra += Math.min(hours, policy.extraByCourse.get(idOf(item.course)) || 0);
    }
    const allowedCreditHours = Math.min(policy.allowed + settledExtra, policy.maximumApprovedTotal, 34);
    if (selectedCreditHours > allowedCreditHours) fail("Selected credit hours exceed the allowance and settled extra hours");
    return { selectedCreditHours, allowedCreditHours };
}

async function assertSettledCreditHours(schedule, student, term, session) {
    const approvals = await ExtraHoursRequest.find({ student: student._id, term: term._id, requestStatus: "Approved" }).session(session);
    return validateCreditHours(schedule.courses, academicPolicy(student, [], [], approvals));
}

function courseIssues(course, offering, student, term, policy) {
    const issues = [];
    if (policy.completed.has(idOf(course))) issues.push("Course is already completed");
    if (!(course.majors || []).includes(student.major)) issues.push("Course is unavailable for this major");
    if (!(course.offeringSeasons || []).includes(term.season)) issues.push("Course is unavailable in this season");
    const semester = course.recommendedSemestersByMajor?.[student.major] ?? course.recommendedSemester;
    if (!policy.mandatory.has(idOf(course)) && Number(semester) > Number(student.currentSemester)) {
        issues.push("Course is ahead of the student's semester progression");
    }
    if ((course.prerequisites || []).some(prerequisite => !policy.completed.has(idOf(prerequisite)))) {
        issues.push("Course prerequisites have not been completed");
    }
    if (!offering.isPublished || idOf(offering.term) !== idOf(term)) issues.push("A published offering in this term is required");
    if (!(offering.eligibleMajors || []).includes(student.major) ||
        !(offering.eligibleSemesters || []).map(Number).includes(Number(student.currentSemester))) {
        issues.push("Offering is unavailable for this major or semester");
    }
    return issues;
}

async function loadDraftContext(student, term, session = null) {
    const queries = [
        AcademicRecord.find({ student: student._id }).session(session),
        MandatoryRemovalRequest.find({ student: student._id, status: "Approved", $or: [{ term: term._id }, { term: null }] }).session(session),
        ExtraHoursRequest.find({ student: student._id, term: term._id, requestStatus: "Approved" }).session(session),
        SchedulingPreference.findOne({ student: student._id, term: term._id }).session(session),
        Course.find({}).session(session),
        CourseOffering.find({ term: term._id, isPublished: true }).populate("course").session(session),
        Schedule.findOne({ student: student._id, term: term._id }).session(session)
    ];
    // The MongoDB driver does not support parallel operations in a transaction.
    const results = [];
    if (session) { for (const query of queries) results.push(await query); }
    else results.push(...await Promise.all(queries));
    const [records, removals, approvals, preference, catalogue, offerings, schedule] = results;
    const policy = academicPolicy(student, records, removals, approvals);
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
    return { student, term, policy, catalogue, offerings, schedule, occupancy, preferences };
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
    const { allowedCreditHours } = validateCreditHours(items, policy);
    const selected = new Set(items.map(item => idOf(item.course)));
    const missingMandatory = [...policy.mandatory].filter(id => !selected.has(id));
    // Partial drafts may select mandatory courses incrementally, but a replacement
    // array (even []) cannot remove an already selected mandatory course.
    if ((context.schedule?.courses || []).some(item =>
        policy.mandatory.has(idOf(item.course)) && !selected.has(idOf(item.course)))) {
        fail("A mandatory course can only be removed through an approved removal request");
    }
    if (missingMandatory.length && items.some(item => !policy.mandatory.has(idOf(item.course)))) {
        fail("Select all mandatory courses before adding other courses");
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
    const validationIssues = missingMandatory.map(id => {
        const course = context.catalogue.find(course => idOf(course) === id);
        return `Missing mandatory course: ${course?.code || id}`;
    });
    if (!items.length) validationIssues.push("Select at least one course before sending the schedule for review");
    for (const item of items) {
        try {
            validateScheduleItems([item], { requireComplete: true, requirePublished: true, errorStatus: 409 });
        } catch (error) { validationIssues.push(`${item.course.code}: ${error.message}`); }
    }
    return { items, validationIssues, selectedCreditHours: validation.selectedCreditHours,
        allowedCreditHours, extraCreditHours: Math.max(0, validation.selectedCreditHours - policy.allowed) };
}

function draftResponse(context) {
    const { policy, student, term, schedule, preferences } = context;
    let validationIssues = [];
    try { validationIssues = prepareDraft(context, schedule?.courses || []).validationIssues; }
    catch (error) { validationIssues = [error.message]; }
    return {
        studentId: student.studentId, term: plain(term), schedule: plain(schedule) || null,
        policyVersion: Number(student.advisingRevision || 0),
        allowance: { standard: policy.standard, allowed: policy.allowed, probation: policy.probation },
        preferences, validationIssues,
        mandatoryCourses: context.catalogue.filter(course => policy.mandatory.has(idOf(course)))
            .map(course => ({ _id: course._id, code: course.code, name: course.name, creditHours: course.creditHours })),
        offerings: context.offerings.map(offering => ({
            ...plain(offering), mandatory: policy.mandatory.has(idOf(offering.course)),
            eligibilityIssues: courseIssues(offering.course, offering, student, term, policy),
            slots: offering.slots.map(slot => ({ ...plain(slot),
                // Seats available to THIS student include their current reservation.
                remainingCapacity: Math.max(0, Number(slot.maximumCapacity) -
                    (context.occupancy.get(`${idOf(offering)}:${idOf(slot)}`)?.size || 0))
            }))
        }))
    };
}

module.exports = { idOf, creditAllowance, academicPolicy, validateCreditHours, assertSettledCreditHours, courseIssues, loadDraftContext, prepareDraft, draftResponse };
