const express = require("express");
const { protect, authorize } = require("../middleware/auth");
const {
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
    // Coordinator / Administrator Management
    listFinancialRecords,
    getFinancialRecordDetails,
    refundOrCancelFinancialRecord,
    cancelFinancialRecordRequest,
    exportFinancialRecords
} = require("../controllers/extraHoursPaymentController");

const { getPendingWorkDashboard } = require("../controllers/pendingWorkController");

const router = express.Router();

// The payment gateway redirects the payment window here; it carries a one-time
// token instead of a login session and always re-checks the status with the gateway.
router.get("/gateway/return", gatewayReturn);

const student = [protect, authorize("advising_student")];
const coordinatorOrAdmin = [protect, authorize("coordinator", "administrator")];

// Requirement 97: payment and deferred-charge history.
router.get("/extra-hours/history", ...student, listMyPayments);
// Settlement summary and available actions for one approved request.
router.get("/extra-hours/:requestId", ...student, getSettlement);
// Requirement 90: choose Pay Now or Next Installment.
router.patch("/extra-hours/:requestId/choice", ...student, chooseExtraHoursSettlement);
// Requirement 91: pay now from the wallet or through the gateway.
router.post("/extra-hours/:requestId/wallet", ...student, payWithWallet);
router.post("/extra-hours/:requestId/gateway", ...student, startGatewayPayment);
// Requirement 93: retry a failed or cancelled gateway payment.
router.post("/extra-hours/:requestId/gateway/retry", ...student, retryGatewayPayment);
// Requirement 92: confirm deferral to the next installment.
router.post("/extra-hours/:requestId/defer", ...student, confirmDeferral);
// Gateway attempt status checks.
router.post("/records/:recordId/verify", ...student, verifyRecord);
router.post("/records/:recordId/cancel", ...student, cancelRecord);
// Requirement 94: receipt or deferred-payment confirmation (JSON, or ?format=pdf).
router.get("/records/:recordId/document", ...student, getRecordDocument);

// ---------- Coordinator / Administrator Financial Management (Req 98-102, 127) ----------
// Requirements 98, 99, 100: View, search, and filter extra-hours financial records
router.get("/financial-records", ...coordinatorOrAdmin, listFinancialRecords);
// Requirement 127: Export filtered financial records
router.get("/financial-records/export", ...coordinatorOrAdmin, exportFinancialRecords);
// Requirement 101: View selected financial record details
router.get("/financial-records/:recordId", ...coordinatorOrAdmin, getFinancialRecordDetails);
// Requirement 102: Refund paid charge or cancel unpaid deferred charge
router.post("/financial-records/:recordId/cancel-request", ...coordinatorOrAdmin, cancelFinancialRecordRequest);
router.post("/financial-records/:recordId/reverse", ...coordinatorOrAdmin, refundOrCancelFinancialRecord);

// Requirement 122: Coordinator Pending-Work Dashboard
router.get("/pending-work-dashboard", protect, authorize("coordinator"), getPendingWorkDashboard);

module.exports = router;