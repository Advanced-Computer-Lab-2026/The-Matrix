// Requirements 103-107: an Advisor builds a graduation plan, keeps it as a
// private draft, updates or deletes the draft, and submits it.
//
// Reviewing submitted plans (110-114) lives in graduationPlanReviewController.js.
// The rules themselves live in services/graduationPlanPolicy.js.
const mongoose = require("mongoose");
const Student = require("../models/Student");
const GraduationPlan = require("../models/GraduationPlan");
const ExitExamRequest = require("../models/ExitExamRequest");
const { assertCanAdvise } = require("../services/advisingAccess");
const policy = require("../services/graduationPlanPolicy");

const { fail, idOf } = policy;

function sendError(res, error, fallback) {
    if (!error.status) console.error(fallback, error);
    return res.status(error.status || 500).json({
        message: error.status ? error.message : fallback,
        ...(error.errors ? { errors: error.errors } : {})
    });
}

function requireAdvisor(req) {
    if (req.user?.role !== "advisor") fail(403, "Only advisors can manage graduation plans");
}

// Accepts the university ID ("61-10001") or the MongoDB _id.
async function findAdvisingStudent(value) {
    let student = null;
    if (/^\d{2}-\d{5}$/.test(String(value))) student = await Student.findOne({ studentId: String(value) });
    else if (mongoose.isValidObjectId(value)) student = await Student.findById(value);
    else fail(400, "A valid student is required");
    if (!student) fail(404, "Student not found");
    if (student.studentType !== "advising") fail(400, "Graduation plans are only available to advising students");
    return student;
}

// Runs the shared rules and turns every broken rule into one 409 response.
function assertValid(context, plannedTerms, options) {
    const issues = policy.validatePlan(context, plannedTerms, options);
    if (issues.length) {
        fail(409, "The graduation plan breaks the advising rules", issues.map(issue => issue.message));
    }
}

// The plan may reference the student's own exit-exam request (Req 108/109).
async function resolveExitExam(student, value) {
    if (!value) return null;
    if (!mongoose.isValidObjectId(value)) fail(400, "Invalid exit-exam request ID");
    const request = await ExitExamRequest.findById(value);
    if (!request || idOf(request.student) !== idOf(student)) fail(404, "Exit-exam request not found for this student");
    if (request.status === "Rejected") fail(409, "A rejected exit-exam request cannot be used in a graduation plan");
    return request;
}

// Drafts are private: a plan that is not yours is reported as missing (404).
async function findOwnPlan(req) {
    if (!mongoose.isValidObjectId(req.params.id)) fail(400, "Invalid graduation plan ID");
    const plan = await GraduationPlan.findById(req.params.id);
    if (!plan || idOf(plan.advisor) !== idOf(req.user)) fail(404, "Graduation plan not found");
    return plan;
}

// POST /api/graduation-plans  (Advisor) - Req 103, 106
// Creates the plan as a private draft. Completeness is enforced on submit (107),
// so an unfinished plan can be saved and finished later.
async function createGraduationPlan(req, res) {
    try {
        requireAdvisor(req);
        const student = await findAdvisingStudent(req.body?.student);
        assertCanAdvise(req.user, student);

        const plannedTerms = policy.parsePlannedTerms(req.body?.plannedTerms);
        const exitExam = await resolveExitExam(student, req.body?.exitExamRequest);
        if (!plannedTerms.length && !exitExam) fail(400, "Assign at least one course to a term");

        if (await GraduationPlan.exists({ student: student._id, status: { $in: ["Submitted", "Accepted"] } })) {
            fail(409, "This student already has a submitted or accepted graduation plan");
        }
        if (await GraduationPlan.exists({ student: student._id, advisor: req.user._id, status: "Draft" })) {
            fail(409, "You already have a draft for this student. Edit or delete it instead");
        }

        assertValid(await policy.loadPlanningContext(student), plannedTerms, { exitExam });

        const plan = await GraduationPlan.create({
            student: student._id,
            advisor: req.user._id,
            plannedTerms,
            exitExamRequest: exitExam?._id ?? null,
            status: "Draft"
        });
        return res.status(201).json({ message: "Graduation plan saved as a private draft", graduationPlan: plan });
    } catch (error) {
        return sendError(res, error, "Failed to create graduation plan");
    }
}

// PUT /api/graduation-plans/:id  (Advisor) - Req 104
async function updateGraduationPlan(req, res) {
    try {
        requireAdvisor(req);
        const plan = await findOwnPlan(req);
        if (plan.status !== "Draft") fail(409, "Only draft graduation plans can be updated");

        const student = await Student.findById(plan.student);
        if (!student) fail(404, "Student not found");
        assertCanAdvise(req.user, student);

        const plannedTerms = req.body?.plannedTerms !== undefined
            ? policy.parsePlannedTerms(req.body.plannedTerms)
            : policy.normalizeSavedTerms(plan.plannedTerms);

        const exitExam = req.body?.exitExamRequest !== undefined
            ? await resolveExitExam(student, req.body.exitExamRequest)
            : (plan.exitExamRequest ? await ExitExamRequest.findById(plan.exitExamRequest) : null);
        if (!plannedTerms.length && !exitExam) fail(400, "Assign at least one course to a term");
        assertValid(await policy.loadPlanningContext(student), plannedTerms, { exitExam });

        const nextExitExam = req.body?.exitExamRequest !== undefined
            ? (exitExam?._id ?? null)
            : plan.exitExamRequest;
        const updated = await GraduationPlan.findOneAndUpdate(
            { _id: plan._id, advisor: req.user._id, status: "Draft" },
            { $set: { plannedTerms, exitExamRequest: nextExitExam } },
            { returnDocument: "after" }
        );
        if (!updated) fail(409, "Only draft graduation plans can be updated");
        return res.json({ message: "Graduation plan updated", graduationPlan: updated });
    } catch (error) {
        return sendError(res, error, "Failed to update graduation plan");
    }
}

