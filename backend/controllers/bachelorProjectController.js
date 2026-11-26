const mongoose = require("mongoose");
const Student = require("../models/Student");
const Term = require("../models/AcademicTerm");
const Schedule = require("../models/Schedule");
const { assertCanAdvise } = require("../services/advisingAccess");
const { assertBeforeDeadline } = require("../services/termDeadlines");
const { idOf, loadDraftContext, prepareDraft } = require("../services/advisingDraft");
const { bachelorProjectEligibility } = require("../services/bachelorProjectEligibility");
const { companionSummary, companionSettlements, bachelorProjectIssues } = require("../services/bachelorProjectPolicy");
function fail(status, message) { throw Object.assign(new Error(message), { status }); }

async function contextFor(req, session = null) {
    if (!["advisor", "coordinator"].includes(req.user?.role)) fail(403, "Only an Advisor or Coordinator can manage a bachelor project");
    const selector = req.params.studentId;
    if (!/^\d{2}-\d{5}$/.test(selector) && !mongoose.isValidObjectId(selector)) fail(400, "Use a valid student ID");
    const student = await (/^\d{2}-\d{5}$/.test(selector) ? Student.findOne({ studentId: selector }) : Student.findById(selector)).session(session);
    if (!student || student.studentType !== "advising") fail(404, "Advising student not found");
    // Reads use the transaction's snapshot when adding the project.
    assertCanAdvise(req.user, student);
    const termId = req.body?.termId || req.query?.termId;
    if (typeof termId !== "string" || !mongoose.isValidObjectId(termId)) fail(400, "Select an existing academic term");
    const term = await Term.findById(termId).session(session);
    if (!term) fail(404, "Academic term not found");
    return loadDraftContext(student, term, session);
}

function details(context) {
    const { student, term, schedule, catalogue, records, approvals, policy } = context;
    const courses = (schedule?.courses || []).map(item => ({ ...(item.toObject ? item.toObject() : item),
        course: catalogue.find(course => idOf(course) === idOf(item.course)) || item.course }));
    const project = schedule?.bachelorProject || { season: term.season };
    const eligibility = bachelorProjectEligibility(student, catalogue, records, term);
    const issues = bachelorProjectIssues({ schedule: { bachelorProject: project, courses }, student, term, catalogue, records, approvals,
        requireSettlement: false }).map(issue => issue.message);
    if (schedule && (schedule.scheduleType !== "advising" || schedule.status !== "Draft")) issues.push("Reopen the schedule as a draft before adding a bachelor project.");
    try { assertBeforeDeadline(term, "advising"); } catch (error) { issues.push(error.message); }
    const settlements = companionSettlements(courses, approvals, policy.probation);
    if (courses.some(item => item.selectedSlots?.length && !settlements.find(entry => entry.courseId === idOf(item.course))?.activated)) {
        issues.push("Settle all companion-course hours before adding a project to a draft with assigned teaching groups, or clear those groups first.");
    }
    return { term, eligibility, bachelorProject: schedule?.bachelorProject || null,
        companions: companionSummary(courses), settlements,
        issues, canAdd: issues.length === 0 && !schedule?.bachelorProject,
        version: Number(schedule?.version || 0), policyVersion: Number(student.advisingRevision || 0) };
}

async function getBachelorProject(req, res) {
    try { return res.json(details(await contextFor(req))); }
    catch (error) { return res.status(error.status || 500).json({ message: error.status ? error.message : "Unable to load the bachelor project" }); }
}

async function addBachelorProject(req, res) {
    if (!["advisor", "coordinator"].includes(req.user?.role)) return res.status(403).json({ message: "Only an Advisor or Coordinator can add a bachelor project" });
    if (!["Winter", "Spring"].includes(req.body?.season)) return res.status(400).json({ message: "Select Winter or Spring for the bachelor project" });
    if (!Number.isInteger(req.body?.version) || req.body.version < 0 || !Number.isInteger(req.body?.policyVersion) || req.body.policyVersion < 0) {
        return res.status(400).json({ message: "Reload the project details and include version and policyVersion" });
    }
    let session;
    try {
        session = await mongoose.startSession();
        let response;
        await session.withTransaction(async () => {
            const context = await contextFor(req, session);
            const { student, term, schedule } = context;
            if (req.body.season !== term.season) fail(400, "The selected season must match the academic term");
            if (req.body.version !== Number(schedule?.version || 0) || req.body.policyVersion !== Number(student.advisingRevision || 0)) {
                fail(409, "The draft or academic policy changed. Reload before adding the project");
            }
            const status = details(context);
            if (status.issues.length) fail(409, status.issues.join("; "));
            if (schedule?.bachelorProject) fail(409, "This draft already contains a bachelor project");
            await Student.updateOne({ _id: student._id }, { $inc: { advisingRevision: 1 } }, { session });
            const bachelorProject = { season: req.body.season, addedBy: req.user._id, addedAt: new Date() };
            context.schedule = { courses: schedule?.courses || [], bachelorProject };
            context.policy.bachelorProject = true;
            const prepared = prepareDraft(context, (schedule?.courses || []).map(item => ({ offering: idOf(item.offering), selectedSlots: item.selectedSlots.map(idOf) })));
            const courses = prepared.items.map(item => ({ course: item.course._id, offering: item.offering._id,
                selectedSlots: item.selectedSlots, mandatory: context.policy.mandatory.has(idOf(item.course)), extraHours: true }));
            const updated = await Schedule.findOneAndUpdate(schedule ? { _id: schedule._id, version: schedule.version, status: "Draft" } : { student: student._id, term: term._id },
                { $set: { student: student._id, term: term._id, scheduleType: "advising", standardGroup: null, bachelorProject, courses,
                    status: "Draft", version: Number(schedule?.version || 0) + 1, selectedCreditHours: prepared.selectedCreditHours,
                    allowedCreditHours: prepared.allowedCreditHours, extraCreditHours: prepared.extraCreditHours, processedAt: null },
                    $setOnInsert: { createdBy: req.user._id } },
                { returnDocument: "after", upsert: !schedule, runValidators: true, session });
            if (!updated) fail(409, "The schedule changed. Reload before adding the project");
            await Student.updateOne({ _id: student._id }, { $set: { workflowStatus: "Draft", blockingStep: "Advisor action required", workflowLastUpdated: new Date() } }, { session });
            response = { message: "Bachelor project added to the draft", schedule: updated, validationIssues: prepared.validationIssues, warnings: prepared.warnings };
        }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
        return res.status(201).json(response);
    } catch (error) {
        return res.status(error.code === 11000 ? 409 : error.status || 500).json({ message: error.code === 11000 ? "A draft was created concurrently. Reload before adding the project" :
            error.status ? error.message : "Unable to add the bachelor project" });
    } finally { if (session) await session.endSession(); }
}

module.exports = { getBachelorProject, addBachelorProject };
