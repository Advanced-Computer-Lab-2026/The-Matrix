// Pure settlement rules for approved extra-hours requests (Requirements 90-94, 97).
// No database access, so every rule can be unit tested directly.

const crypto = require("node:crypto");

const idOf = value => (value ? String(value._id || value) : "");

// A gateway attempt that did not succeed may be retried (Requirement 93).
const RETRYABLE_RECORD = new Set(["Failed", "Cancelled"]);
const SETTLED = new Set(["Paid", "Deferred to Next Installment", "Refunded"]);

/** Newest record first. */
function newest(records = []) {
    return [...records].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))[0] || null;
}

/**
 * What the student may do next with an approved request.
 * `records` are the request's FinancialRecords.
 */
function settlementActions(request, records = []) {
    const none = { canChoose: false, canPayNow: false, canDefer: false, canRetry: false, pendingAttempt: null, reason: "" };
    if (!request) return { ...none, reason: "Extra-hours request not found" };
    if (request.requestStatus !== "Approved") return { ...none, reason: "Only coordinator-approved requests can be settled" };
    const pendingAttempt = records.find(r => r.settlementOption === "gateway" && r.status === "Pending") || null;
    const committed = records.find(r => ["Paid", "Deferred", "Refunded"].includes(r.status));
    if (committed || SETTLED.has(request.settlementStatus)) {
        return { ...none, reason: request.settlementStatus === "Deferred to Next Installment"
            ? "This request was already added to your next installment"
            : "This request has already been settled" };
    }
    if (pendingAttempt) return { ...none, pendingAttempt, reason: "A gateway payment is already in progress" };
    const latest = newest(records);
    const awaiting = request.settlementStatus === "Awaiting Payment Choice";
    const retryable = ["Failed", "Cancelled"].includes(request.settlementStatus) &&
        latest?.settlementOption === "gateway" && RETRYABLE_RECORD.has(latest.status);
    if (!awaiting && !retryable) return { ...none, reason: "This request is not awaiting a settlement choice" };
    return {
        canChoose: true,
        canPayNow: request.settlementOption === "Pay Now",
        canDefer: request.settlementOption === "Next Installment",
        canRetry: retryable,
        pendingAttempt: null,
        reason: ""
    };
}

function assertAction(actions, key, fallback) {
    if (!actions[key]) throw Object.assign(new Error(actions.reason || fallback), { status: 409 });
}

