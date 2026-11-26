const { timeToMinutes } = require("./scheduleValidation");
const { teachingPeriodForSlot } = require('./teachingPeriods');
const { bachelorProjectIssues } = require("./bachelorProjectPolicy");
const id = value => value == null ? "" : String(value._id || value);
const seasonOrder = { Winter: 0, Spring: 1, Summer: 2 };
const termOrder = term => Number(String(term?.academicYear || "0").slice(0, 4)) * 10 + (seasonOrder[term?.season] ?? 0);

// Plain-data validation: report every issue instead of throwing on the first one.
function collectAdvisingIssues({ schedule, student, term, records = [], removals = [], extraRequests = [], courses = [], offerings = null }) {
    const issues = [];
    const warnings = [];
    const add = (code, message, course = null) => issues.push({ code, message, courseCode: course?.code || null });
    const catalogue = new Map(courses.map(course => [id(course), course]));
    const items = schedule.courses || [];
    const selected = new Set(items.map(item => id(item.course)));
    const completed = new Set();
    const latest = new Map();
    const periods = { Regular: 0, "First Makeup": 1, "Second Makeup": 2 };
    for (const record of records) {
        if (!record.term || termOrder(record.term) > termOrder(term) || record.status === "current") continue;
        const key = id(record.course);
        const rank = termOrder(record.term) * 1000 + Number(record.attemptNumber || 1) * 10 + (periods[record.assessmentPeriod] || 0);
        if (!latest.has(key) || latest.get(key).rank < rank) latest.set(key, { record, rank });
        if (record.status === "completed") completed.add(key);
    }
    const waived = new Set(removals.filter(request => request.status === "Approved").map(request => id(request.course)));
    for (const [key, { record }] of latest) {
        if (["failed", "unattended"].includes(record.status) && !completed.has(key) && !waived.has(key) && !selected.has(key)) {
            const course = catalogue.get(key);
            // Requirement 63: when the published offerings are known, a mandatory course the
            // student cannot take this term is a warning instead of a blocking issue.
            if (Array.isArray(offerings) && !offerings.some(offering => id(offering.course) === key && offering.isPublished &&
                id(offering.term) === id(term) && (offering.eligibleMajors || []).includes(student.major) &&
                (offering.eligibleSemesters || []).map(Number).includes(Number(student.currentSemester)) &&
                (course?.prerequisites || []).every(prerequisite => completed.has(id(prerequisite))))) {
                warnings.push({ code: "MANDATORY_NOT_OFFERED", message: `Mandatory course ${course?.code || key} cannot be taken this term.`, courseCode: course?.code || null });
                continue;
            }
            add("MISSING_MANDATORY_COURSE", `Add mandatory course ${course?.code || key}, or obtain approval for its removal.`, course);
        }
    }
    if (!items.length && !schedule.bachelorProject) add("EMPTY_SCHEDULE", "Select at least one course.");
    const seen = new Set();
    const sessions = [];
    let selectedHours = 0;
    for (const item of items) {
        const course = item.course;
        if (!course) { add("MISSING_COURSE", "A selected course no longer exists in the catalogue."); continue; }
        const label = course.code;
        if (seen.has(id(course))) add("DUPLICATE_COURSE", `${label} is selected more than once.`, course);
        else selectedHours += Number(course.creditHours || 0);
        seen.add(id(course));
        for (const prerequisite of course.prerequisites || []) {
            if (!completed.has(id(prerequisite))) add("UNMET_PREREQUISITE", `${label}: complete prerequisite ${catalogue.get(id(prerequisite))?.code || id(prerequisite)} first.`, course);
        }
        const offering = item.offering;
        if (!offering) { add("MISSING_OFFERING", `${label}: the course offering no longer exists.`, course); continue; }
        if (id(offering.course) !== id(course)) add("WRONG_COURSE_OFFERING", `${label}: the selected offering belongs to another course.`, course);
        if (id(offering.term) !== id(term)) add("WRONG_TERM", `${label}: the offering belongs to another academic term.`, course);
        if (!offering.isPublished) add("UNPUBLISHED_OFFERING", `${label}: publish its course offering before review.`, course);
        if (!offering.eligibleMajors?.includes(student.major)) add("INELIGIBLE_MAJOR", `${label}: the offering is not available for the student's major.`, course);
        if (!offering.eligibleSemesters?.includes(student.currentSemester)) add("INELIGIBLE_SEMESTER", `${label}: the offering is not available for the student's semester.`, course);
        const slots = offering.slots || [];
        const slotById = new Map(slots.map(slot => [id(slot), slot]));
        const slotIds = (item.selectedSlots || []).map(id);
        const uniqueIds = new Set(slotIds);
        if (slotIds.length !== uniqueIds.size) add("DUPLICATE_SLOT", `${label}: a slot is assigned more than once.`, course);
        if (!slots.length) add("MISSING_REQUIRED_SLOTS", `${label}: no lecture, tutorial or lab slots are configured.`, course);
        for (const type of new Set(slots.map(slot => slot.type))) {
            const chosen = slots.filter(slot => slot.type === type && uniqueIds.has(id(slot)));
            const groups = new Set(chosen.map(slot => slot.groupNumber));
            if (!chosen.length) add("MISSING_REQUIRED_SLOTS", `${label}: assign a ${type} group.`, course);
            else if (groups.size !== 1) add("MULTIPLE_GROUPS", `${label}: select only one ${type} group.`, course);
            else {
                const group = chosen[0].groupNumber;
                if (slots.some(slot => slot.type === type && slot.groupNumber === group && !uniqueIds.has(id(slot)))) add("INCOMPLETE_GROUP", `${label}: assign all sessions of ${type} group ${group}.`, course);
            }
        }
        for (const slotId of uniqueIds) {
            const slot = slotById.get(slotId);
            if (!slot) { add("INVALID_SLOT", `${label}: an assigned slot no longer exists.`, course); continue; }
            const count = Number(slot.assignedStudentCount), capacity = Number(slot.maximumCapacity);
            // A full slot is valid when this student's seat is already reserved.
            if (!Number.isInteger(count) || !Number.isInteger(capacity) || capacity < 1 || count < 1 || count > capacity) add("CAPACITY", `${label}: ${slot.type} group ${slot.groupNumber} has inconsistent or exceeded seat capacity.`, course);
            const start = timeToMinutes(slot.startTime), end = timeToMinutes(slot.endTime);
            if (start == null || end == null || start >= end) add("INVALID_SLOT_TIME", `${label}: ${slot.type} group ${slot.groupNumber} has invalid times.`, course);
            else {
                if (!teachingPeriodForSlot(slot)) add('INVALID_TEACHING_PERIOD', `${label}: ${slot.type} group ${slot.groupNumber} must use a fixed teaching period.`, course);
                sessions.push({ course, slot, start, end });
            }
        }
    }
    for (let i = 0; i < sessions.length; i++) {
        for (let j = i + 1; j < sessions.length; j++) {
            const a = sessions[i], b = sessions[j];
            if (a.slot.day === b.slot.day && a.start < b.end && b.start < a.end) add("TIMETABLE_CLASH", `${a.course.code} ${a.slot.type} clashes with ${b.course.code} ${b.slot.type} on ${a.slot.day}.`);
        }
    }
    const semester = Number(student.currentSemester);
    const standard = semester >= 8 ? 24 : semester === 7 ? 28 : semester >= 5 ? 30 : semester >= 3 ? 34 : Number(schedule.allowedCreditHours || 0);
    const probation = Number(student.gpa) >= 3.7;
    const allowedHours = probation ? Math.ceil(standard * 0.75) : standard;
    const approvedByCourse = new Map();
    let graduating = false;
    if (!probation) {
        for (const request of extraRequests) {
            if (request.requestStatus !== "Approved" || !["Paid", "Deferred to Next Installment"].includes(request.settlementStatus)) continue;
            if (request.eligibilityChecks?.graduatingWithinOneYear) graduating = true;
            for (const entry of request.courses || []) {
                const key = id(entry.course);
                if (selected.has(key)) approvedByCourse.set(key, Math.max(approvedByCourse.get(key) || 0, Math.max(0, Number(entry.hours || 0))));
            }
        }
    }
    const approvedHours = [...approvedByCourse.values()].reduce((sum, hours) => sum + hours, 0);
    const limit = schedule.bachelorProject ? (probation ? 0 : Math.min(34, approvedHours)) :
        probation ? allowedHours : Math.min(34, allowedHours + Math.min(approvedHours, graduating ? 34 : 3));
    issues.push(...bachelorProjectIssues({ schedule, student, term, catalogue: courses, records, approvals: extraRequests }));
    if (selectedHours > limit) add("CREDIT_HOURS", `${selectedHours} selected credit hours exceed the allowed total of ${limit}. Approved extra hours must have a completed payment or installment choice.`);
    return { valid: issues.length === 0, issues, warnings, selectedCreditHours: selectedHours, allowedCreditHours: schedule.bachelorProject ? limit : allowedHours,
        approvedExtraCreditHours: schedule.bachelorProject ? limit : Math.max(0, limit - allowedHours), maximumCreditHours: limit };
}

