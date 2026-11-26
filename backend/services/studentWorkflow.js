const mongoose = require("mongoose");
const Schedule = require("../models/Schedule");
const SwapRequest = require("../models/SwapRequest");
const ScheduleActivity = require("../models/ScheduleActivity");
const AcademicTerm = require("../models/AcademicTerm");
let ExtraHoursRequest;
let SlotChangeRequest;
let MandatoryRemovalRequest;
try {
    ExtraHoursRequest = require("../models/ExtraHoursRequest");
    SlotChangeRequest = require("../models/SlotChangeRequest");
    MandatoryRemovalRequest = require("../models/MandatoryRemovalRequest");
} catch (error) {
    // Isolated workflow tests may intentionally inject only the core models.
}

function timestamp(value) {
    return value ? new Date(value).getTime() : 0;
}

async function resolveTerm(termId) {
    if (termId) {
        if (!mongoose.isValidObjectId(termId)) {
            const error = new Error("Invalid termId");
            error.status = 400;
            throw error;
        }

        const term = await AcademicTerm.findById(termId).lean();

        if (!term) {
            const error = new Error("Academic term not found");
            error.status = 404;
            throw error;
        }

        return term;
    }

    const activeTerms = await AcademicTerm.find({
        isActive: true
    }).lean();

    if (activeTerms.length === 1) {
        return activeTerms[0];
    }

    const error = new Error(
        activeTerms.length === 0
            ? "No active academic term. Select a term."
            : "Multiple active terms. Specify termId."
    );

    error.status = 400;
    throw error;
}

function derive(
    student,
    term,
    schedule,
    swaps = [],
    activities = [],
    requests = {}
) {
    const normalStudent = student.studentType === "normal";

 
let result = {
    workflowStatus: normalStudent
        ? "Awaiting Schedule Assignment"
        : "Not Started",

    blockingStep: normalStudent
        ? "Standard schedule assignment"
        : "Advisor action required",

    workflowLastUpdated: null
};


    if (normalStudent) {
        if (!schedule || schedule.status !== "Processed") {
            return result;
        }

        

result = {
    workflowStatus: "Schedule Assigned",
    blockingStep: null,
    workflowLastUpdated:
        schedule.processedAt ||
        schedule.updatedAt ||
        null
};



        const swapEvents = swaps.map(swap => ({
            swap,
            time:
                swap.completedAt ||
                swap.withdrawnAt ||
                swap.expiredAt ||
                swap.submittedAt ||
                swap.updatedAt
        }));

        swapEvents.sort(
            (a, b) => timestamp(b.time) - timestamp(a.time)
        );

        const latestSwap = swapEvents[0];

        // A later schedule assignment supersedes an older swap.
        if (
            latestSwap &&
            timestamp(latestSwap.time) >=
                timestamp(result.workflowLastUpdated)
        ) {
            const statuses = {
                Open: "Swap Request Open",
                Completed: "Swap Completed",
                Withdrawn: "Swap Withdrawn",
                Expired: "Swap Expired"
            };

            const status = statuses[latestSwap.swap.status];

            if (status) {
                result = {
                    workflowStatus: status,
                    blockingStep:
                        latestSwap.swap.status === "Open"
                            ? "Swap matching"
                            : null,
                    workflowLastUpdated: latestSwap.time
                };
            }
        }

        return result;
    }

    if (schedule) {
        const blockingSteps = {
            Draft: "Advisor action required",
            "Ready for Student Review": "Student review required",
            "Ready to Process": "Advisor processing required",
            Processed: null
        };

        result = {
            workflowStatus: schedule.status,
            blockingStep: blockingSteps[schedule.status] ?? null,
            workflowLastUpdated:
                schedule.status === "Processed"
                    ? schedule.processedAt || schedule.updatedAt || null
                    : schedule.updatedAt || null
        };

        // Only activities belonging to the current schedule version can
        // determine its processing/reopening state.
        const relevantActivities = activities.filter(activity =>
            String(activity.schedule) === String(schedule._id) &&
            activity.scheduleVersion === schedule.version
        );

        relevantActivities.sort(
            (a, b) => timestamp(b.performedAt) - timestamp(a.performedAt)
        );

        const latestActivity = relevantActivities[0];
        if (latestActivity) {
            const isReopened =
                latestActivity.action === "Reopened" &&
                schedule.status === "Draft";

            const isProcessed =
                latestActivity.action === "Processed" &&
                schedule.status === "Processed";

            if (isReopened || isProcessed) {
                result = {
                    workflowStatus: latestActivity.action,
                    blockingStep: isReopened
                        ? "Advisor action required"
                        : null,
                    workflowLastUpdated: latestActivity.performedAt
                };
            }
        }
    }

    // Processing is final for this version. Settled requests remain as history.
    if (schedule?.status === "Processed") return result;

    // Request records are the source of truth for later advising states. They
    // must be considered independently of ScheduleActivity because a request
    // may be submitted before the next schedule activity is recorded.
    if (requests.slotChanges?.some(item => item.status === "Pending")) {
        result = {
            workflowStatus: "Change Request Pending",
            blockingStep: "Slot-change request review",
            workflowLastUpdated: requests.slotChanges
                .map(item => item.updatedAt || item.submittedAt)
                .filter(Boolean)
                .sort((a, b) => timestamp(b) - timestamp(a))[0] || result.workflowLastUpdated
        };
    } else if (
        requests.mandatoryRemovals?.some(item => item.status === "Pending") ||
        requests.extraHours?.some(item => item.requestStatus === "Pending")
    ) {
        result = {
            workflowStatus: "Pending Approval",
            blockingStep: "Coordinator approval",
            workflowLastUpdated: (requests.mandatoryRemovals || [])
                .concat(requests.extraHours || [])
                .map(item => item.updatedAt || item.submittedAt)
                .filter(Boolean)
                .sort((a, b) => timestamp(b) - timestamp(a))[0] || result.workflowLastUpdated
        };
    } else {
        const settlement = requests.extraHours?.find(item =>
            (!item.requestStatus || item.requestStatus === "Approved") &&
            ["Awaiting Payment Choice", "Failed", "Cancelled", "Deferred to Next Installment"].includes(item.settlementStatus)
        );
        if (settlement) {
            result = {
                workflowStatus: settlement.settlementStatus,
                blockingStep: settlement.settlementStatus === "Deferred to Next Installment"
                    ? "Next installment"
                    : settlement.settlementStatus === "Awaiting Payment Choice" && (!settlement.settlementOption || settlement.settlementOption === "None")
                        ? "Student payment choice"
                        : "Student settlement confirmation",
                workflowLastUpdated: settlement.updatedAt || settlement.decidedAt || result.workflowLastUpdated
            };
        }
    }


    return result;
}