/** Human-readable, unique reference such as WAL-20261111-1A2B3C4D. */
function reference(prefix, now = new Date()) {
    const day = now.toISOString().slice(0, 10).replaceAll("-", "");
    return `${prefix}-${day}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

/**
 * The next university installment after the request's term:
 * Winter -> Spring, Spring -> Summer (same academic year), Summer -> next Winter.
 */
function nextInstallment(term) {
    const override = (process.env.NEXT_INSTALLMENT_LABEL || "").trim();
    if (override) return override;
    const season = term?.season;
    const year = String(term?.academicYear || "");
    const match = /^(\d{4})\/(\d{4})$/.exec(year);
    if (season === "Winter") return `Spring ${year} tuition installment`;
    if (season === "Spring") return `Summer ${year} tuition installment`;
    if (season === "Summer" && match) return `Winter ${Number(match[1]) + 1}/${Number(match[2]) + 1} tuition installment`;
    return "Next tuition installment";
}

function walletBalance(student, latestTransaction) {
    // The newest wallet transaction holds the running balance (same rule as Requirement 89).
    const value = latestTransaction ? latestTransaction.balanceAfter : student?.walletBalance;
    return Number.isFinite(Number(value)) ? Number(value) : 0;
}

const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const METHOD_LABEL = { wallet: "Wallet", gateway: "Payment gateway", deferred: "Next university installment" };

function courseLines(request) {
    return (request?.courses || []).map(item => ({
        code: item.course?.code || "",
        name: item.course?.name || "",
        courseCategory: item.courseCategory,
        hours: item.hours,
        pricePerHour: item.pricePerHour,
        subtotal: item.subtotal
    }));
}

/** History row for Requirement 97. */
function historyEntry(record, request) {
    return {
        _id: record._id,
        request: request ? {
            _id: request._id,
            term: request.term ? { season: request.term.season, academicYear: request.term.academicYear } : null,
            requestedHours: request.requestedHours,
            courses: courseLines(request),
            requestStatus: request.requestStatus,
            settlementStatus: request.settlementStatus
        } : null,
        amount: record.amount,
        settlementOption: record.settlementOption,
        settlementOptionLabel: record.settlementOption === "deferred" ? "Next Installment" : "Pay Now",
        method: METHOD_LABEL[record.settlementOption] || record.settlementOption,
        gatewayProvider: record.gatewayProvider || null,
        status: record.status,
        transactionReference: record.transactionReference || null,
        deferredChargeReference: record.deferredChargeReference || null,
        installment: record.installment || null,
        attempt: record.attempt || 1,
        failureReason: record.failureReason || "",
        createdAt: record.createdAt,
        paidAt: record.paidAt || null,
        confirmedAt: record.confirmedAt || null,
        failedAt: record.failedAt || null,
        cancelledAt: record.cancelledAt || null,
        refundedAt: record.refundedAt || null,
        documentType: documentType(record)
    };
}

/** "receipt" for paid charges, "deferred-confirmation" for deferred ones, otherwise null. */
function documentType(record) {
    if (record?.settlementOption === "deferred") return ["Deferred", "Cancelled"].includes(record.status) && record.confirmedAt ? "deferred-confirmation" : null;
    if (["Paid", "Refunded"].includes(record?.status) && record.paidAt) return "receipt";
    return null;
}

/**
 * Requirement 94. A paid receipt carries the payment method and transaction
 * reference; a deferred-payment confirmation carries the installment, amount due
 * and confirmation date and is never labelled as a paid receipt.
 */
function buildDocument(record, request, student) {
    const type = documentType(record);
    if (!type) throw Object.assign(new Error(record?.settlementOption === "deferred"
        ? "No deferred-payment confirmation exists for this record"
        : "No receipt is available because this payment was not completed"), { status: 409 });
    const common = {
        type,
        recordId: String(record._id),
        student: {
            studentId: student?.studentId || "",
            fullName: student?.user?.fullName || "",
            email: student?.user?.email || ""
        },
        request: {
            id: idOf(request),
            term: request?.term ? `${request.term.season} ${request.term.academicYear}` : "",
            requestedHours: request?.requestedHours ?? null,
            courses: courseLines(request)
        },
        currency: "EGP",
        issuedAt: new Date().toISOString()
    };
    if (type === "receipt") {
        return {
            ...common,
            title: "Payment Receipt",
            label: "PAID",
            amountPaid: money(record.amount),
            paymentMethod: METHOD_LABEL[record.settlementOption],
            gatewayProvider: record.gatewayProvider === "stripe" ? "Stripe (test mode)" : record.gatewayProvider === "sandbox" ? "Sandbox gateway" : null,
            transactionReference: record.transactionReference,
            paidAt: record.paidAt,
            refundedAt: record.refundedAt || null,
            status: record.status
        };
    }
    return {
        ...common,
        title: "Deferred-Payment Confirmation",
        label: "NOT A PAYMENT RECEIPT",
        notice: record.status === "Cancelled"
            ? "This deferred charge was cancelled and removed from your next university installment."
            : "This confirms that the amount below will be added to your next university installment. No payment has been made.",
        installment: record.installment,
        amountDue: record.status === "Cancelled" ? 0 : money(record.amount),
        deferredChargeReference: record.deferredChargeReference,
        confirmedAt: record.confirmedAt,
        status: record.status
    };
}

module.exports = {
    settlementActions,
    assertAction,
    reference,
    nextInstallment,
    walletBalance,
    money,
    historyEntry,
    documentType,
    buildDocument,
    newest
};