async function validateAdvisingSchedule(schedule, student, term, session = null) {
    const AcademicRecord = require("../models/AcademicRecord");
    const MandatoryRemovalRequest = require("../models/MandatoryRemovalRequest");
    const ExtraHoursRequest = require("../models/ExtraHoursRequest");
    const Course = require("../models/Course");
    // Sequential reads also support reuse inside a MongoDB transaction.
    const records = await AcademicRecord.find({ student: student._id }).populate("term").session(session).lean();
    const removals = await MandatoryRemovalRequest.find({ student: student._id }).session(session).lean();
    const extraRequests = await ExtraHoursRequest.find({ student: student._id, term: term._id }).session(session).lean();
    const CourseOffering = require("../models/CourseOffering");
    const courses = await Course.find().session(session).lean();
    const offerings = await CourseOffering.find({ term: term._id, isPublished: true }).select("course term isPublished eligibleMajors eligibleSemesters").session(session).lean();
    return collectAdvisingIssues({ schedule, student, term, records, removals, extraRequests, courses, offerings });
}
async function validateProcessing(schedule, student, term, session = null) {
    const validation = await validateAdvisingSchedule(schedule, student, term, session);
    const SlotChangeRequest = require("../models/SlotChangeRequest");
    const MandatoryRemovalRequest = require("../models/MandatoryRemovalRequest");
    const ExtraHoursRequest = require("../models/ExtraHoursRequest");
    const issues = [...validation.issues];
    if (await SlotChangeRequest.exists({ schedule: schedule._id, status: "Pending" }).session(session)) {
        issues.push({ code: "PENDING_SLOT_CHANGE", message: "Resolve pending slot-change requests before processing." });
    }
    if (await MandatoryRemovalRequest.exists({ student: student._id, status: "Pending" }).session(session)) {
        issues.push({ code: "PENDING_REMOVAL", message: "Resolve pending mandatory-course removal approvals before processing." });
    }
    const extraRequests = await ExtraHoursRequest.find({ student: student._id, term: term._id }).session(session).lean();
    if (extraRequests.some(request => request.requestStatus === "Pending")) {
        issues.push({ code: "PENDING_EXTRA_HOURS", message: "Resolve pending extra-hours approvals before processing." });
    }
    if (extraRequests.some(request => request.requestStatus === "Approved" &&
        !["Paid", "Deferred to Next Installment"].includes(request.settlementStatus))) {
        issues.push({ code: "UNSETTLED_EXTRA_HOURS", message: "Complete the approved extra-hours payment or next-installment choice before processing." });
    }
    return { ...validation, valid: issues.length === 0, issues };
}
module.exports = { collectAdvisingIssues, validateAdvisingSchedule, validateProcessing };