async function calculate(students, termId = null, { includeRequests = false } = {}) {
    const term = await resolveTerm(termId);
    const studentIds = students.map(student => student._id);

    const [schedules, swaps, slotChanges, extraHours, mandatoryRemovals] = await Promise.all([
        Schedule.find({
            student: { $in: studentIds },
            term: term._id
        }).lean(),

        SwapRequest.find({
            term: term._id,
            $or: [
                { requester: { $in: studentIds } },
                { completedWith: { $in: studentIds } }
            ]
        }).lean(),
        SlotChangeRequest
            ? SlotChangeRequest.find({ student: { $in: studentIds }, status: "Pending" }).lean()
            : [],
        ExtraHoursRequest
            ? ExtraHoursRequest.find({
                student: { $in: studentIds },
                term: term._id
            }).lean()
            : [],
        MandatoryRemovalRequest
            ? MandatoryRemovalRequest.find({ student: { $in: studentIds }, status: "Pending",
                $or: [{ term: term._id }, { term: null }] }).lean()
            : []
    ]);

    const activities = await ScheduleActivity.find({
        schedule: {
            $in: schedules.map(schedule => schedule._id)
        }
    }).lean();

    return students.map(document => {
        const student = document.toObject
            ? document.toObject()
            : document;

        const schedule = schedules.find(
            item =>
                String(item.student) === String(student._id)
        );

        const studentSwaps = swaps.filter(
            swap =>
                String(swap.requester) === String(student._id) ||
                String(swap.completedWith) === String(student._id)
        );

        const requests = {
            slotChanges: slotChanges.filter(item =>
                String(item.student) === String(student._id) &&
                schedule && String(item.schedule) === String(schedule._id)
            ),
            extraHours: extraHours.filter(item => String(item.student) === String(student._id)),
            mandatoryRemovals: mandatoryRemovals.filter(item => String(item.student) === String(student._id))
        };
        return {
            ...student,
            ...derive(student, term, schedule, studentSwaps, activities, requests),
            ...(includeRequests ? { requests: { ...requests, swaps: studentSwaps } } : {})
        };
    });
}

module.exports = {
    calculate,
    derive,
    resolveTerm
};
