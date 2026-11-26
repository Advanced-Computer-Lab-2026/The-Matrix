// Settlement of coordinator-approved extra-hours requests by the advising student.
//
// Requirement 90  choose "Pay Now" or "Next Installment" (stays Awaiting Payment Choice until confirmed)
// Requirement 91  pay now from the wallet or through a sandbox third-party gateway
// Requirement 92  confirm deferral to the next university installment
// Requirement 93  retry a failed or cancelled gateway payment
// Requirement 94  view / download a paid receipt or a deferred-payment confirmation
// Requirement 97  view the extra-hours payment and deferred-charge history
// Requirement 98, 99, 100, 101, 102, 127  Coordinator/Administrator financial records management
//
// Approved hours and courses become usable only when the request's settlement
// status is "Paid" or "Deferred to Next Installment" (enforced by the shared
// advising draft policy), so they are activated exactly when payment succeeds
// or the deferral is confirmed.

const crypto = require("node:crypto");
const mongoose = require("mongoose");
const Student = require("../models/Student");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const FinancialRecord = require("../models/FinancialRecord");
const WalletTransaction = require("../models/WalletTransaction");
const AcademicTerm = require("../models/AcademicTerm");
const Schedule = require("../models/Schedule");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const { academicPolicy, calculateCreditHours } = require("../services/advisingDraft");
const { refreshDraftSeats } = require("../services/draftSeats");
const policy = require("../services/settlementPolicy");
const gateways = require("../services/paymentGateway");
const { TYPES, notifyStudents } = require("../services/notify");
const coordinatorAlerts = require("../services/coordinatorNotifications");
const { writeSettlementPdf } = require("../utils/settlementPdf");

const idOf = value => String(value?._id || value);
function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function validId(id, label = "request") {
    if (typeof id !== "string" || !mongoose.isValidObjectId(id)) fail(400, `Invalid ${label} ID`);
}
function handleError(res, error) {
    if (!error.status) console.error("Extra-hours settlement error:", error);
    return res.status(error.status || 500).json({ message: error.status ? error.message : "The settlement could not be completed. Please try again." });
}
function studentOnly(user) {
    if (user?.role !== "advising_student") fail(403, "Only the advising student can settle extra-hours requests");
}
const sha256 = value => crypto.createHash("sha256").update(String(value)).digest("hex");
const egp = value => `EGP ${Number(value || 0).toLocaleString("en-US")}`;

