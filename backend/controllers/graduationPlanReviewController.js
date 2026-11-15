// Requirements 110-114: viewing, filtering, searching and deciding submitted
// graduation plans, and the advising student's view of an accepted plan.
const mongoose = require("mongoose");
const Student = require("../models/Student");
const User = require("../models/User");
const GraduationPlan = require("../models/GraduationPlan");
const ExitExamRequest = require("../models/ExitExamRequest");
const Notification = require("../models/Notification");

const PAGE_SIZE = 50;
// Plans the Coordinator may see. A Draft (never submitted, or returned after a
// rejection) is private to its creating Advisor.
const SUBMITTED_STATUSES = ["Submitted", "Accepted"];
const SEASON_ORDER = { Winter: 0, Spring: 1, Summer: 2 };
const NOTE_LIMIT = 2000;

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

function sendError(res, error, fallback) {
    if (!error.status) console.error(fallback, error);
    return res.status(error.status || 500).json({
        message: error.status ? error.message : fallback
    });
}

const idOf = value => (value == null ? "" : String(value._id || value));
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function parseUtcDate(value, label) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(400, `Invalid ${label}. Use YYYY-MM-DD format`);
    const day = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value) {
        fail(400, `Invalid ${label}. Use a valid calendar date`);
    }
    return day;
}

// Chronological position of a term: academic year "2026/2027" starts with
// Winter 2026, followed by Spring and Summer 2027.
function termIndex({ academicYear, season }) {
    const match = /^(\d{4})\/(\d{4})$/.exec(String(academicYear || ""));
    if (!match || !(season in SEASON_ORDER)) return null;
    return Number(match[1]) * 3 + SEASON_ORDER[season];
}

// The plan must fit in the next Winter, Spring and Summer terms (one year).
function fitsWithinOneYear(plannedTerms = []) {
    const indexes = plannedTerms.map(termIndex);
    if (!indexes.length || indexes.some(index => index === null)) return false;
    return Math.max(...indexes) - Math.min(...indexes) <= 2;
}

function lastDecision(plan) {
    const history = plan.decisionHistory || [];
    return history.length ? history[history.length - 1] : null;
}

// Status shown to users: a draft returned by the Coordinator reads "Rejected".
function displayStatus(plan) {
    if (plan.status === "Draft" && lastDecision(plan)?.decision === "Rejected") return "Rejected";
    return plan.status;
}

function populatePlan(query) {
    return query
        .populate({
            path: "student",
            select: "studentId user major currentSemester gpa completedCreditHours academicStanding",
            populate: { path: "user", select: "fullName email" }
        })
        .populate("advisor", "fullName email")
        .populate("plannedTerms.courses", "code name creditHours")
        .populate({
            path: "exitExamRequest",
            select: "course reason status responseNote submittedAt decidedAt",
            populate: { path: "course", select: "code name creditHours" }
        })
        .populate("decisionHistory.coordinator", "fullName email");
}

function serializePlan(plan) {
    const plannedTerms = [...(plan.plannedTerms || [])]
        .sort((a, b) => (termIndex(a) ?? 0) - (termIndex(b) ?? 0))
        .map(term => ({
            ...term,
            creditHours: (term.courses || []).reduce((sum, c) => sum + Number(c?.creditHours || 0), 0)
        }));
    const courses = plannedTerms.flatMap(term => term.courses || []);
    return {
        ...plan,
        plannedTerms,
        displayStatus: displayStatus(plan),
        lastDecision: lastDecision(plan),
        courseCount: courses.length,
        totalCreditHours: courses.reduce((sum, c) => sum + Number(c?.creditHours || 0), 0)
    };
}

