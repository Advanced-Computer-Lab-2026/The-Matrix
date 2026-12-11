// Background jobs (Requirement 121 and swap expiry).
//
// runAdvisingDeadlineReminders() reminds Advisors and Coordinators before the
// advising deadline about assigned advising schedules that are still open
// (not yet Processed). Reminders go out once per window (7, 3 and 1 days
// before the deadline); dedupe keys make repeated runs harmless, so the job
// can run every hour and be triggered manually for a demo.

const AcademicTerm = require("../models/AcademicTerm");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const { TYPES, notifyUsers, notifyRoles } = require("./notify");

const DAY = 24 * 60 * 60 * 1000;
const REMINDER_WINDOWS_DAYS = [1, 3, 7];
const JOB_INTERVAL = 60 * 60 * 1000;

function idOf(value) {
    return value ? String(value._id || value) : null;
}

// The smallest window that the remaining time falls into, or null.
function reminderWindow(deadline, now) {
    const remaining = deadline.getTime() - now.getTime();
    if (remaining <= 0) return null;
    return REMINDER_WINDOWS_DAYS.find(days => remaining <= days * DAY) ?? null;
}

function describe(students, limit = 5) {
    const ids = students.map(student => student.studentId);
    const shown = ids.slice(0, limit).join(", ");
    return ids.length > limit ? `${shown} and ${ids.length - limit} more` : shown;
}

function whenText(deadline, now) {
    const days = Math.ceil((deadline.getTime() - now.getTime()) / DAY);
    return days <= 1 ? "within 24 hours" : `in ${days} days`;
}

async function runAdvisingDeadlineReminders({ now = new Date(), force = false } = {}) {
    const summary = { terms: 0, advisorsNotified: 0, coordinatorsNotified: 0, openSchedules: 0 };
    const terms = await AcademicTerm.find({ isActive: true }).lean();

    for (const term of terms) {
        const deadline = term.advisingDeadline ? new Date(term.advisingDeadline) : null;
        if (!deadline || Number.isNaN(deadline.getTime()) || deadline <= now) continue;

        let window = reminderWindow(deadline, now);
        if (!window && !force) continue;
        // A manual run outside the windows sends a one-off reminder for that day.
        const windowKey = window ? `${window}d` : `manual-${now.toISOString().slice(0, 10)}`;
        summary.terms += 1;

        const students = await Student.find({ studentType: "advising", assignedAdvisor: { $ne: null } })
            .select("studentId assignedAdvisor").lean();
        const processed = await Schedule.find({
            term: term._id,
            student: { $in: students.map(student => student._id) },
            status: "Processed"
        }).select("student").lean();
        const processedIds = new Set(processed.map(schedule => idOf(schedule.student)));
        const open = students.filter(student => !processedIds.has(idOf(student._id)));
        summary.openSchedules += open.length;
        if (open.length === 0) continue;

        const byAdvisor = new Map();
        for (const student of open) {
            const key = idOf(student.assignedAdvisor);
            if (!byAdvisor.has(key)) byAdvisor.set(key, []);
            byAdvisor.get(key).push(student);
        }

        const deadlineText = deadline.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" });
        for (const [advisorId, list] of byAdvisor) {
            summary.advisorsNotified += await notifyUsers([advisorId], {
                type: TYPES.ADVISING_DEADLINE_REMINDER,
                title: "Advising deadline reminder",
                message: `The advising deadline is ${whenText(deadline, now)} (${deadlineText}). `
                    + `${list.length} of your assigned schedule${list.length === 1 ? " is" : "s are"} still open: ${describe(list)}.`,
                relatedEntityType: "AcademicTerm",
                relatedEntityId: term._id,
                dedupeKey: `advising-reminder:${term._id}:${windowKey}`
            });
        }

        summary.coordinatorsNotified += await notifyRoles(["coordinator"], {
            type: TYPES.ADVISING_DEADLINE_REMINDER,
            title: "Advising deadline reminder",
            message: `The advising deadline is ${whenText(deadline, now)} (${deadlineText}). `
                + `${open.length} assigned advising schedule${open.length === 1 ? " is" : "s are"} still open across ${byAdvisor.size} advisor${byAdvisor.size === 1 ? "" : "s"}.`,
            relatedEntityType: "AcademicTerm",
            relatedEntityId: term._id,
            dedupeKey: `advising-reminder:${term._id}:${windowKey}`
        });
    }
    return summary;
}

async function expireSwapsForActiveTerms(now = new Date()) {
    // Required lazily to avoid a circular import with the swap controller.
    const { expireOverdueSwaps } = require("../controllers/swapController");
    let expired = 0;
    for (const term of await AcademicTerm.find({ isActive: true })) {
        expired += await expireOverdueSwaps(term, now);
    }
    return expired;
}

async function runAll() {
    const jobs = {
        summerRequests: () => process.env.SUMMER_REQUESTS_ENABLED === 'true'
            ? require('./summerNotifications').runSummerNotifications() : { disabled: true },
        reminders: runAdvisingDeadlineReminders,
        backOnTrackReminders: () => require("./backOnTrack").sendOfferReminders(),
        savedJobReminders: () => require("./jobReminders").runSavedJobReminders(),
        expiredSwaps: expireSwapsForActiveTerms,
        financialReversals: () => require('./coordinatorNotifications').runFinancialReversalAlerts(),
        probationWarnings: () => require('./probationService').checkAndSendProbationWarnings()
    };
    const results = {};
    for (const [name, work] of Object.entries(jobs)) {
        try { results[name] = await work(); }
        catch (error) { console.error(`Scheduled job ${name} failed:`, error.message); results[name] = { failed: true }; }
    }
    return results;
}

let timer = null;
function startScheduledJobs() {
    if (timer || process.env.SCHEDULED_JOBS_DISABLED === "true") return;
    setTimeout(runAll, 15 * 1000).unref();
    timer = setInterval(runAll, JOB_INTERVAL);
    timer.unref();
}

module.exports = {
    reminderWindow,
    runAdvisingDeadlineReminders,
    expireSwapsForActiveTerms,
    runAll,
    startScheduledJobs
};
