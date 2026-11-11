const mongoose = require("mongoose");

// Checkout sessions of the built-in sandbox payment gateway (Requirement 91).
// It only exists so the payment flow can be demonstrated without Stripe keys.
// It never asks for, receives or stores card details.
const sandboxCheckoutSessionSchema = new mongoose.Schema(
    {
        amount: {
            type: Number,
            required: true,
            min: 0
        },

        currency: {
            type: String,
            default: "EGP"
        },

        description: {
            type: String,
            default: ""
        },

        merchantReference: {
            type: String,
            required: true
        },

        successUrl: {
            type: String,
            required: true
        },

        cancelUrl: {
            type: String,
            required: true
        },

        status: {
            type: String,
            enum: ["open", "paid", "declined", "cancelled", "expired"],
            default: "open"
        },

        paymentReference: {
            type: String,
            default: null
        },

        completedAt: {
            type: Date,
            default: null
        },

        expiresAt: {
            type: Date,
            required: true
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model(
    "SandboxCheckoutSession",
    sandboxCheckoutSessionSchema
);
