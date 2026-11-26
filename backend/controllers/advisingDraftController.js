const mongoose = require("mongoose");
const Student = require("../models/Student");
const AcademicTerm = require("../models/AcademicTerm");
const Schedule = require("../models/Schedule");
const { refreshDraftSeats } = require("../services/draftSeats");
const { assertCanAdvise } = require("../services/advisingAccess");
const { assertBeforeDeadline } = require("../services/termDeadlines");
const { idOf, loadDraftContext, prepareDraft, draftResponse } = require("../services/advisingDraft");

const canEdit = user => ["advisor", "coordinator"].includes(user?.role);
function fail(status, message) { throw Object.assign(new Error(message), { status }); }

async function findContext(req, session = null) {
    const student = await (req.student ? Student.findById(req.student._id) : Student.findOne({ studentId: req.params.studentId })).session(session);
    if (!student) fail(404, "Student not found");
    if (student.studentType !== "advising") fail(400, "Draft advising schedules are only available for advising students");
    assertCanAdvise(req.user, student);
    const termId = req.body?.term || req.query?.term;
    if (termId && !mongoose.isValidObjectId(termId)) fail(400, "Invalid academic term ID");
    const term = await (termId ? AcademicTerm.findById(termId) : AcademicTerm.findOne({ isActive: true })).session(session);
    if (!term) fail(404, "Academic term not found");
    return loadDraftContext(student, term, session);
}

async function getAdvisingDraft(req, res) {
    if (!canEdit(req.user)) return res.status(403).json({ message: "Only advisors and coordinators can access the draft editor" });
    try {
        return res.status(200).json(draftResponse(await findContext(req)));
    } catch (error) {
        return res.status(error.status || 500).json({ message: error.status ? error.message : "Failed to load advising draft" });
    }
}

async function saveAdvisingDraft(req, res) {
    if (!canEdit(req.user)) return res.status(403).json({ message: "Only advisors and coordinators can save advising drafts" });
    if (!Number.isInteger(req.body?.version) || req.body.version < 0) {
        return res.status(400).json({ message: "Include the draft version from the editor" });
    }
    if (!Number.isInteger(req.body?.policyVersion) || req.body.policyVersion < 0) {
        return res.status(400).json({ message: "Include policyVersion from the editor" });
    }
    let session;
    try {
        session = await mongoose.startSession();
        let response;
        await session.withTransaction(async () => {
            const context = await findContext(req, session);
            const { student, term, schedule } = context;
            if (Number(student.advisingRevision || 0) !== req.body.policyVersion) {
                fail(409, "The advising policy or draft changed. Reload before saving");
            }
            await Student.updateOne({ _id: student._id }, { $inc: { advisingRevision: 1 } }, { session });
            assertBeforeDeadline(term, "advising");
            if (schedule && (schedule.scheduleType !== "advising" || schedule.status !== "Draft")) {
                fail(409, "Only a draft schedule can be edited. A reviewed or processed schedule must be reopened first");
            }
            if (Number(schedule?.version || 0) !== req.body.version) {
                fail(409, "This schedule changed while you were editing. Reload the draft before saving");
            }
            // Draft validation accepts incomplete work. Completion issues returned
            // here are advisory; review/processing performs its own final checks.
            const prepared = prepareDraft(context, req.body.courses);
            const courses = prepared.items.map(item => ({
                course: item.course._id, offering: item.offering._id, selectedSlots: item.selectedSlots,
                mandatory: context.policy.mandatory.has(idOf(item.course)),
                extraHours: Boolean(schedule?.bachelorProject) || (prepared.extraCreditHours > 0 && context.policy.extraByCourse.has(idOf(item.course)))
            }));
            const offeringIds = [...new Set([...courses, ...(schedule?.courses || [])].map(item => idOf(item.offering)))];
            const updated = await Schedule.findOneAndUpdate(
                schedule ? { _id: schedule._id, version: schedule.version } : { student: student._id, term: term._id },
                { $set: { student: student._id, term: term._id, scheduleType: "advising", standardGroup: null,
                    courses, status: "Draft", version: Number(schedule?.version || 0) + 1,
                    selectedCreditHours: prepared.selectedCreditHours, allowedCreditHours: prepared.allowedCreditHours,
                    extraCreditHours: prepared.extraCreditHours, processedAt: null },
                    $setOnInsert: { createdBy: req.user._id } },
                { returnDocument: "after", upsert: !schedule, runValidators: true, session }
            );
            if (!updated) fail(409, "The schedule changed. Reload before saving");
            await refreshDraftSeats(offeringIds, session);
            await Student.updateOne({ _id: student._id }, { $set: {
                workflowStatus: "Draft", blockingStep: "Advisor action required", workflowLastUpdated: new Date()
            } }, { session });
            response = { message: schedule ? "Advising draft saved" : "Open advising draft created", created: !schedule,
                schedule: updated, validationIssues: prepared.validationIssues, warnings: prepared.warnings };
        }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
        return res.status(200).json(response);
    } catch (error) {
        return res.status(error.code === 11000 ? 409 : error.status || 500).json({
            message: error.code === 11000 ? "A schedule was created concurrently. Reload the editor" :
                error.status ? error.message : "Failed to save advising draft"
        });
    } finally {
        if (session) await session.endSession();
    }
}

module.exports = { getAdvisingDraft, saveAdvisingDraft };
