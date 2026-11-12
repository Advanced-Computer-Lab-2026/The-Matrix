// Third-party payment gateway adapters (Requirements 91 and 93).
//
// stripe  - Stripe Checkout in TEST mode. Used when STRIPE_SECRET_KEY is set to
//           an "sk_test_" key. Students type card details on Stripe's hosted
//           page, so this platform never receives card numbers or CVVs.
// sandbox - A built-in simulated gateway used when no Stripe test key is
//           configured, so the flow can always be demonstrated. Its checkout
//           page has no card fields at all; the student picks an outcome.
//
// Every adapter exposes the same three operations and the same states:
//   createCheckout(...)    -> { sessionId, url }
//   retrieveCheckout(id)   -> { state, paymentReference, failureReason }
//   expireCheckout(id)     -> same shape; a paid session stays "paid"
// where state is one of "open", "paid", "failed", "cancelled" or "expired".

const crypto = require("node:crypto");

function fail(status, message) { throw Object.assign(new Error(message), { status }); }

const CURRENCY = "egp";

function stripeKey() {
    const key = (process.env.STRIPE_SECRET_KEY || "").trim();
    if (!key) return "";
    // The requirement is a sandbox gateway: refuse live keys outright.
    if (!key.startsWith("sk_test_")) fail(500, "Only Stripe test-mode keys (sk_test_...) may be configured");
    return key;
}

function configuredProvider() {
    const forced = (process.env.PAYMENT_GATEWAY || "").trim().toLowerCase();
    if (forced === "sandbox") return "sandbox";
    if (forced === "stripe") {
        if (!stripeKey()) fail(500, "PAYMENT_GATEWAY=stripe requires STRIPE_SECRET_KEY (a test-mode key)");
        return "stripe";
    }
    return stripeKey() ? "stripe" : "sandbox";
}

// ---------- Stripe (test mode) ----------

function stripeBase() {
    return (process.env.STRIPE_API_BASE || "https://api.stripe.com").replace(/\/$/, "");
}

async function stripeRequest(method, path, form) {
    const key = stripeKey();
    if (!key) fail(503, "The Stripe sandbox is not configured");
    let response;
    try {
        response = await fetch(stripeBase() + path, {
            method,
            headers: {
                Authorization: `Bearer ${key}`,
                ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {})
            },
            body: form ? new URLSearchParams(form).toString() : undefined,
            signal: AbortSignal.timeout(15000)
        });
    } catch {
        fail(502, "The payment gateway could not be reached. Please try again.");
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = Object.assign(new Error(body?.error?.message || "The payment gateway rejected the request"),
            { status: 502, gatewayCode: body?.error?.code });
        throw error;
    }
    return body;
}

function stripeState(session) {
    if (session.status === "complete" && session.payment_status === "paid") {
        return { state: "paid", paymentReference: typeof session.payment_intent === "string"
            ? session.payment_intent : session.payment_intent?.id || session.id, failureReason: "" };
    }
    if (session.status === "expired") return { state: "expired", paymentReference: null, failureReason: "The payment session expired before payment was completed" };
    return { state: "open", paymentReference: null, failureReason: "" };
}

const stripe = {
    name: "stripe",
    async createCheckout({ amount, description, merchantReference, successUrl, cancelUrl }) {
        const minor = Math.round(Number(amount) * 100);
        if (!Number.isInteger(minor) || minor <= 0) fail(400, "The payment amount must be positive");
        const session = await stripeRequest("POST", "/v1/checkout/sessions", {
            mode: "payment",
            success_url: successUrl,
            cancel_url: cancelUrl,
            client_reference_id: merchantReference,
            "metadata[merchantReference]": merchantReference,
            "payment_method_types[0]": "card",
            "line_items[0][quantity]": "1",
            "line_items[0][price_data][currency]": CURRENCY,
            "line_items[0][price_data][unit_amount]": String(minor),
            "line_items[0][price_data][product_data][name]": description.slice(0, 250)
        });
        if (!session?.id || !session?.url) fail(502, "The payment gateway did not return a checkout page");
        return { sessionId: session.id, url: session.url };
    },
    async retrieveCheckout(sessionId) {
        return stripeState(await stripeRequest("GET", `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`));
    },
    async expireCheckout(sessionId) {
        const current = await this.retrieveCheckout(sessionId);
        if (current.state !== "open") return current;
        try {
            return stripeState(await stripeRequest("POST", `/v1/checkout/sessions/${encodeURIComponent(sessionId)}/expire`, {}));
        } catch (error) {
            // The session may have been completed in the meantime; trust its real state.
            const latest = await this.retrieveCheckout(sessionId);
            if (latest.state === "open") throw error;
            return latest;
        }
    }
};

