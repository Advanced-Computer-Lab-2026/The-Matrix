// Shared notification service (Requirements 5, 117, 119, 120, 121).
//
// Every feature that needs to tell someone about an event calls one of the
// helpers below AFTER its own work has been saved (after the transaction
// commits). A notification failure is logged and swallowed, so it can never
// undo or fail the action that triggered it.

const Notification = require("../models/Notification");
const Student = require("../models/Student");
const User = require("../models/User");

function idOf(value) {
    if (!value) return null;
    return String(value._id || value);
}

function buildDocs(recipientIds, payload) {
    const { type, title, message, relatedEntityType = null, relatedEntityId = null, dedupeKey = null } = payload || {};
    if (!type || !title || !message) {
        throw new Error("A notification needs a type, title and message");
    }
    const unique = [...new Set(recipientIds.map(idOf).filter(Boolean))];
    return unique.map(recipient => ({
        recipient,
        type,
        title,
        message,
        relatedEntityType,
        relatedEntityId: relatedEntityId ? idOf(relatedEntityId) : null,
        // A dedupe key is per recipient, so the same event is never delivered twice.
        dedupeKey: dedupeKey ? `${dedupeKey}:${recipient}` : null
    }));
}

/**
 * Notify one or more users (User IDs or User documents).
 * Returns the number of notifications created; never throws.
 */
async function notifyUsers(recipients, payload) {
    try {
        const list = Array.isArray(recipients) ? recipients : [recipients];
        const docs = buildDocs(list, payload);
        if (docs.length === 0) return 0;
        const created = await Notification.insertMany(docs, { ordered: false });
        return created.length;
    } catch (error) {
        // Duplicate dedupe keys are expected (the event was already delivered).
        if (error?.code === 11000 || error?.writeErrors?.every?.(e => (e.code ?? e.err?.code) === 11000)) {
            return error.insertedDocs?.length ?? error.result?.insertedCount ?? 0;
        }
        console.error("Notification could not be created:", error.message);
        return 0;
    }
}

/**
 * Notify one or more students (Student IDs or Student documents).
 * Notifications are addressed to the student's User account.
 */
async function notifyStudents(students, payload) {
    try {
        const list = (Array.isArray(students) ? students : [students]).filter(Boolean);
        const withUser = list.filter(student => student.user);
        const idsOnly = list.filter(student => !student.user).map(idOf);
        const loaded = idsOnly.length
            ? await Student.find({ _id: { $in: idsOnly } }).select("user").lean()
            : [];
        const userIds = [...withUser, ...loaded].map(student => student.user);
        return notifyUsers(userIds, payload);
    } catch (error) {
        console.error("Student notification could not be created:", error.message);
        return 0;
    }
}

/** Notify every active user with one of the given roles (e.g. all coordinators). */
async function notifyRoles(roles, payload) {
    try {
        const users = await User.find({
            role: { $in: Array.isArray(roles) ? roles : [roles] },
            enrollmentStatus: "active"
        }).select("_id").lean();
        return notifyUsers(users.map(user => user._id), payload);
    } catch (error) {
        console.error("Role notification could not be created:", error.message);
        return 0;
    }
}

/** Notify every active coordinator (Requirement 120). */
async function notifyCoordinators(payload) {
    return notifyRoles(["coordinator"], payload);
}

/** Notify the advisor currently assigned to a student, if any (Requirement 119). */
async function notifyAssignedAdvisor(student, payload) {
    try {
        let advisor = student?.assignedAdvisor;
        if (advisor === undefined && student) {
            const loaded = await Student.findById(idOf(student)).select("assignedAdvisor").lean();
            advisor = loaded?.assignedAdvisor;
        }
        if (!advisor) return 0;
        return notifyUsers([advisor], payload);
    } catch (error) {
        console.error("Advisor notification could not be created:", error.message);
        return 0;
    }
}

// Notification types, so every member uses the same names.
const TYPES = Object.freeze({
    // Normal students (whole-schedule swaps)
    SWAP_OPENED: "swap_opened",
    SWAP_AVAILABLE: "swap_available",
    SWAP_COMPLETED: "swap_completed",
    SWAP_WITHDRAWN: "swap_withdrawn",
    SWAP_EXPIRED: "swap_expired",
    // Advising students
    SCHEDULE_READY_FOR_REVIEW: "schedule_ready_for_review",
    SLOT_CHANGE_DECIDED: "slot_change_decided",
    SCHEDULE_PROCESSED: "schedule_processed",
    SCHEDULE_REOPENED: "schedule_reopened",
    EXTRA_HOURS_DECIDED: "extra_hours_decided",
    PAYMENT_COMPLETED: "payment_completed",
    PAYMENT_FAILED: "payment_failed",
    DEFERRED_CHARGE_CREATED: "deferred_charge_created",
    REFUND_ISSUED: "refund_issued",
    DEFERRED_CHARGE_CANCELLED: "deferred_charge_cancelled",
    GRADUATION_PLAN_DECIDED: "graduation_plan_decided",
    EXIT_EXAM_DECIDED: "exit_exam_decided",
    // Students (job applications)
    JOB_INTERVIEW_SCHEDULED: "job_interview_scheduled",
    JOB_APPLICATION_REJECTED: "job_application_rejected",
    // Advisors
    ADVISOR_ASSIGNED: "advisor_assigned",
    SLOT_CHANGE_SUBMITTED: "slot_change_submitted",
    SLOT_CHANGE_WITHDRAWN: "slot_change_withdrawn",
    // Advisors and coordinators
    ADVISING_DEADLINE_REMINDER: "advising_deadline_reminder",
    // Coordinators (Requirement 120)
    GRADUATION_PLAN_SUBMITTED: "graduation_plan_submitted",
    EXIT_EXAM_REQUESTED: "exit_exam_requested",
    MANDATORY_REMOVAL_REQUESTED: "mandatory_removal_requested",
    EXTRA_HOURS_REQUESTED: "extra_hours_requested",
    FINANCIAL_REVERSAL_REQUESTED: "financial_reversal_requested",
    // Back on Track (Sprint 3)
    SUPPORT_OFFERED: "support_offered",
    SUPPORT_RESPONSE: "support_response",
    COUNSELOR_ASSIGNED: "counselor_assigned",
    COUNSELING_SESSION_BOOKED: "counseling_session_booked",
    COUNSELING_SESSION_CANCELLED: "counseling_session_cancelled",
    SUPPORT_PLAN_UPDATED: "support_plan_updated",
    STUDENT_GRADES_DROPPED: "student_grades_dropped",
    COUNSELOR_RECOMMENDATION: "counselor_recommendation",
    RECOMMENDATION_ANSWERED: "recommendation_answered",
    SUPPORT_CASE_CLOSED: "support_case_closed",
    ADVISING_REASONS_CLEARED: "advising_reasons_cleared"
});

module.exports = {
    TYPES,
    notifyUsers,
    notifyStudents,
    notifyRoles,
    notifyCoordinators,
    notifyAssignedAdvisor
};
