const express = require("express");
const { showCheckout, completeCheckout } = require("../controllers/sandboxGatewayController");

// Built-in sandbox gateway pages (used when no Stripe test key is configured).
const router = express.Router();

router.get("/checkout/:sessionId", showCheckout);
router.post("/checkout/:sessionId", express.urlencoded({ extended: false, limit: "2kb" }), completeCheckout);

module.exports = router;