async function transaction(work) {
    const session = await mongoose.startSession();
    try {
        let result;
        await session.withTransaction(async () => { result = await work(session); },
            { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
        return result;
    } finally { await session.endSession(); }
}

// Serializes every settlement write for one student (same revision lock as drafts and approvals).
async function lockStudent(studentId, session) {
    const student = await Student.findOneAndUpdate({ _id: studentId }, { $inc: { advisingRevision: 1 } },
        { returnDocument: "after", session });
    if (!student) fail(404, "Student not found");
    return student;
}

function assertOwner(user, student) {
    if (!student || idOf(student.user) !== idOf(user)) fail(403, "You can only settle your own extra-hours requests");
    if (student.studentType !== "advising") fail(403, "Extra-hours settlement is only available to advising students");
}

async function ownStudent(user) {
    const student = await Student.findOne({ user: user._id });
    if (!student) fail(404, "Student record not found");
    assertOwner(user, student);
    return student;
}

function history(status, user, note) {
    return { status, changedBy: user?._id || user || null, note, changedAt: new Date() };
}

function publicBaseUrl(req) {
    const configured = (process.env.PUBLIC_API_URL || "").trim().replace(/\/$/, "");
    return configured || `${req.protocol}://${req.get("host")}`;
}

function populateRequest(query) {
    return query.populate("term", "season academicYear").populate("courses.course", "code name creditHours");
}

async function currentWalletBalance(student, session = null) {
    const latest = await WalletTransaction.findOne({ student: student._id }).sort({ createdAt: -1, _id: -1 }).session(session).lean();
    return policy.walletBalance(student, latest);
}

// ---------- Gateway attempt resolution ----------

const STATUS_FOR_STATE = { paid: "Paid", failed: "Failed", expired: "Failed", cancelled: "Cancelled" };

/** Applies a final gateway outcome to a pending attempt exactly once. */
async function applyOutcome(recordId, outcome) {
    const status = STATUS_FOR_STATE[outcome.state];
    if (!status) return { changed: false };
    const result = await transaction(async session => {
        const pending = await FinancialRecord.findOne({ _id: recordId, status: "Pending" }).session(session);
        if (!pending) return { changed: false };
        const student = await lockStudent(pending.student, session);
        const now = new Date();
        const reason = outcome.failureReason || (status === "Cancelled" ? "Payment was cancelled before completion" : "The payment did not go through");
        const set = status === "Paid"
            ? { status, paidAt: now, transactionReference: outcome.paymentReference || policy.reference("GW", now), failureReason: "" }
            : status === "Failed" ? { status, failedAt: now, failureReason: reason } : { status, cancelledAt: now, failureReason: reason };
        const record = await FinancialRecord.findOneAndUpdate({ _id: recordId, status: "Pending" }, { $set: set },
            { returnDocument: "after", runValidators: true, session });
        if (!record) return { changed: false };
        const note = status === "Paid"
            ? `Paid through the payment gateway · ${record.transactionReference}`
            : `Gateway payment attempt ${record.attempt} ${status.toLowerCase()}: ${reason}`;
        const filter = status === "Paid"
            ? { _id: record.extraHoursRequest, requestStatus: "Approved", settlementStatus: { $nin: ["Paid", "Deferred to Next Installment", "Refunded"] } }
            : { _id: record.extraHoursRequest, requestStatus: "Approved", settlementStatus: "Awaiting Payment Choice" };
        const request = await ExtraHoursRequest.findOneAndUpdate(filter,
            { $set: { settlementStatus: status, settlementOption: "Pay Now" }, $push: { statusHistory: history(status, student.user, note) } },
            { returnDocument: "after", runValidators: true, session });
        if (status === 'Paid' && !request) {
            record.reversalRequired = true;
            record.reversalReason = 'A gateway payment completed after the request was already settled or closed';
            await record.save({ session });
        }
        return { changed: true, record, request, student };
    });
    if (!result.changed) return result;
    const { record, request } = result;
    if (record.status === "Paid" && !request) {
        // Money was collected for a request that can no longer use it; a coordinator must refund it.
        await coordinatorAlerts.financialReversalRequested(record, { reason: "A gateway payment completed after the request was already settled" });
    }
    await notifyStudents([record.student], record.status === "Paid" ? {
        type: TYPES.PAYMENT_COMPLETED,
        title: "Extra-hours payment received",
        message: request
            ? `Your payment of ${egp(record.amount)} was received (reference ${record.transactionReference}). Your approved extra hours are now active.`
            : `Your payment of ${egp(record.amount)} was received, but this request could no longer use it. A coordinator has been notified to review the refund.`,
        relatedEntityType: "FinancialRecord", relatedEntityId: record._id, dedupeKey: `payment-completed:${record._id}`
    } : {
        type: TYPES.PAYMENT_FAILED,
        title: record.status === "Cancelled" ? "Extra-hours payment cancelled" : "Extra-hours payment failed",
        message: `Your gateway payment of ${egp(record.amount)} was ${record.status.toLowerCase()}. You can retry it from Extra-hours requests.`,
        relatedEntityType: "FinancialRecord", relatedEntityId: record._id, dedupeKey: `payment-failed:${record._id}`
    });
    return result;
}

/**
 * Brings a pending gateway attempt up to date with the gateway.
 * cancel=true also closes an open checkout (the student cancelled or switched method).
 */
async function syncAttempt(record, { cancel = false } = {}) {
    if (!record || record.settlementOption !== "gateway" || record.status !== "Pending") return { changed: false };
    if (!record.gatewaySessionId) {
        // The checkout page was never created; nothing can have been charged.
        const stale = Date.now() - new Date(record.createdAt || 0).getTime() > 2 * 60 * 1000;
        if (!cancel && !stale) return { changed: false };
        return applyOutcome(record._id, { state: "failed", failureReason: "The payment page could not be opened" });
    }
    const gateway = gateways.gatewayFor(record.gatewayProvider);
    let outcome = cancel ? await gateway.expireCheckout(record.gatewaySessionId) : await gateway.retrieveCheckout(record.gatewaySessionId);
    if (cancel && outcome.state === "expired") outcome = { state: "cancelled", failureReason: "Payment was cancelled before completion" };
    if (outcome.state === "open") return { changed: false };
    return applyOutcome(record._id, outcome);
}

async function syncRequestAttempts(requestId, options) {
    const pending = await FinancialRecord.find({ extraHoursRequest: requestId, settlementOption: "gateway", status: "Pending" });
    for (const record of pending) await syncAttempt(record, options);
}

async function loadOwnedRequest(user, requestId) {
    validId(requestId);
    const request = await ExtraHoursRequest.findById(requestId).select("student").lean();
    if (!request) fail(404, "Extra-hours request not found");
    const student = await Student.findById(request.student);
    assertOwner(user, student);
    return { request, student };
}

async function settlementView(requestId, student) {
    const [request, records] = await Promise.all([
        populateRequest(ExtraHoursRequest.findById(requestId)).populate("decidedBy", "fullName email").lean(),
        FinancialRecord.find({ extraHoursRequest: requestId }).sort({ createdAt: -1, _id: -1 }).lean()
    ]);
    const actions = policy.settlementActions(request, records);
    let provider = null;
    try { provider = gateways.configuredProvider(); } catch { provider = null; }
    return {
        request,
        records: records.map(record => ({
            ...policy.historyEntry(record, null),
            gatewayCheckoutUrl: record.status === "Pending" ? record.gatewayCheckoutUrl : null
        })),
        actions: { ...actions, pendingAttempt: actions.pendingAttempt ? String(actions.pendingAttempt._id) : null },
        walletBalance: await currentWalletBalance(student),
        gatewayProvider: provider,
        nextInstallment: policy.nextInstallment(request?.term)
    };
}

// ---------- Endpoints ----------

// GET /api/payments/extra-hours/:requestId
async function getSettlement(req, res) {
    try {
        studentOnly(req.user);
        const { student } = await loadOwnedRequest(req.user, req.params.requestId);
        await syncRequestAttempts(req.params.requestId);
        return res.json(await settlementView(req.params.requestId, student));
    } catch (error) { return handleError(res, error); }
}

// Requirement 90. PATCH /api/payments/extra-hours/:requestId/choice  { settlementOption }
async function chooseExtraHoursSettlement(req, res) {
    try {
        studentOnly(req.user);
        const option = req.body?.settlementOption;
        if (!["Pay Now", "Next Installment"].includes(option)) fail(400, "Choose Pay Now or Next Installment");
        const { student } = await loadOwnedRequest(req.user, req.params.requestId);
        await syncRequestAttempts(req.params.requestId);
        await transaction(async session => {
            const request = await ExtraHoursRequest.findById(req.params.requestId).session(session);
            if (!request) fail(404, "Extra-hours request not found");
            assertOwner(req.user, await lockStudent(request.student, session));
            const records = await FinancialRecord.find({ extraHoursRequest: request._id }).session(session).lean();
            policy.assertAction(policy.settlementActions(request, records), "canChoose", "This request is not awaiting a settlement choice");
            if (request.settlementOption === option && request.settlementStatus === "Awaiting Payment Choice") return request;
            const updated = await ExtraHoursRequest.findOneAndUpdate(
                { _id: request._id, requestStatus: "Approved", settlementStatus: request.settlementStatus },
                { $set: { settlementOption: option, settlementStatus: "Awaiting Payment Choice" },
                    $push: { statusHistory: history("Awaiting Payment Choice", req.user,
                        option === "Pay Now" ? "Student chose to pay now" : "Student chose to add the amount to the next installment (not yet confirmed)") } },
                { returnDocument: "after", runValidators: true, session });
            if (!updated) fail(409, "The request has already changed. Refresh and try again.");
            return updated;
        });
        const view = await settlementView(req.params.requestId, student);
        return res.json({ message: option === "Pay Now"
            ? "Pay now selected. Choose your wallet or the payment gateway."
            : "Next installment selected. Confirm to add the amount to your next installment.", ...view });
    } catch (error) { return handleError(res, error); }
}

// Requirement 91. POST /api/payments/extra-hours/:requestId/wallet
async function payWithWallet(req, res) {
    try {
        studentOnly(req.user);
        await loadOwnedRequest(req.user, req.params.requestId);
        await syncRequestAttempts(req.params.requestId, { cancel: true });
        const result = await transaction(async session => {
            const request = await ExtraHoursRequest.findById(req.params.requestId).session(session);
            if (!request) fail(404, "Extra-hours request not found");
            const student = await lockStudent(request.student, session);
            assertOwner(req.user, student);
            const records = await FinancialRecord.find({ extraHoursRequest: request._id }).session(session).lean();
            policy.assertAction(policy.settlementActions(request, records), "canPayNow", "Choose Pay Now before paying");
            const amount = policy.money(request.totalCost);
            const balance = await currentWalletBalance(student, session);
            if (balance < amount) fail(409, `Insufficient wallet balance: ${egp(balance)} available, ${egp(amount)} required. Use the payment gateway or add the amount to your next installment.`);
            const now = new Date();
            const balanceAfter = policy.money(balance - amount);
            const [record] = await FinancialRecord.create([{ student: student._id, extraHoursRequest: request._id, amount,
                settlementOption: "wallet", status: "Paid", transactionReference: policy.reference("WAL", now), paidAt: now }], { session });
            await WalletTransaction.create([{ student: student._id, type: "debit", reason: "payment", amount,
                relatedExtraHoursRequest: request._id, relatedFinancialRecord: record._id, balanceAfter }], { session });
            await Student.updateOne({ _id: student._id }, { $set: { walletBalance: balanceAfter } }, { session });
            const updated = await ExtraHoursRequest.findOneAndUpdate(
                { _id: request._id, requestStatus: "Approved", settlementStatus: request.settlementStatus },
                { $set: { settlementStatus: "Paid", settlementOption: "Pay Now" },
                    $push: { statusHistory: history("Paid", req.user, `Paid from wallet · ${record.transactionReference}`) } },
                { returnDocument: "after", runValidators: true, session });
            if (!updated) fail(409, "The request has already changed. Refresh and try again.");
            return { record, balanceAfter };
        });
        await notifyStudents([result.record.student], {
            type: TYPES.PAYMENT_COMPLETED,
            title: "Extra-hours payment received",
            message: `${egp(result.record.amount)} was paid from your wallet (reference ${result.record.transactionReference}). Your approved extra hours are now active.`,
            relatedEntityType: "FinancialRecord", relatedEntityId: result.record._id, dedupeKey: `payment-completed:${result.record._id}`
        });
        return res.status(201).json({ message: "Payment completed from your wallet. Your approved extra hours are now active.",
            record: policy.historyEntry(result.record, null), walletBalance: result.balanceAfter });
    } catch (error) { return handleError(res, error); }
}

async function startGateway(req, res, { retry }) {
    try {
        studentOnly(req.user);
        await loadOwnedRequest(req.user, req.params.requestId);
        await syncRequestAttempts(req.params.requestId);
        const gateway = gateways.currentGateway();
        const token = crypto.randomBytes(24).toString("hex");
        const { record, request } = await transaction(async session => {
            const request = await ExtraHoursRequest.findById(req.params.requestId).session(session);
            if (!request) fail(404, "Extra-hours request not found");
            const student = await lockStudent(request.student, session);
            assertOwner(req.user, student);
            const records = await FinancialRecord.find({ extraHoursRequest: request._id }).session(session).lean();
            const actions = policy.settlementActions(request, records);
            if (retry) policy.assertAction(actions, "canRetry", "Only a failed or cancelled gateway payment can be retried");
            policy.assertAction(actions, "canPayNow", "Choose Pay Now before paying");
            const attempt = records.filter(r => r.settlementOption === "gateway").length + 1;
            const [record] = await FinancialRecord.create([{ student: student._id, extraHoursRequest: request._id,
                amount: policy.money(request.totalCost), settlementOption: "gateway", status: "Pending",
                gatewayProvider: gateway.name, attempt, gatewayReturnTokenHash: sha256(token) }], { session });
            if (request.settlementStatus !== "Awaiting Payment Choice") {
                const updated = await ExtraHoursRequest.findOneAndUpdate(
                    { _id: request._id, requestStatus: "Approved", settlementStatus: request.settlementStatus },
                    { $set: { settlementStatus: "Awaiting Payment Choice" },
                        $push: { statusHistory: history("Awaiting Payment Choice", req.user, `Retrying gateway payment (attempt ${attempt})`) } },
                    { returnDocument: "after", runValidators: true, session });
                if (!updated) fail(409, "The request has already changed. Refresh and try again.");
            }
            return { record, request };
        });
        const term = await AcademicTerm.findById(request.term).select("season academicYear").lean();
        const base = publicBaseUrl(req);
        const returnUrl = `${base}/api/payments/gateway/return?record=${record._id}&token=${token}`;
        let checkout;
        try {
            checkout = await gateway.createCheckout({
                amount: record.amount,
                description: `GUC extra credit hours · ${request.requestedHours} h · ${term?.season || ""} ${term?.academicYear || ""}`.trim(),
                merchantReference: String(record._id),
                successUrl: `${returnUrl}&outcome=success`,
                cancelUrl: `${returnUrl}&outcome=cancel`,
                baseUrl: base
            });
        } catch (error) {
            await applyOutcome(record._id, { state: "failed", failureReason: "The payment page could not be opened" });
            throw error.status ? error : Object.assign(new Error("The payment gateway could not be reached. Please try again."), { status: 502 });
        }
        await FinancialRecord.updateOne({ _id: record._id, status: "Pending" },
            { $set: { gatewaySessionId: checkout.sessionId, gatewayCheckoutUrl: checkout.url } });
        return res.status(201).json({
            message: "Complete the payment on the gateway page. Your extra hours activate once the payment succeeds.",
            recordId: record._id, checkoutUrl: checkout.url, provider: gateway.name, attempt: record.attempt
        });
    } catch (error) { return handleError(res, error); }
}

// Requirement 91. POST /api/payments/extra-hours/:requestId/gateway
const startGatewayPayment = (req, res) => startGateway(req, res, { retry: false });
// Requirement 93. POST /api/payments/extra-hours/:requestId/gateway/retry
const retryGatewayPayment = (req, res) => startGateway(req, res, { retry: true });

// Requirement 92. POST /api/payments/extra-hours/:requestId/defer  { confirm: true }
async function confirmDeferral(req, res) {
    try {
        studentOnly(req.user);
        if (req.body?.confirm !== true) fail(400, "Confirm that the amount will be added to your next installment");
        await loadOwnedRequest(req.user, req.params.requestId);
        await syncRequestAttempts(req.params.requestId, { cancel: true });
        const record = await transaction(async session => {
            const request = await ExtraHoursRequest.findById(req.params.requestId).session(session);
            if (!request) fail(404, "Extra-hours request not found");
            const student = await lockStudent(request.student, session);
            assertOwner(req.user, student);
            const records = await FinancialRecord.find({ extraHoursRequest: request._id }).session(session).lean();
            policy.assertAction(policy.settlementActions(request, records), "canDefer", "Choose Next Installment before confirming");
            const term = await AcademicTerm.findById(request.term).select("season academicYear").session(session).lean();
            const now = new Date();
            const [record] = await FinancialRecord.create([{ student: student._id, extraHoursRequest: request._id,
                amount: policy.money(request.totalCost), settlementOption: "deferred", status: "Deferred",
                deferredChargeReference: policy.reference("DEF", now), installment: policy.nextInstallment(term), confirmedAt: now }], { session });
            const updated = await ExtraHoursRequest.findOneAndUpdate(
                { _id: request._id, requestStatus: "Approved", settlementStatus: request.settlementStatus },
                { $set: { settlementStatus: "Deferred to Next Installment", settlementOption: "Next Installment" },
                    $push: { statusHistory: history("Deferred to Next Installment", req.user,
                        `Added to ${record.installment} · ${record.deferredChargeReference}`) } },
                { returnDocument: "after", runValidators: true, session });
            if (!updated) fail(409, "The request has already changed. Refresh and try again.");
            return record;
        });
        await notifyStudents([record.student], {
            type: TYPES.DEFERRED_CHARGE_CREATED,
            title: "Charge added to your next installment",
            message: `${egp(record.amount)} will be added to your ${record.installment} (reference ${record.deferredChargeReference}). Your approved extra hours are now active.`,
            relatedEntityType: "FinancialRecord", relatedEntityId: record._id, dedupeKey: `deferred-charge:${record._id}`
        });
        return res.status(201).json({ message: "Deferral confirmed. The amount will be added to your next installment and your approved extra hours are now active.",
            record: policy.historyEntry(record, null) });
    } catch (error) { return handleError(res, error); }
}

// Requirement 97. GET /api/payments/extra-hours/history?status=&settlementOption=
async function listMyPayments(req, res) {
    try {
        studentOnly(req.user);
        const student = await ownStudent(req.user);
        const filter = { student: student._id };
        const { status, settlementOption } = req.query || {};
        if (status !== undefined) {
            if (!["Pending", "Paid", "Deferred", "Failed", "Cancelled", "Refunded"].includes(status)) fail(400, "Invalid status filter");
            filter.status = status;
        }
        if (settlementOption !== undefined) {
            if (!["wallet", "gateway", "deferred"].includes(settlementOption)) fail(400, "Invalid settlement option filter");
            filter.settlementOption = settlementOption;
        }
        const pending = await FinancialRecord.find({ student: student._id, settlementOption: "gateway", status: "Pending" });
        for (const record of pending) await syncAttempt(record);
        const records = await FinancialRecord.find(filter).sort({ createdAt: -1, _id: -1 }).limit(500)
            .populate({ path: "extraHoursRequest", select: "term courses requestedHours requestStatus settlementStatus",
                populate: [{ path: "term", select: "season academicYear" }, { path: "courses.course", select: "code name" }] })
            .lean();
        return res.json({ records: records.map(record => policy.historyEntry(record, record.extraHoursRequest)) });
    } catch (error) { return handleError(res, error); }
}

async function ownedRecord(user, recordId, select = "") {
    validId(recordId, "payment record");
    const record = await FinancialRecord.findById(recordId).select(select);
    if (!record) fail(404, "Payment record not found");
    assertOwner(user, await Student.findById(record.student));
    return record;
}

// POST /api/payments/records/:recordId/verify — check a gateway attempt with the gateway.
async function verifyRecord(req, res) {
    try {
        studentOnly(req.user);
        await syncAttempt(await ownedRecord(req.user, req.params.recordId));
        const record = await FinancialRecord.findById(req.params.recordId).lean();
        return res.json({ record: policy.historyEntry(record, null) });
    } catch (error) { return handleError(res, error); }
}

// POST /api/payments/records/:recordId/cancel — abandon an unfinished gateway attempt.
async function cancelRecord(req, res) {
    try {
        studentOnly(req.user);
        const record = await ownedRecord(req.user, req.params.recordId);
        if (record.settlementOption !== "gateway" || record.status !== "Pending") fail(409, "Only an unfinished gateway payment can be cancelled");
        await syncAttempt(record, { cancel: true });
        const latest = await FinancialRecord.findById(record._id).lean();
        return res.json({ message: latest.status === "Paid" ? "This payment had already been completed." : "Payment attempt cancelled. You can retry it at any time.",
            record: policy.historyEntry(latest, null) });
    } catch (error) { return handleError(res, error); }
}

// Requirement 94. GET /api/payments/records/:recordId/document[?format=pdf]
async function getRecordDocument(req, res) {
    try {
        studentOnly(req.user);
        await ownedRecord(req.user, req.params.recordId);
        const record = await FinancialRecord.findById(req.params.recordId).lean();
        const [request, student] = await Promise.all([
            populateRequest(ExtraHoursRequest.findById(record.extraHoursRequest)).lean(),
            Student.findById(record.student).populate("user", "fullName email").lean()
        ]);
        const document = policy.buildDocument(record, request, student);
        if (req.query?.format === "pdf") {
            const name = document.type === "receipt" ? "payment-receipt" : "deferred-payment-confirmation";
            res.setHeader("Content-Type", "application/pdf");
            res.setHeader("Content-Disposition", `attachment; filename="${name}-${record._id}.pdf"`);
            return writeSettlementPdf(document, res);
        }
        return res.json({ document });
    } catch (error) {
        if (res.headersSent) return res.end();
        return handleError(res, error);
    }
}

// ---------- Gateway return page (opened by the gateway in the payment window) ----------

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function resultPage(res, { title, message, status }) {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'");
    return res.send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;background:#f5f6f8;margin:0;display:grid;place-items:center;min-height:100vh}
main{background:#fff;border:1px solid #dde1e6;border-radius:12px;padding:32px;max-width:420px;text-align:center}h1{font-size:1.3rem;margin:0 0 12px}
p{color:#444;line-height:1.5}button{margin-top:16px;padding:10px 18px;border-radius:8px;border:1px solid #1f3a68;background:#1f3a68;color:#fff;font-weight:600;cursor:pointer}</style></head>
<body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><button type="button" onclick="window.close()">Close this window</button></main>
<script>try{window.opener&&window.opener.postMessage({type:"matrix-payment",status:${JSON.stringify(status)}},"*")}catch(e){}setTimeout(function(){window.close()},2500)</script></body></html>`);
}

// GET /api/payments/gateway/return?record=&token=&outcome=success|cancel
async function gatewayReturn(req, res) {
    try {
        const { record: recordId, token, outcome } = req.query || {};
        if (typeof recordId !== "string" || !mongoose.isValidObjectId(recordId) || typeof token !== "string" || !/^[a-f0-9]{48}$/.test(token)) {
            return resultPage(res.status(400), { title: "Invalid payment link", message: "Return to the portal to check your payment.", status: "unknown" });
        }
        const record = await FinancialRecord.findById(recordId).select("+gatewayReturnTokenHash");
        const expected = Buffer.from(record?.gatewayReturnTokenHash || "", "hex");
        const actual = Buffer.from(sha256(token), "hex");
        if (!record || expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
            return resultPage(res.status(404), { title: "Payment not found", message: "Return to the portal to check your payment.", status: "unknown" });
        }
        await syncAttempt(record, { cancel: outcome === "cancel" });
        const latest = await FinancialRecord.findById(recordId).lean();
        const pages = {
            Paid: { title: "Payment successful", message: `Your payment of ${egp(latest.amount)} was received (reference ${latest.transactionReference}). Your approved extra hours are now active.` },
            Failed: { title: "Payment failed", message: `${latest.failureReason || "The payment did not go through"}. No amount was charged. You can retry from the portal.` },
            Cancelled: { title: "Payment cancelled", message: "No amount was charged. You can retry or choose another option from the portal." },
            Pending: { title: "Payment being confirmed", message: "The gateway has not confirmed your payment yet. Return to the portal; the status updates automatically." }
        };
        return resultPage(res, { ...(pages[latest.status] || pages.Pending), status: latest.status });
    } catch (error) {
        console.error("Gateway return error:", error);
        return resultPage(res.status(error.status || 500), { title: "Payment status unavailable", message: "Return to the portal to check your payment status.", status: "unknown" });
    }
}

// ---------- Coordinator / Administrator Financial Management (Req 98-102, 127) ----------

function coordinatorOrAdminOnly(user) {
    if (!["coordinator", "administrator"].includes(user?.role)) {
        fail(403, "Only coordinators or administrators can access financial records");
    }
}

const financialDateFormat = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    timeZoneName: "longOffset"
});

function financialDateBoundary(value, end) {
    if (typeof value !== "string") fail(400, "Enter a valid date");
    const day = /^\d{4}-\d{2}-\d{2}$/.test(value);
    const date = new Date(day ? value + "T00:00:00.000Z" : value);
    if (Number.isNaN(date.getTime()) || (day && !date.toISOString().startsWith(value + "T"))) {
        fail(400, "Enter a valid date");
    }
    if (!day) return date;

    // Find the boundary in university time, including across daylight-saving changes.
    if (end) date.setUTCDate(date.getUTCDate() + 1);
    const localDay = date.toISOString().slice(0, 10);
    let boundary = date;
    for (let pass = 0; pass < 2; pass++) {
        const zone = financialDateFormat.formatToParts(boundary).find(part => part.type === "timeZoneName").value;
        boundary = new Date(localDay + "T00:00:00" + (zone.slice(3) || "Z"));
    }
    return new Date(boundary.getTime() - (end ? 1 : 0));
}

async function financialRecordsFilter({ search, status, settlementOption, startDate, endDate } = {}) {
    const filter = {};
    if (status) {
        if (!["Pending", "Paid", "Deferred", "Failed", "Cancelled", "Refunded"].includes(status)) fail(400, "Invalid status");
        filter.status = status;
    }
    if (settlementOption) {
        if (!["wallet", "gateway", "deferred"].includes(settlementOption)) fail(400, "Invalid settlement option");
        filter.settlementOption = settlementOption;
    }
    if (startDate || endDate) {
        filter.createdAt = {};
        if (startDate) filter.createdAt.$gte = financialDateBoundary(startDate, false);
        if (endDate) filter.createdAt.$lte = financialDateBoundary(endDate, true);
        if (filter.createdAt.$gte > filter.createdAt.$lte) fail(400, "The start date must be on or before the end date");
    }
    if (search != null && typeof search !== "string") fail(400, "Enter a valid search");
    const term = search?.trim();
    if (term) {
        if (term.length > 200) fail(400, "Search must be at most 200 characters");
        const regex = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
        const matchingStudents = await Student.find({ studentId: regex }).select("_id").lean();
        filter.$or = [
            { student: { $in: matchingStudents.map(student => student._id) } },
            { transactionReference: regex },
            { deferredChargeReference: regex }
        ];
        if (mongoose.isValidObjectId(term)) filter.$or.push({ extraHoursRequest: term });
    }
    return filter;
}

// Requirements 98–100: list, search and filter extra-hours financial records.
async function listFinancialRecords(req, res) {
    try {
        coordinatorOrAdminOnly(req.user);
        const page = Number(req.query?.page ?? 1);
        const limit = Number(req.query?.limit ?? 50);
        if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
            fail(400, "Invalid page or page size");
        }
        const filter = await financialRecordsFilter(req.query);
        const skip = (page - 1) * limit;
        const [records, total] = await Promise.all([
            FinancialRecord.find(filter)
                .sort({ createdAt: -1, _id: -1 })
                .skip(skip)
                .limit(limit)
                .populate({ path: "student", select: "studentId studentType user", populate: { path: "user", select: "fullName email" } })
                .populate({ path: "extraHoursRequest", select: "requestedHours totalCost requestStatus term", populate: { path: "term", select: "season academicYear" } })
                .lean(),
            FinancialRecord.countDocuments(filter)
        ]);

        return res.json({
            records: records.map(r => ({
                id: r._id,
                student: r.student,
                request: r.extraHoursRequest,
                amount: r.amount,
                settlementOption: r.settlementOption,
                status: r.status,
                transactionRef: r.transactionReference,
                deferredChargeRef: r.deferredChargeReference,
                date: r.createdAt
            })),
            total,
            page,
            pages: Math.ceil(total / limit)
        });
    } catch (error) { return handleError(res, error); }
}

function reversalReasonInput(body) {
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (!reason || reason.length > 5000) fail(400, "Enter a reason of up to 5000 characters");
    return reason;
}

const hasReversibleCharge = record => ["Paid", "Deferred"].includes(record.status);
const requestedCourseIds = request => new Set((request?.courses || []).map(item => idOf(item.course)));
const scheduleForRequest = (request, session) => Schedule.findOne({
    student: request.student, term: idOf(request.term), scheduleType: "advising"
}).session(session);
function hasAppliedCourses(schedule, request) {
    if (schedule?.status !== "Processed") return false;
    const requested = requestedCourseIds(request);
    return (schedule.courses || []).some(item => requested.has(idOf(item.course)));
}

function reversalAccess(record, request, schedule) {
    const unavailable = { canReverse: false, canCancelRequest: false };
    if (!hasReversibleCharge(record)) return unavailable;
    // A duplicate or late gateway charge may be reversed independently of the valid settlement.
    if (record.reversalRequired) return { ...unavailable, canReverse: true };
    if (!request || idOf(request.student) !== idOf(record.student)) return { ...unavailable, reversalBlockedReason: "The related request is unavailable." };
    if (hasAppliedCourses(schedule, request)) {
        return { ...unavailable, reversalBlockedReason: "The requested courses have been applied to a processed schedule." };
    }
    if (request.requestStatus === "Cancelled") return { ...unavailable, canReverse: true };
    if (request.requestStatus === "Approved") return { ...unavailable, canCancelRequest: true };
    return { ...unavailable, reversalBlockedReason: "The related request must be eligible for cancellation." };
}

async function revokeUnappliedAdditions(student, request, schedule, session) {
    if (!schedule || schedule.status === "Processed") return;
    const requested = requestedCourseIds(request);
    if (!schedule.courses.some(item => requested.has(idOf(item.course)))) return;

    const approvals = await ExtraHoursRequest.find({
        student: student._id, term: request.term, requestStatus: "Approved", _id: { $ne: request._id }
    }).session(session).lean();
    const budget = academicPolicy(student, [], [], approvals);
    const bachelorProject = Boolean(schedule.bachelorProject);
    const populated = await Schedule.findById(schedule._id).populate("courses.course", "creditHours").session(session).lean();
    const selected = populated.courses;
    const isCovered = item => (budget.extraByCourse.get(idOf(item.course)) || 0) >= (bachelorProject ? item.course?.creditHours : 1);
    const affected = item => requested.has(idOf(item.course)) && !item.mandatory && !isCovered(item);
    const projected = calculateCreditHours(selected, budget, { bachelorProject });
    const retained = selected.filter(item => !(affected(item) && (item.extraHours || bachelorProject || projected.uncoveredCreditHours > 0)));
    const totals = calculateCreditHours(retained, budget, { bachelorProject });
    const courses = retained.map(item => ({
        _id: item._id, course: item.course._id, offering: item.offering, selectedSlots: item.selectedSlots,
        mandatory: item.mandatory,
        extraHours: bachelorProject || (totals.extraCreditHours > 0 && budget.extraByCourse.has(idOf(item.course)))
    }));
    const changed = retained.length !== selected.length
        || schedule.allowedCreditHours !== totals.allowedCreditHours
        || schedule.selectedCreditHours !== totals.selectedCreditHours
        || schedule.extraCreditHours !== totals.extraCreditHours;
    if (!changed) return;
    const updated = await Schedule.updateOne({ _id: schedule._id, version: schedule.version, status: { $ne: "Processed" } }, {
        $set: {
            courses, status: "Draft", processedAt: null,
            selectedCreditHours: totals.selectedCreditHours, allowedCreditHours: totals.allowedCreditHours,
            extraCreditHours: totals.extraCreditHours
        },
        $inc: { version: 1 }
    }, { session, runValidators: true });
    if (!updated.matchedCount) fail(409, "The schedule changed. Reload and try again");
    if (retained.length !== selected.length) {
        const retainedIds = new Set(retained.map(item => idOf(item.course)));
        const removed = selected.filter(item => !retainedIds.has(idOf(item.course)));
        const pending = await SlotChangeRequest.find({
            schedule: schedule._id, status: "Pending", course: { $in: removed.map(item => item.course._id) }
        }).select("_id").session(session).lean();
        for (const item of pending) {
            await SlotChangeRequest.updateOne({ _id: item._id, status: "Pending" }, { $set: {
                status: "Withdrawn", withdrawnAt: new Date(), responseNote: "The associated extra-hours course was removed."
            } }, { session, runValidators: true });
        }
        await refreshDraftSeats(removed.map(item => item.offering), session);
    }
}

async function cancelFinancialRecordRequest(req, res) {
    try {
        coordinatorOrAdminOnly(req.user);
        validId(req.params.recordId, "financial record");
        const reason = reversalReasonInput(req.body);
        await transaction(async session => {
            const record = await FinancialRecord.findById(req.params.recordId).session(session);
            if (!record) fail(404, "Financial record not found");
            const student = await lockStudent(record.student, session);
            const request = await ExtraHoursRequest.findById(record.extraHoursRequest).session(session);
            const schedule = request ? await scheduleForRequest(request, session) : null;
            const access = reversalAccess(record, request, schedule);
            if (!access.canCancelRequest) fail(409, access.reversalBlockedReason || "This request cannot be cancelled");
            request.requestStatus = "Cancelled";
            (request.statusHistory ??= []).push(history("Cancelled", req.user, reason));
            // Keep the settlement outstanding until its separate reversal succeeds.
            await request.save({ session });
            await revokeUnappliedAdditions(student, request, schedule, session);
        });
        return res.json({ message: "Extra-hours request cancelled" });
    } catch (error) { return handleError(res, error); }
}

// Requirement 101: View selected extra-hours financial record details
async function getFinancialRecordDetails(req, res) {
    try {
        coordinatorOrAdminOnly(req.user);
        validId(req.params.recordId, "financial record");
        const record = await FinancialRecord.findById(req.params.recordId)
            .populate({ path: "student", select: "studentId studentType user", populate: { path: "user", select: "fullName email" } })
            .populate({ path: "extraHoursRequest", populate: [{ path: "term", select: "season academicYear" }, { path: "courses.course", select: "code name creditHours" }] })
            .populate("reversalHistory.performedBy", "fullName")
            .select("-gatewaySessionId -gatewayCheckoutUrl")
            .lean();
        if (!record) fail(404, "Financial record not found");
        const request = record.extraHoursRequest;
        const schedule = request && hasReversibleCharge(record) && !record.reversalRequired
            ? await scheduleForRequest(request, null).lean() : null;
        return res.json({ record: { ...record, ...reversalAccess(record, request, schedule) } });
    } catch (error) { return handleError(res, error); }
}

// Requirement 102: Refund paid charge or cancel unpaid deferred charge
async function refundOrCancelFinancialRecord(req, res) {
    try {
        coordinatorOrAdminOnly(req.user);
        validId(req.params.recordId, "financial record");
        const reason = reversalReasonInput(req.body);

        const result = await transaction(async session => {
            const record = await FinancialRecord.findById(req.params.recordId).session(session);
            if (!record) fail(404, "Financial record not found");
            if (["Refunded", "Cancelled"].includes(record.status)) {
                fail(400, "This financial record has already been refunded or cancelled");
            }

            if (!hasReversibleCharge(record)) fail(400, "Only Paid or Deferred records can be refunded or cancelled");
            const student = await lockStudent(record.student, session);
            const request = await ExtraHoursRequest.findById(record.extraHoursRequest).session(session);
            const schedule = request && !record.reversalRequired ? await scheduleForRequest(request, session) : null;
            const access = reversalAccess(record, request, schedule);
            if (!access.canReverse) fail(409, access.reversalBlockedReason || "Cancel the related request before reversing its charge");

            const now = new Date();
            let actionType = "";

            if (record.status === "Paid") {
                actionType = "refund";
                const balance = await currentWalletBalance(student, session);
                const balanceAfter = policy.money(balance + record.amount);

                await WalletTransaction.create([{
                    student: student._id,
                    type: "credit",
                    reason: "refund",
                    amount: record.amount,
                    relatedExtraHoursRequest: request?._id,
                    relatedFinancialRecord: record._id,
                    balanceAfter
                }], { session });

                await Student.updateOne({ _id: student._id }, { $set: { walletBalance: balanceAfter } }, { session });
                record.status = "Refunded";
                record.refundedAt = now;
            } else {
                actionType = "deferred_cancellation";
                record.status = "Cancelled";
                record.cancelledAt = now;
            }

            // Refunding a duplicate late gateway charge must not revoke a valid settlement.
            if (request && !record.reversalRequired) {
                request.settlementStatus = record.status === 'Refunded' ? 'Refunded' : 'Cancelled';
                request.statusHistory.push(history("Cancelled", req.user._id, `Record ${record.status.toLowerCase()}: ${reason}`));
                await request.save({ session });
                await revokeUnappliedAdditions(student, request, schedule, session);
            }

            (record.reversalHistory ??= []).push({
                type: actionType,
                amount: record.amount,
                performedBy: req.user._id,
                reference: record.transactionReference || record.deferredChargeReference,
                reason,
                createdAt: now
            });

            record.reversalRequired = false;

            await record.save({ session });
            return record;
        });

        const refunded = result.status === 'Refunded';
        await notifyStudents([result.student], {
            type: refunded ? TYPES.REFUND_ISSUED : TYPES.DEFERRED_CHARGE_CANCELLED,
            title: refunded ? 'Extra-hours refund issued' : 'Deferred extra-hours charge cancelled',
            message: refunded
                ? `Your extra-hours payment of ${egp(result.amount)} was refunded to your wallet. Reason: ${reason.trim()}`
                : `Your unpaid deferred extra-hours charge of ${egp(result.amount)} was cancelled. Reason: ${reason.trim()}`,
            relatedEntityType: 'FinancialRecord', relatedEntityId: result._id,
            dedupeKey: `financial-reversal-completed:${result._id}`
        });
        return res.json({ message: "Financial record successfully reversed.", record: result });
    } catch (error) { return handleError(res, error); }
}

// Requirement 127: Export filtered extra-hours financial records
async function exportFinancialRecords(req, res) {
    try {
        coordinatorOrAdminOnly(req.user);
        const filter = await financialRecordsFilter(req.query);

        const records = await FinancialRecord.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .populate({ path: "student", select: "studentId", populate: { path: "user", select: "fullName email" } })
            .lean();

        const csvCell = value => {
            const text = String(value ?? "");
            const safe = /^[=+\-@\t\r\n]/.test(text) ? "'" + text : text;
            return '"' + safe.replace(/"/g, '""') + '"';
        };
        const rows = records.map(r => [
            r._id, r.student?.studentId, r.student?.user?.fullName, r.extraHoursRequest, r.amount,
            r.settlementOption, r.status, r.transactionReference || r.deferredChargeReference, r.createdAt?.toISOString()
        ].map(csvCell).join(","));
        const csv = ["Record ID,Student ID,Student Name,Request ID,Amount,Settlement Option,Status,Reference,Date", ...rows].join("\r\n") + "\r\n";

        res.setHeader("Content-Type", "text/csv");
        res.setHeader("Content-Disposition", 'attachment; filename="financial-records-export.csv"');
        return res.send(csv);
    } catch (error) { return handleError(res, error); }
}

module.exports = {
    getSettlement,
    chooseExtraHoursSettlement,
    payWithWallet,
    startGatewayPayment,
    retryGatewayPayment,
    confirmDeferral,
    listMyPayments,
    verifyRecord,
    cancelRecord,
    getRecordDocument,
    gatewayReturn,
    applyOutcome,
    syncAttempt,
    resultPage,
    // Coordinator / Administrator Management
    listFinancialRecords,
    getFinancialRecordDetails,
    cancelFinancialRecordRequest,
    refundOrCancelFinancialRecord,
    exportFinancialRecords
};