async function buildListFilter(query, user) {
    for (const key of ["search", "status", "advisor", "from", "to", "date", "page"]) {
        if (query[key] !== undefined && typeof query[key] !== "string") fail(400, `${key} must be text`);
    }
    const clauses = [];

    // Requirement 110: who can see which plans.
    if (user.role === "coordinator") {
        clauses.push({ status: { $in: SUBMITTED_STATUSES } });
    } else {
        clauses.push({
            advisor: user._id,
            $or: [
                { status: { $in: SUBMITTED_STATUSES } },
                { status: "Draft", "decisionHistory.0": { $exists: true } }
            ]
        });
    }

    // Requirement 111: filter by status, Advisor and submission date.
    const allowedStatuses = user.role === "coordinator"
        ? SUBMITTED_STATUSES
        : [...SUBMITTED_STATUSES, "Rejected"];
    if (query.status) {
        if (!allowedStatuses.includes(query.status)) {
            fail(400, `Invalid status. Use one of: ${allowedStatuses.join(", ")}`);
        }
        clauses.push(query.status === "Rejected"
            ? { status: "Draft", "decisionHistory.0": { $exists: true } }
            : { status: query.status });
    }

    if (query.advisor) {
        if (!mongoose.isValidObjectId(query.advisor)) fail(400, "Invalid advisor ID");
        clauses.push({ advisor: query.advisor });
    }

    const from = query.from ? parseUtcDate(query.from, "from date") : null;
    const to = query.to ? parseUtcDate(query.to, "to date") : null;
    if (from && to && from > to) fail(400, "The submission start date must not be after the end date");
    if (query.date) {
        const day = parseUtcDate(query.date, "submission date");
        clauses.push({ submittedAt: { $gte: day, $lt: new Date(day.getTime() + 86400000) } });
    } else if (from || to) {
        const submittedAt = {};
        if (from) submittedAt.$gte = from;
        if (to) submittedAt.$lt = new Date(to.getTime() + 86400000);
        clauses.push({ submittedAt });
    }

    // Requirement 112: search by student ID, Advisor name or GUC email.
    const search = (query.search || "").trim();
    if (search) {
        if (search.length > 200) fail(400, "Search must be at most 200 characters");
        const pattern = new RegExp(escapeRegex(search), "i");
        const [advisors, emailUsers] = await Promise.all([
            User.find({ role: "advisor", $or: [{ fullName: pattern }, { email: pattern }] }).select("_id"),
            User.find({ email: pattern }).select("_id")
        ]);
        const students = await Student.find({
            $or: [
                { studentId: pattern },
                { user: { $in: emailUsers.map(u => u._id) } }
            ]
        }).select("_id");
        clauses.push({
            $or: [
                { advisor: { $in: advisors.map(a => a._id) } },
                { student: { $in: students.map(s => s._id) } }
            ]
        });
    }

    return { $and: clauses };
}

// GET /api/graduation-plans  (Advisor, Coordinator)
async function listGraduationPlans(req, res) {
    try {
        const query = req.query || {};
        const page = Number(query.page || 1);
        if (!Number.isSafeInteger(page) || page < 1 || page > 100000) fail(400, "Invalid page");
        const filter = await buildListFilter(query, req.user);

        const [plans, total, advisors] = await Promise.all([
            populatePlan(
                GraduationPlan.find(filter)
                    .sort({ submittedAt: -1, _id: -1 })
                    .skip((page - 1) * PAGE_SIZE)
                    .limit(PAGE_SIZE)
            ).lean(),
            GraduationPlan.countDocuments(filter),
            req.user.role === "coordinator"
                ? User.find({ role: "advisor" }).select("fullName email").sort({ fullName: 1 }).lean()
                : Promise.resolve([])
        ]);

        return res.json({
            plans: plans.map(serializePlan),
            total,
            page,
            pageSize: PAGE_SIZE,
            advisors
        });
    } catch (error) {
        return sendError(res, error, "Failed to load graduation plans");
    }
}

// A plan the requester is not allowed to see is reported as missing so that
// private drafts never reveal that they exist.
async function findVisiblePlan(id, user) {
    if (!mongoose.isValidObjectId(id)) fail(400, "Invalid graduation plan ID");
    const plan = await populatePlan(GraduationPlan.findById(id)).lean();
    if (!plan) fail(404, "Graduation plan not found");

    if (user.role === "coordinator") {
        if (!SUBMITTED_STATUSES.includes(plan.status)) fail(404, "Graduation plan not found");
    } else if (user.role === "advisor") {
        if (idOf(plan.advisor) !== idOf(user)) fail(404, "Graduation plan not found");
    } else if (user.role === "advising_student") {
        if (idOf(plan.student?.user) !== idOf(user) || plan.status !== "Accepted") {
            fail(404, "Graduation plan not found");
        }
    } else {
        fail(403, "You are not allowed to view graduation plans");
    }
    return plan;
}

// Students only see the acceptance, not earlier rejections.
function forStudent(plan) {
    const serialized = serializePlan(plan);
    const acceptance = [...(plan.decisionHistory || [])].reverse().find(d => d.decision === "Accepted") || null;
    return { ...serialized, decisionHistory: acceptance ? [acceptance] : [], lastDecision: acceptance };
}

// GET /api/graduation-plans/:id  (Advisor, Coordinator, Advising Student)
async function getGraduationPlan(req, res) {
    try {
        const plan = await findVisiblePlan(req.params.id, req.user);
        return res.json({
            graduationPlan: req.user.role === "advising_student" ? forStudent(plan) : serializePlan(plan)
        });
    } catch (error) {
        return sendError(res, error, "Failed to load graduation plan");
    }
}

