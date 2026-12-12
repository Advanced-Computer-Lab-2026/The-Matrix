// Back on Track: database-side helpers shared by the controller and the jobs.

const Student = require("../models/Student");
const User = require("../models/User");
const AcademicRecord = require("../models/AcademicRecord");
const SupportCase = require("../models/SupportCase");
const SupportOffer = require("../models/SupportOffer");
const SupportMonitoringRun = require("../models/SupportMonitoringRun");
const Notification = require("../models/Notification");
const AdvisingReasonClearance = require("../models/AdvisingReasonClearance");
const sendEmail = require("../utils/sendEmail");
const { TYPES, notifyUsers, notifyStudents, notifyRoles } = require("./notify");
const { evaluateStudent, buildPath } = require("./backOnTrackRules");
const { writeWarningBody } = require("./geminiEmailWriter");

const idOf = value => (value ? String(value._id || value) : null);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const escapeHtml = value => String(value || "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

async function loadRecords(studentId) {
    return AcademicRecord.find({ student: studentId })
        .populate("course", "code name creditHours")
        .populate("term", "academicYear season isActive")
        .lean();
}

// Advisors who can take Back on Track cases: the same advisors who can hold
// advising appointments (active and part of the advising system).
const LIVE_ADVISOR = { role: "advisor", enrollmentStatus: "active", isInAdvisingSystem: true };

async function isLiveAdvisor(id) {
    return Boolean(id) && Boolean(await User.exists({ _id: id, ...LIVE_ADVISOR }));
}

/** The live advisor with the fewest open Back on Track cases, or null. */
async function pickAdvisor() {
    const advisors = await User.find(LIVE_ADVISOR).select("_id fullName").lean();
    if (!advisors.length) return null;
    const loads = await SupportCase.aggregate([
        { $match: { status: "open", advisor: { $in: advisors.map(a => a._id) } } },
        { $group: { _id: "$advisor", count: { $sum: 1 } } }
    ]);
    const byId = new Map(loads.map(entry => [idOf(entry._id), entry.count]));
    return advisors
        .map(advisor => ({ advisor, load: byId.get(idOf(advisor._id)) || 0 }))
        .sort((a, b) => a.load - b.load || String(a.advisor.fullName).localeCompare(String(b.advisor.fullName)))[0].advisor;
}

/** An advising student's own advisor if live; otherwise the least-loaded advisor. */
async function advisorForStudent(student) {
    if (await isLiveAdvisor(student.assignedAdvisor)) return { _id: student.assignedAdvisor };
    return pickAdvisor();
}

/**
 * Open a case for a student or staff assignment. If no advisor
 * is available, the case waits and Administrators are notified.
 */
async function openCase({ student, source, offer = null, advisorId = null }) {
    const advisor = advisorId ? { _id: advisorId } : await advisorForStudent(student);
    const entry = source === "student_request" ? "requested" : "accepted";
    const supportCase = await SupportCase.create({
        student: student._id,
        advisor: advisor?._id || null,
        source,
        offer: offer?._id || null
    });
    if (advisor) {
        await notifyAdvisorAssigned(supportCase, student);
    } else {
        await notifyRoles(["administrator"], {
            type: TYPES.SUPPORT_ADVISOR_ASSIGNED,
            title: "A student is waiting for a Back on Track advisor",
            message: `Student ${student.studentId} ${entry} Back on Track support, but no active advisor is available. Please assign one.`,
            relatedEntityType: "SupportCase",
            relatedEntityId: supportCase._id
        });
    }
    return supportCase;
}

async function notifyAdvisorAssigned(supportCase, student) {
    const advisor = await User.findById(supportCase.advisor).select("fullName").lean();
    await notifyStudents([student], {
        type: TYPES.SUPPORT_ADVISOR_ASSIGNED,
        title: "Your Back on Track advisor",
        message: `${advisor?.fullName || "An advisor"} will support you. Book a meeting from Advising appointments.`,
        relatedEntityType: "SupportCase",
        relatedEntityId: supportCase._id
    });
    await notifyUsers([supportCase.advisor], {
        type: TYPES.SUPPORT_ADVISOR_ASSIGNED,
        title: "New Back on Track student",
        message: `Student ${student.studentId} ${supportCase.source === "student_request" ? "requested Back on Track support and is now in your cases." : "is now in your Back on Track cases."}`,
        relatedEntityType: "SupportCase",
        relatedEntityId: supportCase._id
    });
}

/** The advisor a student meets for Back on Track, if they have an open case. */
async function supportAdvisorId(studentId, session = null) {
    const supportCase = await SupportCase.findOne({ student: studentId, status: "open", advisor: { $ne: null } })
        .select("advisor").session(session).lean();
    return supportCase ? supportCase.advisor : null;
}

async function sendOfferReminders(now = new Date()) {
    const offers = SupportOffer.find({ status: "pending", reminderSentAt: null, remindAt: { $type: "date", $lte: now } })
        .select("student remindAt").populate({ path: "student", select: "user", populate: { path: "user", select: "enrollmentStatus" } }).lean().cursor();
    let sent = 0;
    for await (const offer of offers) {
        const user = offer.student?.user;
        if (user?.enrollmentStatus !== "active") continue;
        const dedupeKey = `bot-offer-reminder:${offer._id}:${+offer.remindAt}`;
        const filter = { _id: offer._id, status: "pending", remindAt: offer.remindAt, reminderSentAt: null };
        if (!await SupportOffer.exists(filter)) continue;
        const delivered = await notifyUsers([user._id], {
            type: TYPES.SUPPORT_OFFERED, title: "Your Back on Track offer is still available",
            message: "Open Back on Track when you're ready to respond to your support offer.",
            relatedEntityType: "SupportOffer", relatedEntityId: offer._id, dedupeKey
        });
        if (delivered || await Notification.exists({ dedupeKey: `${dedupeKey}:${user._id}` })) {
            await SupportOffer.updateOne(filter, { $set: { reminderSentAt: now } });
        }
        sent += delivered;
    }
    return { sent };
}

/**
 * UC-4: the AI monitor. Checks every active student and warns those who match
 * any of the three signals. Safe to run repeatedly: one offer per student per term.
 */
async function runMonitoring({ now, mailer = sendEmail, writer = writeWarningBody,
    delayMs = Number(process.env.BACK_ON_TRACK_EMAIL_DELAY_MS ?? 1500), onProgress = () => {}, previewCandidates, confirmedCandidates } = {}) {
    const summary = { total: 0, checked: 0, flagged: 0, offersCreated: 0, advisorsAlerted: 0, emailsSent: 0, emailsFailed: 0, writtenByGemini: 0, skipped: 0 };
    const approved = confirmedCandidates && new Map(confirmedCandidates.map(candidate => [idOf(candidate.student), candidate]));
    const students = (await Student.find(approved ? { _id: { $in: [...approved.keys()] } } : {}).populate("user", "email fullName enrollmentStatus").lean())
        .filter(student => student.user && student.user.enrollmentStatus === "active");
    summary.total = students.length;
    await onProgress({ ...summary, step: "checking" });
    let first = true;

    for (const student of students) {
        summary.checked += 1;
        await onProgress({ ...summary, step: "checking" });
        try {
            const result = evaluateStudent({ student, records: await loadRecords(student._id) });
            if (!result.signals.length) continue;
            summary.flagged += 1;
            const candidate = approved?.get(idOf(student._id));
            if (candidate && candidate.termKey !== result.termKey) { summary.skipped += 1; continue; }

            // Already supported: tell the case advisor instead of sending a new offer.
            const openCaseDoc = await SupportCase.findOne({ student: student._id, status: "open" }).lean();
            if (openCaseDoc) {
                if (openCaseDoc.advisor) {
                    if (previewCandidates) {
                        previewCandidates.push({ student: student._id, termKey: result.termKey, action: "advisor" });
                        summary.advisorsAlerted += 1;
                        continue;
                    }
                    if (!candidate || candidate.action === "advisor") {
                        summary.advisorsAlerted += await notifyUsers([openCaseDoc.advisor], {
                            type: TYPES.STUDENT_GRADES_DROPPED,
                            title: "One of your students may need you",
                            message: `The AI monitor flagged ${student.studentId}: ${result.signals.map(s => s.detail).join(" ")}`,
                            relatedEntityType: "SupportCase",
                            relatedEntityId: openCaseDoc._id,
                            dedupeKey: `bot-grades:${openCaseDoc._id}:${result.termKey}`
                        });
                    }
                }
                continue;
            }
            if (candidate?.action === "advisor") { summary.skipped += 1; continue; }

            // One AI offer per student per term; a dismissed one blocks new emails until next term.
            const exists = await SupportOffer.exists({ student: student._id, source: "ai_warning", termKey: result.termKey });
            const pending = await SupportOffer.exists({ student: student._id, status: "pending" });
            if (exists || pending) { summary.skipped += 1; continue; }

            if (previewCandidates) {
                previewCandidates.push({ student: student._id, termKey: result.termKey, action: student.user.email ? "email" : "offer" });
                summary.offersCreated += 1;
                continue;
            }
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
                message: "Back on Track offers you free one-to-one support from an academic advisor. Open Back on Track to accept or dismiss.",
                relatedEntityType: "SupportOffer",
                relatedEntityId: offer._id
            });

            if (!student.user.email || candidate?.action === "offer") {
                await SupportOffer.updateOne({ _id: offer._id }, { $set: { "email.status": "skipped" } });
                continue;
            }
            if (!first && delayMs > 0) await sleep(delayMs); // stay under the free-tier rate limit
            first = false;

            await onProgress({ ...summary, step: "writing" });
            const { body, writtenBy } = await writer(result);
            if (writtenBy === "gemini") summary.writtenByGemini += 1;
            const name = student.user.fullName || "Student";
            await onProgress({ ...summary, step: "sending" });
            try {
                await mailer({
                    to: student.user.email,
                    subject: "Back on Track: we're here to help",
                    text: `Dear ${name},\n\n${body}\n\nBack on Track, GUC Student Success`,
                    html: `<p>Dear ${escapeHtml(name)},</p>${body.split(/\n{2,}/).map(p => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("")}<p>Back on Track, GUC Student Success</p>`
                });
                await SupportOffer.updateOne({ _id: offer._id }, { $set: { "email.status": "sent", "email.writtenBy": writtenBy, "email.sentAt": now || new Date() } });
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
    await onProgress({ ...summary, step: "done" });
    return summary;
}

// The monitor can take minutes (Gemini + email per flagged student), so staff
// start it in the background and poll its progress.
const runView = run => ({
    id: idOf(run._id), running: run.status === "running", status: run.status, startedAt: run.startedAt,
    finishedAt: run.finishedAt, startedBy: run.startedBy, progress: run.progress, summary: run.summary, error: run.error
});
const leaseUntil = () => new Date(Date.now() + 5 * 60 * 1000);

async function previewMonitoring(user) {
    const candidates = [];
    const summary = await runMonitoring({ previewCandidates: candidates });
    const preview = {
        checked: summary.checked, flagged: summary.flagged, offers: summary.offersCreated,
        advisorAlerts: summary.advisorsAlerted, emails: candidates.filter(candidate => candidate.action === "email").length
    };
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const run = await SupportMonitoringRun.create({ status: "preview", owner: user._id, candidates, preview, expiresAt });
    return { ...preview, id: idOf(run._id), expiresAt };
}

async function monitoringStatus() {
    await SupportMonitoringRun.updateMany({ status: "running", leaseUntil: { $lte: new Date() } },
        { $set: { status: "failed", finishedAt: new Date(), error: "The monitoring run was interrupted." }, $unset: { candidates: 1 } });
    const history = (await SupportMonitoringRun.find({ startedAt: { $ne: null } }).sort({ startedAt: -1 }).limit(20).lean()).map(runView);
    return { status: history[0] || { running: false }, history };
}

async function startMonitoring({ user, previewId }) {
    await SupportMonitoringRun.init();
    const { status } = await monitoringStatus();
    if (status.running) return { started: false, status };
    let run;
    try {
        run = await SupportMonitoringRun.findOneAndUpdate({
            _id: previewId, owner: user._id, status: "preview", expiresAt: { $gt: new Date() }
        }, {
            $set: { status: "running", startedAt: new Date(), startedBy: user.fullName || user.email,
                leaseUntil: leaseUntil(), progress: { step: "starting", checked: 0, total: 0 } },
            $unset: { expiresAt: 1 }
        }, { returnDocument: "after" }).select("+candidates");
    } catch (error) {
        if (error.code !== 11000) throw error;
        return { started: false, status: (await monitoringStatus()).status };
    }
    if (!run) return null;
    void executeMonitoring(run);
    return { started: true, status: runView(run) };
}

async function executeMonitoring(run) {
    const filter = { _id: run._id, status: "running" };
    try {
        const summary = await runMonitoring({
            confirmedCandidates: run.candidates,
            onProgress: async progress => {
                const updated = await SupportMonitoringRun.updateOne(filter, { $set: { progress, leaseUntil: leaseUntil() } });
                if (!updated.matchedCount) throw new Error("Monitoring run interrupted");
            }
        });
        await SupportMonitoringRun.updateOne(filter, { $set: { status: "completed", finishedAt: new Date(), summary }, $unset: { candidates: 1 } });
    } catch (error) {
        console.error("[back-on-track] monitoring run failed:", error.message);
        await SupportMonitoringRun.updateOne(filter, { $set: { status: "failed", finishedAt: new Date(), error: "The monitoring run could not finish." },
            $unset: { candidates: 1 } }).catch(writeError => console.error("[back-on-track] saving run failed:", writeError.message));
    }
}

/** UC-14 for one student. */
async function pathFor(student, loadedRecords) {
    const [records, clearances] = await Promise.all([
        loadedRecords ?? loadRecords(student._id),
        AdvisingReasonClearance.find({ student: student._id }).lean()
    ]);
    return buildPath({ student, records, clearances });
}

/**
 * UC-14: when every advising reason is cleared, congratulate the student once
 * and tell the case advisor (and the assigned advisor, if different).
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
    await notifyUsers([...new Set([supportCase.advisor, student.assignedAdvisor].filter(Boolean).map(idOf))], payload);
    return true;
}

module.exports = {
    LIVE_ADVISOR,
    isLiveAdvisor,
    pickAdvisor,
    advisorForStudent,
    openCase,
    notifyAdvisorAssigned,
    supportAdvisorId,
    sendOfferReminders,
    runMonitoring,
    previewMonitoring,
    startMonitoring,
    monitoringStatus,
    pathFor,
    checkAllCleared,
    loadRecords
};
