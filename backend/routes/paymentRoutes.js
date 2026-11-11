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
    gatewayReturn
} = require("../controllers/extraHoursPaymentController");

const router = express.Router();

// The payment gateway redirects the payment window here; it carries a one-time
// token instead of a login session and always re-checks the status with the gateway.
router.get("/gateway/return", gatewayReturn);

const student = [protect, authorize("advising_student")];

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

module.exports = router;