// ---------- Built-in sandbox ----------

function sandboxModel() {
    return require("../models/SandboxCheckoutSession");
}

function sandboxState(session) {
    if (!session) return { state: "failed", paymentReference: null, failureReason: "The payment session was not found" };
    if (session.status === "open" && session.expiresAt <= new Date()) {
        return { state: "expired", paymentReference: null, failureReason: "The payment session expired before payment was completed" };
    }
    switch (session.status) {
        case "paid": return { state: "paid", paymentReference: session.paymentReference, failureReason: "" };
        case "declined": return { state: "failed", paymentReference: null, failureReason: "The sandbox card was declined" };
        case "cancelled": return { state: "cancelled", paymentReference: null, failureReason: "Payment was cancelled on the gateway page" };
        case "expired": return { state: "expired", paymentReference: null, failureReason: "The payment session expired before payment was completed" };
        default: return { state: "open", paymentReference: null, failureReason: "" };
    }
}

const sandbox = {
    name: "sandbox",
    async createCheckout({ amount, description, merchantReference, successUrl, cancelUrl, baseUrl }) {
        if (!(Number(amount) > 0)) fail(400, "The payment amount must be positive");
        const session = await sandboxModel().create({
            amount, currency: "EGP", description, merchantReference, successUrl, cancelUrl, status: "open",
            expiresAt: new Date(Date.now() + 30 * 60 * 1000)
        });
        return { sessionId: `sbx_${session._id}`, url: `${baseUrl}/api/sandbox-gateway/checkout/${session._id}` };
    },
    async retrieveCheckout(sessionId) {
        const id = String(sessionId || "").replace(/^sbx_/, "");
        if (!/^[a-f0-9]{24}$/.test(id)) return sandboxState(null);
        return sandboxState(await sandboxModel().findById(id).lean());
    },
    async expireCheckout(sessionId) {
        const id = String(sessionId || "").replace(/^sbx_/, "");
        if (!/^[a-f0-9]{24}$/.test(id)) return sandboxState(null);
        const session = await sandboxModel().findOneAndUpdate({ _id: id, status: "open" },
            { $set: { status: "expired", completedAt: new Date() } }, { returnDocument: "after" }).lean();
        return sandboxState(session || await sandboxModel().findById(id).lean());
    },
    // Used by the sandbox checkout page only.
    async complete(id, outcome) {
        if (!/^[a-f0-9]{24}$/.test(String(id))) fail(404, "Payment session not found");
        const status = { pay: "paid", decline: "declined", cancel: "cancelled" }[outcome];
        if (!status) fail(400, "Choose an outcome");
        const Model = sandboxModel();
        const session = await Model.findOneAndUpdate({ _id: id, status: "open", expiresAt: { $gt: new Date() } }, {
            $set: { status, completedAt: new Date(), paymentReference: status === "paid" ? `SBX-${crypto.randomBytes(6).toString("hex").toUpperCase()}` : null }
        }, { returnDocument: "after" }).lean();
        const current = session || await Model.findById(id).lean();
        if (!current) fail(404, "Payment session not found");
        return current;
    }
};

function gatewayFor(name) {
    if (name === "stripe") return stripe;
    if (name === "sandbox") return sandbox;
    fail(500, "Unknown payment gateway");
}

function currentGateway() {
    return gatewayFor(configuredProvider());
}

module.exports = { currentGateway, gatewayFor, configuredProvider, stripeState, sandboxState };
