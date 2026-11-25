// Hosted checkout page of the built-in sandbox payment gateway (Requirement 91).
// Used only when no Stripe test key is configured. It has no card fields: the
// platform never asks for, receives or stores card numbers, CVVs or passwords.
const mongoose = require("mongoose");
const SandboxCheckoutSession = require("../models/SandboxCheckoutSession");
const { gatewayFor } = require("../services/paymentGateway");

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const egp = value => `EGP ${Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function page(res, status, body) {
    res.status(status);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'");
    return res.send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sandbox payment gateway</title><style>
body{font-family:system-ui,sans-serif;background:#eef1f5;margin:0;display:grid;place-items:center;min-height:100vh;color:#1d2433}
main{background:#fff;border:1px solid #d7dce3;border-radius:12px;padding:28px;max-width:440px;width:calc(100% - 32px);box-shadow:0 8px 30px rgba(20,30,60,.08)}
.badge{display:inline-block;background:#fff4d6;color:#7a5200;border-radius:999px;padding:4px 10px;font-size:.75rem;font-weight:700;letter-spacing:.04em}
h1{font-size:1.25rem;margin:14px 0 4px}.amount{font-size:2rem;font-weight:800;margin:12px 0}.muted{color:#5b6577;font-size:.9rem;line-height:1.5}
form{display:grid;gap:10px;margin-top:20px}button{padding:12px;border-radius:9px;font-weight:700;font-size:.95rem;cursor:pointer;border:1px solid #c5ccd6;background:#fff}
button.pay{background:#16794c;border-color:#16794c;color:#fff}button.decline{color:#a12a2a;border-color:#e3b3b3}</style></head><body><main>${body}</main></body></html>`);
}

// GET /api/sandbox-gateway/checkout/:sessionId
async function showCheckout(req, res) {
    try {
        const id = req.params.sessionId;
        const session = mongoose.isValidObjectId(id) ? await SandboxCheckoutSession.findById(id).lean() : null;
        if (!session) return page(res, 404, `<span class="badge">SANDBOX</span><h1>Payment session not found</h1><p class="muted">Close this window and start the payment again from the portal.</p>`);
        const state = (await gatewayFor("sandbox").retrieveCheckout(`sbx_${session._id}`)).state;
        if (state !== "open") {
            return page(res, 410, `<span class="badge">SANDBOX</span><h1>This payment session is closed</h1><p class="muted">Status: ${escapeHtml(state)}. Close this window and check the portal.</p>`);
        }
        return page(res, 200, `<span class="badge">SANDBOX · TEST MODE · NO REAL MONEY</span>
<h1>Matrix Sandbox Pay</h1><p class="muted">${escapeHtml(session.description)}</p>
<div class="amount">${escapeHtml(egp(session.amount))}</div>
<p class="muted">This simulated third-party gateway never collects card details. Choose the outcome to simulate.</p>
<form method="post" action="/api/sandbox-gateway/checkout/${escapeHtml(session._id)}">
<button class="pay" name="outcome" value="pay">Pay ${escapeHtml(egp(session.amount))} (simulate success)</button>
<button class="decline" name="outcome" value="decline">Simulate a declined card</button>
<button name="outcome" value="cancel">Cancel and return</button>
</form>`);
    } catch (error) {
        console.error("Sandbox checkout error:", error);
        return page(res, 500, `<span class="badge">SANDBOX</span><h1>Gateway error</h1><p class="muted">Close this window and try again.</p>`);
    }
}

// POST /api/sandbox-gateway/checkout/:sessionId  (outcome=pay|decline|cancel)
async function completeCheckout(req, res) {
    try {
        const session = await gatewayFor("sandbox").complete(req.params.sessionId, req.body?.outcome);
        return res.redirect(303, session.status === "cancelled" ? session.cancelUrl : session.successUrl);
    } catch (error) {
        return page(res, error.status || 500, `<span class="badge">SANDBOX</span><h1>${escapeHtml(error.status ? error.message : "Gateway error")}</h1><p class="muted">Close this window and check the portal.</p>`);
    }
}

module.exports = { showCheckout, completeCheckout };
