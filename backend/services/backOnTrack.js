// Back on Track: database-side helpers shared by the controller and the jobs.

const Student = require("../models/Student");
const User = require("../models/User");
const AcademicRecord = require("../models/AcademicRecord");
const SupportCase = require("../models/SupportCase");
const SupportOffer = require("../models/SupportOffer");
const AdvisorRecommendation = require("../models/AdvisorRecommendation");
const AdvisingReasonClearance = require("../models/AdvisingReasonClearance");
const sendEmail = require("../utils/sendEmail");
const { TYPES, notifyUsers, notifyStudents, notifyRoles, notifyCoordinators } = require("./notify");
const { evaluateStudent, buildPath } = require("./backOnTrackRules");
const { writeWarningBody } = require("./geminiEmailWriter");

const DAY = 24 * 60 * 60 * 1000;
const idOf = value => (value ? String(value._id || value) : null);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const escapeHtml = value => String(value || "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

async function loadRecords(studentId) {
    return AcademicRecord.find({ student: studentId })
        .populate("course", "code name creditHours")
        .populate("term", "academicYear season isActive")
        .lean();
}

/** The active counselor with the fewest open cases (UC-6), or null. */
async function pickCounselor() {
    const counselors = await User.find({ role: "counselor", enrollmentStatus: "active" }).select("_id fullName").lean();
    if (!counselors.length) return null;
    const loads = await SupportCase.aggregate([
        { $match: { status: "open", counselor: { $in: counselors.map(c => c._id) } } },
        { $group: { _id: "$counselor", count: { $sum: 1 } } }
    ]);
    const byId = new Map(loads.map(entry => [idOf(entry._id), entry.count]));
    return counselors
        .map(counselor => ({ counselor, load: byId.get(idOf(counselor._id)) || 0 }))
        .sort((a, b) => a.load - b.load || String(a.counselor.fullName).localeCompare(String(b.counselor.fullName)))[0].counselor;
}

/**
 * Open a case for a student (UC-6 accept, UC-2 admin assignment).
 * Assigns the least-loaded counselor unless one is given. If no counselor
 * exists, the case waits and Administrators are notified.
 */
async function openCase({ student, source, offer = null, counselorId = null }) {
    const counselor = counselorId ? { _id: counselorId } : await pickCounselor();
    const supportCase = await SupportCase.create({
        student: student._id,
        counselor: counselor?._id || null,
        source,
        offer: offer?._id || null
    });
    if (counselor) {
        await notifyCounselorAssigned(supportCase, student);
    } else {
        await notifyRoles(["administrator"], {
            type: TYPES.COUNSELOR_ASSIGNED,
            title: "A student is waiting for a counselor",
            message: `Student ${student.studentId} accepted Back on Track support, but no active counselor exists. Please assign one.`,
            relatedEntityType: "SupportCase",
            relatedEntityId: supportCase._id
        });
    }
    return supportCase;
}

async function notifyCounselorAssigned(supportCase, student) {
    const counselor = await User.findById(supportCase.counselor).select("fullName").lean();
    await notifyStudents([student], {
        type: TYPES.COUNSELOR_ASSIGNED,
        title: "Your counselor",
        message: `${counselor?.fullName || "A counselor"} is your Back on Track counselor. You can book a session from the Back on Track page.`,
        relatedEntityType: "SupportCase",
        relatedEntityId: supportCase._id
    });
    await notifyUsers([supportCase.counselor], {
        type: TYPES.COUNSELOR_ASSIGNED,
        title: "New student assigned",
        message: `Student ${student.studentId} has been assigned to you.`,
        relatedEntityType: "SupportCase",
        relatedEntityId: supportCase._id
    });
}

/**
 * UC-4: the AI monitor. Checks every active student and warns those who match
 * any of the three signals. Safe to run repeatedly: one offer per student per term.
 */
async function runMonitoring({ now = new Date(), mailer = sendEmail, writer = writeWarningBody, delayMs = Number(process.env.BACK_ON_TRACK_EMAIL_DELAY_MS ?? 1500), onProgress = () => {} } = {}) {
    const summary = { total: 0, checked: 0, flagged: 0, offersCreated: 0, counselorsAlerted: 0, emailsSent: 0, emailsFailed: 0, writtenByGemini: 0, skipped: 0 };
    const students = (await Student.find({}).populate("user", "email fullName enrollmentStatus").lean())
        .filter(student => student.user && student.user.enrollmentStatus === "active");
    summary.total = students.length;
    onProgress({ ...summary, step: "checking" });
    let first = true;

    for (const student of students) {
        summary.checked += 1;
        onProgress({ ...summary, step: "checking", current: student.studentId });
        try {
            const result = evaluateStudent({ student, records: await loadRecords(student._id) });
            if (!result.signals.length) continue;
            summary.flagged += 1;

            // Already supported: tell the counselor instead of sending a new offer.
            const openCaseDoc = await SupportCase.findOne({ student: student._id, status: "open" }).lean();
            if (openCaseDoc) {
                if (openCaseDoc.counselor) {
                    summary.counselorsAlerted += await notifyUsers([openCaseDoc.counselor], {
                        type: TYPES.STUDENT_GRADES_DROPPED,
                        title: "One of your students may need you",
                        message: `The AI monitor flagged ${student.studentId}: ${result.signals.map(s => s.detail).join(" ")}`,
                        relatedEntityType: "SupportCase",
                        relatedEntityId: openCaseDoc._id,
                        dedupeKey: `bot-grades:${openCaseDoc._id}:${result.termKey}`
                    });
                }
                continue;
            }

            // One AI offer per student per term; a dismissed one blocks new emails until next term.
            const exists = await SupportOffer.exists({ student: student._id, source: "ai_warning", termKey: result.termKey });
            const pending = await SupportOffer.exists({ student: student._id, status: "pending" });
            if (exists || pending) { summary.skipped += 1; continue; }

            let offer;
            try {
                offer = await SupportOffer.create({
                    student: student._id, source: "ai_warning", termKey: result.termKey, signals: result.signals
                });
            } catch (error) {
                if (error.code === 11000) { summary.skipped += 1; continue; }
                throw error;
            }
            summary.offersCreated += 1;

            await notifyStudents([student], {
                type: TYPES.SUPPORT_OFFERED,
                title: "We noticed a change in your results",
                message: "Back on Track offers you a free, confidential appointment with a counselor. Open Back on Track to accept or dismiss.",
                relatedEntityType: "SupportOffer",
                relatedEntityId: offer._id
            });

            if (!student.user.email) {
                await SupportOffer.updateOne({ _id: offer._id }, { $set: { "email.status": "skipped" } });
                continue;
            }
            if (!first && delayMs > 0) await sleep(delayMs); // stay under the free-tier rate limit
            first = false;

            onProgress({ ...summary, step: "writing", current: student.studentId });
            const { body, writtenBy } = await writer(result);
            if (writtenBy === "gemini") summary.writtenByGemini += 1;
            const name = student.user.fullName || "Student";
            onProgress({ ...summary, step: "sending", current: student.studentId });
            try {
                await mailer({
                    to: student.user.email,
                    subject: "Back on Track: we're here to help",
                    text: `Dear ${name},\n\n${body}\n\nBack on Track, GUC Student Success`,
                    html: `<p>Dear ${escapeHtml(name)},</p>${body.split(/\n{2,}/).map(p => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("")}<p>Back on Track, GUC Student Success</p>`
                });
                await SupportOffer.updateOne({ _id: offer._id }, { $set: { "email.status": "sent", "email.writtenBy": writtenBy, "email.sentAt": now } });
                summary.emailsSent += 1;
            } catch (error) {
                // The in-app offer still stands.
                await SupportOffer.updateOne({ _id: offer._id }, { $set: { "email.status": "failed", "email.writtenBy": writtenBy } });
                summary.emailsFailed += 1;
                console.error("[back-on-track] warning email failed:", error.code || error.message);
            }
        } catch (error) {
            console.error("[back-on-track] monitoring failed for a student:", error.message);
        }
    }
    onProgress({ ...summary, step: "done" });
    return summary;
}

// The monitor can take minutes (Gemini + email per flagged student), so staff
// start it in the background and poll its progress.
let monitorState = { running: false, startedAt: null, finishedAt: null, startedBy: null, progress: null, summary: null, error: null };

function monitoringStatus() {
    return { ...monitorState };
}

function startMonitoring({ startedBy = null, run = runMonitoring } = {}) {
    if (monitorState.running) return { started: false, status: monitoringStatus() };
    monitorState = { running: true, startedAt: new Date(), finishedAt: null, startedBy, progress: { step: "starting", checked: 0, total: 0 }, summary: null, error: null };
    Promise.resolve()
        .then(() => run({ onProgress: progress => { monitorState.progress = progress; } }))
        .then(summary => { monitorState = { ...monitorState, running: false, finishedAt: new Date(), summary }; })
        .catch(error => {
            console.error("[back-on-track] monitoring run failed:", error);
            monitorState = { ...monitorState, running: false, finishedAt: new Date(), error: error.message || "Monitoring failed" };
        });
    return { started: true, status: monitoringStatus() };
}

/** UC-14 for one student. */
async function pathFor(student) {
    const [records, clearances] = await Promise.all([
        loadRecords(student._id),
        AdvisingReasonClearance.find({ student: student._id }).lean()
    ]);
    return buildPath({ student, records, clearances });
}

/**
 * UC-14: when every advising reason is cleared, congratulate the student once
 * and tell the counselor and advisor.
 */
async function checkAllCleared(student) {
    if (student.studentType !== "advising") return false;
    const path = await pathFor(student);
    if (!path.allCleared) return false;
    const supportCase = await SupportCase.findOneAndUpdate(
        { student: student._id, status: "open", clearedAllReasonsAt: null },
        { $set: { clearedAllReasonsAt: new Date() } },
        { returnDocument: "after" }
    );
    if (!supportCase) return false;
    const payload = {
        type: TYPES.ADVISING_REASONS_CLEARED,
        title: "Every advising reason is cleared",
        message: `Student ${student.studentId} has cleared every advising reason.`,
        relatedEntityType: "SupportCase",
        relatedEntityId: supportCase._id
    };
    await notifyStudents([student], { ...payload, message: "Congratulations! You have cleared every advising reason." });
    await notifyUsers([supportCase.counselor, student.assignedAdvisor].filter(Boolean), payload);
    return true;
}

/** UC-18: remind advisors about recommendations unanswered for 7 days. */
async function remindStaleRecommendations({ now = new Date() } = {}) {
    const stale = await AdvisorRecommendation.find({
        status: "pending", remindedAt: null, createdAt: { $lte: new Date(now.getTime() - 7 * DAY) }
    }).populate("student", "studentId").lean();
    let reminded = 0;
    for (const recommendation of stale) {
        const payload = {
            type: TYPES.COUNSELOR_RECOMMENDATION,
            title: "Reminder: counselor recommendation waiting",
            message: `A counselor's recommendation for ${recommendation.student?.studentId || "a student"} has been waiting for 7 days.`,
            relatedEntityType: "AdvisorRecommendation",
            relatedEntityId: recommendation._id,
            dedupeKey: `bot-rec-reminder:${recommendation._id}`
        };
        if (recommendation.recipientRole === "advisor" && recommendation.advisor) await notifyUsers([recommendation.advisor], payload);
        else await notifyCoordinators(payload);
        await AdvisorRecommendation.updateOne({ _id: recommendation._id }, { $set: { remindedAt: now } });
        reminded += 1;
    }
    return reminded;
}

let timer = null;
/** Hourly: recommendation reminders. The AI monitor is run by staff after grades are released. */
function startBackOnTrackJobs() {
    if (timer || process.env.NODE_ENV === "test") return;
    timer = setInterval(() => {
        remindStaleRecommendations().catch(error => console.error("[back-on-track] reminder job failed:", error.message));
    }, 60 * 60 * 1000);
    timer.unref?.();
}

module.exports = {
    pickCounselor,
    openCase,
    notifyCounselorAssigned,
    runMonitoring,
    startMonitoring,
    monitoringStatus,
    pathFor,
    checkAllCleared,
    remindStaleRecommendations,
    startBackOnTrackJobs,
    loadRecords
};