// GET /api/graduation-plans/my  (Advising Student) — Requirement 114
async function getMyGraduationPlan(req, res) {
    try {
        const student = await Student.findOne({ user: req.user._id }).select("_id studentType");
        if (!student) fail(404, "Student profile not found");
        if (student.studentType !== "advising") fail(403, "Graduation plans are only available to advising students");

        const plan = await populatePlan(
            GraduationPlan.findOne({ student: student._id, status: "Accepted" }).sort({ acceptedAt: -1, _id: -1 })
        ).lean();
        return res.json({ graduationPlan: plan ? forStudent(plan) : null });
    } catch (error) {
        return sendError(res, error, "Failed to load your graduation plan");
    }
}

async function notify(recipient, title, message, planId) {
    if (!recipient) return;
    try {
        await Notification.create({
            recipient,
            type: "graduation_plan_decided",
            title,
            message,
            relatedEntityType: "GraduationPlan",
            relatedEntityId: planId
        });
    } catch (error) {
        console.error("Failed to create graduation plan notification", error);
    }
}

// PATCH /api/graduation-plans/:id/decision  (Coordinator) — Requirement 113
async function decideGraduationPlan(req, res) {
    try {
        const { decision, responseNote, confirmOneYear } = req.body || {};
        if (!["Accepted", "Rejected"].includes(decision)) fail(400, "Decision must be Accepted or Rejected");
        if (typeof responseNote !== "string" || !responseNote.trim()) fail(400, "A response note is required");
        const note = responseNote.trim();
        if (note.length > NOTE_LIMIT) fail(400, `The response note must be at most ${NOTE_LIMIT} characters`);
        if (!mongoose.isValidObjectId(req.params.id)) fail(400, "Invalid graduation plan ID");

        const plan = await GraduationPlan.findById(req.params.id);
        if (!plan || !SUBMITTED_STATUSES.includes(plan.status)) fail(404, "Graduation plan not found");
        if (plan.status !== "Submitted") fail(409, "This graduation plan has already been accepted");

        if (decision === "Accepted") {
            if (confirmOneYear !== true) {
                fail(400, "Confirm that the student can complete the remaining graduation requirements within one year");
            }
            if (!plan.plannedTerms.length) fail(409, "The plan has no planned terms to accept");
            if (!fitsWithinOneYear(plan.plannedTerms)) {
                fail(409, "The plan cannot be accepted because it spans more than one year (the next Winter, Spring and Summer terms)");
            }
            if (plan.exitExamRequest) {
                const exitExam = await ExitExamRequest.findById(plan.exitExamRequest).select("status student");
                if (!exitExam || idOf(exitExam.student) !== idOf(plan.student)) {
                    fail(409, "The plan references an exit-exam request that does not belong to this student");
                }
                if (exitExam.status !== "Approved") {
                    fail(409, `The plan cannot be accepted while its exit-exam request is ${exitExam.status.toLowerCase()}`);
                }
            }
        }

        const now = new Date();
        const entry = { decision, coordinator: req.user._id, responseNote: note, decidedAt: now };
        // Matching on status makes concurrent decisions safe: only one wins.
        const updated = await GraduationPlan.findOneAndUpdate(
            { _id: plan._id, status: "Submitted" },
            {
                $set: decision === "Accepted"
                    ? { status: "Accepted", acceptedAt: now }
                    : { status: "Draft", acceptedAt: null },
                $push: { decisionHistory: entry }
            },
            { returnDocument: "after" }
        );
        if (!updated) fail(409, "This graduation plan was decided by someone else. Reload and try again");

        const student = await Student.findById(plan.student).select("studentId user");
        const label = student?.studentId ? ` for ${student.studentId}` : "";
        if (decision === "Accepted") {
            await notify(plan.advisor, "Graduation plan accepted",
                `The coordinator accepted the graduation plan${label}. Note: ${note}`, plan._id);
            await notify(student?.user, "Your graduation plan was accepted",
                "Your graduation plan has been accepted. You can now view it in the portal.", plan._id);
        } else {
            await notify(plan.advisor, "Graduation plan rejected",
                `The coordinator rejected the graduation plan${label} and returned it to your drafts. Note: ${note}`, plan._id);
        }

        const populated = await populatePlan(GraduationPlan.findById(plan._id)).lean();
        return res.json({
            message: decision === "Accepted"
                ? "Graduation plan accepted"
                : "Graduation plan rejected and returned to the advisor as a private draft",
            graduationPlan: serializePlan(populated)
        });
    } catch (error) {
        return sendError(res, error, "Failed to record the decision");
    }
}

module.exports = {
    listGraduationPlans,
    getGraduationPlan,
    getMyGraduationPlan,
    decideGraduationPlan,
    termIndex,
    fitsWithinOneYear,
    displayStatus
};