// DELETE /api/graduation-plans/:id  (Advisor) - Req 105
async function deleteGraduationPlan(req, res) {
    try {
        requireAdvisor(req);
        const plan = await findOwnPlan(req);
        if (plan.status !== "Draft") fail(409, "Only draft graduation plans can be deleted");

        // Matching on the status makes a delete racing a submit safe.
        const result = await GraduationPlan.deleteOne({ _id: plan._id, advisor: req.user._id, status: "Draft" });
        if (!result.deletedCount) fail(409, "This graduation plan was submitted before it could be deleted");
        return res.json({ message: "Graduation plan deleted" });
    } catch (error) {
        return sendError(res, error, "Failed to delete graduation plan");
    }
}

// PATCH /api/graduation-plans/:id/submit  (Advisor) - Req 107
async function submitGraduationPlan(req, res) {
    try {
        requireAdvisor(req);
        const plan = await findOwnPlan(req);
        if (plan.status !== "Draft") fail(409, "This graduation plan has already been submitted");

        const student = await Student.findById(plan.student);
        if (!student) fail(404, "Student not found");
        assertCanAdvise(req.user, student);

        if (await GraduationPlan.exists({ _id: { $ne: plan._id }, student: student._id, status: { $in: ["Submitted", "Accepted"] } })) {
            fail(409, "This student already has a submitted or accepted graduation plan");
        }

        const exitExam = plan.exitExamRequest ? await ExitExamRequest.findById(plan.exitExamRequest) : null;
        assertValid(
            await policy.loadPlanningContext(student),
            policy.normalizeSavedTerms(plan.plannedTerms),
            { requireComplete: true, exitExam }
        );

        // Only a Draft can become Submitted, and only once. The model hook
        // notifies the coordinators (Req 120) when the status changes.
        const submitted = await GraduationPlan.findOneAndUpdate(
            { _id: plan._id, advisor: req.user._id, status: "Draft" },
            { $set: { status: "Submitted", submittedAt: new Date() } },
            { returnDocument: "after" }
        );
        if (!submitted) fail(409, "This graduation plan was changed by someone else. Reload and try again");
        return res.json({ message: "Graduation plan submitted to the coordinator", graduationPlan: submitted });
    } catch (error) {
        return sendError(res, error, "Failed to submit graduation plan");
    }
}

// GET /api/graduation-plans/drafts  (Advisor) - Req 106
// Only the creating advisor ever sees a draft. Includes drafts the Coordinator
// rejected (returned to draft), with the coordinator's note.
async function listMyDrafts(req, res) {
    try {
        requireAdvisor(req);
        const drafts = await GraduationPlan.find({ advisor: req.user._id, status: "Draft" })
            .sort({ updatedAt: -1 })
            .populate({ path: "student", select: "studentId user", populate: { path: "user", select: "fullName email" } })
            .populate("plannedTerms.courses", "code name creditHours")
            .populate({ path: "exitExamRequest", select: "status course", populate: { path: "course", select: "code" } })
            .lean();
        return res.json({
            drafts: drafts.map(draft => {
                const last = draft.decisionHistory?.[draft.decisionHistory.length - 1];
                return {
                    ...draft,
                    returnedByCoordinator: last?.decision === "Rejected",
                    returnNote: last?.decision === "Rejected" ? last.responseNote : ""
                };
            })
        });
    } catch (error) {
        return sendError(res, error, "Failed to load your drafts");
    }
}

// GET /api/graduation-plans/context/:studentId  (Advisor) - feeds the builder screen
// Remaining courses, the upcoming terms with their credit limits, and exit-exam eligibility.
async function getPlanningContext(req, res) {
    try {
        requireAdvisor(req);
        assertCanAdvise(req.user, req.student);
        const context = await policy.loadPlanningContext(req.student);
        const exam = await ExitExamRequest.findOne({ student: req.student._id }).sort({ submittedAt: -1 })
            .select("status course reason responseNote submittedAt decidedAt")
            .populate("course", "code name")
            .lean();
        const described = policy.describeContext(context);
        const examCourse = described.exitExam.course || (exam?.course?._id ? {
            _id: idOf(exam.course),
            code: exam.course.code,
            name: exam.course.name
        } : null);
        return res.json({
            student: { _id: req.student._id, studentId: req.student.studentId, major: req.student.major, currentSemester: req.student.currentSemester },
            ...described,
            exitExam: { ...described.exitExam, course: examCourse, request: exam }
        });
    } catch (error) {
        return sendError(res, error, "Failed to load the planning data");
    }
}

module.exports = {
    createGraduationPlan,
    updateGraduationPlan,
    deleteGraduationPlan,
    submitGraduationPlan,
    listMyDrafts,
    getPlanningContext
};
