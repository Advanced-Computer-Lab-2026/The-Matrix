// Requirement 120: coordinators are notified when work needs their action.
//
//   - a graduation plan is submitted
//   - an exit-exam request is submitted
//   - a mandatory-course removal request is submitted
//   - an extra-hours request is submitted
//   - a financial reversal (refund / deferred-charge cancellation) is required
//
// Every helper runs AFTER the triggering change is saved and never throws, so a
// notification problem can never undo or fail the action that caused it.

const { TYPES, notifyCoordinators } = require("./notify");

const idOf = value => (value ? String(value._id || value) : null);

async function studentLabel(student) {
    try {
        if (student?.studentId) return student.studentId;
        const id = idOf(student);
        if (!id) return "a student";
        const Student = require("../models/Student");
        const loaded = await Student.findById(id).select("studentId").lean();
        return loaded?.studentId || "a student";
    } catch {
        return "a student";
    }
}

async function userLabel(user) {
    try {
        if (user?.fullName) return user.fullName;
        const id = idOf(user);
        if (!id) return "An advisor";
        const User = require("../models/User");
        const loaded = await User.findById(id).select("fullName").lean();
        return loaded?.fullName || "An advisor";
    } catch {
        return "An advisor";
    }
}

async function courseLabel(course) {
    try {
        if (course?.code) return course.code;
        const id = idOf(course);
        if (!id) return "a course";
        const Course = require("../models/Course");
        const loaded = await Course.findById(id).select("code").lean();
        return loaded?.code || "a course";
    } catch {
        return "a course";
    }
}

async function send(payload) {
    try {
        return await notifyCoordinators(payload);
    } catch (error) {
        console.error("Coordinator notification could not be created:", error.message);
        return 0;
    }
}

async function graduationPlanSubmitted(plan) {
    if (!plan?._id) return 0;
    const [student, advisor] = await Promise.all([studentLabel(plan.student), userLabel(plan.advisor)]);
    // A rejected plan can be corrected and resubmitted; each submission is a new event.
    const submittedAt = plan.submittedAt ? new Date(plan.submittedAt).getTime() : Date.now();
    return send({
        type: TYPES.GRADUATION_PLAN_SUBMITTED,
        title: "Graduation plan awaiting review",
        message: `${advisor} submitted a graduation plan for student ${student}. Accept or reject it from Graduation plans.`,
        relatedEntityType: "GraduationPlan",
        relatedEntityId: plan._id,
        dedupeKey: `graduation-plan-submitted:${plan._id}:${submittedAt}`
    });
}

async function exitExamRequested(request) {
    if (!request?._id) return 0;
    const [student, advisor, course] = await Promise.all([
        studentLabel(request.student), userLabel(request.advisor), courseLabel(request.course)
    ]);
    return send({
        type: TYPES.EXIT_EXAM_REQUESTED,
        title: "Exit-exam request awaiting decision",
        message: `${advisor} requested an exit exam in ${course} for student ${student}. Approve or reject it with a response note.`,
        relatedEntityType: "ExitExamRequest",
        relatedEntityId: request._id,
        dedupeKey: `exit-exam-requested:${request._id}`
    });
}

async function mandatoryRemovalRequested(request) {
    if (!request?._id) return 0;
    const [student, advisor, course] = await Promise.all([
        studentLabel(request.student), userLabel(request.advisor), courseLabel(request.course)
    ]);
    return send({
        type: TYPES.MANDATORY_REMOVAL_REQUESTED,
        title: "Mandatory-course removal awaiting decision",
        message: `${advisor} requested removing ${course} from the mandatory courses of student ${student}. Review it in Removal requests.`,
        relatedEntityType: "MandatoryRemovalRequest",
        relatedEntityId: request._id,
        dedupeKey: `mandatory-removal-requested:${request._id}`
    });
}

async function extraHoursRequested(request) {
    if (!request?._id) return 0;
    const [student, advisor] = await Promise.all([studentLabel(request.student), userLabel(request.advisor)]);
    return send({
        type: TYPES.EXTRA_HOURS_REQUESTED,
        title: "Extra-hours request awaiting decision",
        message: `${advisor} requested ${request.requestedHours} extra credit hours (EGP ${Number(request.totalCost || 0).toLocaleString("en-US")}) for student ${student}. Approve or reject it from Extra-hours requests.`,
        relatedEntityType: "ExtraHoursRequest",
        relatedEntityId: request._id,
        dedupeKey: `extra-hours-requested:${request._id}`
    });
}

/**
 * A paid extra-hours charge must be refunded, or an unpaid deferred charge
 * cancelled (Requirement 102). Call this from the cancellation flow once the
 * related extra-hours request becomes eligible for reversal.
 * `record` is the FinancialRecord that needs the reversal.
 */
async function financialReversalRequested(record, { reason = "" } = {}) {
    if (!record?._id) return 0;
    const student = await studentLabel(record.student);
    const action = record.settlementOption === "deferred" || record.status === "Deferred"
        ? "an unpaid deferred charge must be cancelled"
        : "a paid charge must be refunded to the wallet";
    return send({
        type: TYPES.FINANCIAL_REVERSAL_REQUESTED,
        title: "Financial reversal requires action",
        message: `For student ${student}, ${action} (EGP ${Number(record.amount || 0).toLocaleString("en-US")}).${reason ? ` Reason: ${reason}` : ""}`,
        relatedEntityType: "FinancialRecord",
        relatedEntityId: record._id,
        dedupeKey: `financial-reversal-requested:${record._id}`
    });
}

/**
 * Runs `work` once the session's transaction commits, or immediately when the
 * change was not made inside a transaction. Used by model hooks so a
 * notification is never sent for a write that is later rolled back.
 */
function afterCommit(session, work) {
    const run = () => Promise.resolve().then(work).catch(error =>
        console.error("Coordinator notification hook failed:", error.message));
    if (!session || typeof session.inTransaction !== "function" || !session.inTransaction()) return run();
    let done = false;
    session.once("ended", () => {
        if (!done && session.transaction?.isCommitted) { done = true; run(); }
    });
    return undefined;
}

/**
 * Model hooks so every current and future code path that submits a
 * graduation plan or an exit-exam request notifies coordinators.
 */
function attachGraduationPlanHooks(schema) {
    schema.pre("save", function () {
        this.$locals.coordinatorSubmitted = this.isModified("status") && this.status === "Submitted";
    });
    schema.post("save", function (doc) {
        if (doc.$locals?.coordinatorSubmitted) {
            doc.$locals.coordinatorSubmitted = false;
            afterCommit(doc.$session(), () => graduationPlanSubmitted(doc));
        }
    });
    schema.post("findOneAndUpdate", function (doc) {
        const update = this.getUpdate() || {};
        const status = update.$set?.status ?? update.status;
        if (doc && status === "Submitted") {
            const model = this.model;
            const session = this.getOptions().session;
            afterCommit(session, async () => graduationPlanSubmitted(await model.findById(doc._id).lean() || doc));
        }
    });
}

function attachExitExamHooks(schema) {
    schema.pre("save", function () {
        this.$locals.coordinatorRequested = this.isNew && this.status === "Pending";
    });
    schema.post("save", function (doc) {
        if (doc.$locals?.coordinatorRequested) {
            doc.$locals.coordinatorRequested = false;
            afterCommit(doc.$session(), () => exitExamRequested(doc));
        }
    });
}

module.exports = {
    graduationPlanSubmitted,
    exitExamRequested,
    mandatoryRemovalRequested,
    extraHoursRequested,
    financialReversalRequested,
    attachGraduationPlanHooks,
    attachExitExamHooks,
    afterCommit
};
