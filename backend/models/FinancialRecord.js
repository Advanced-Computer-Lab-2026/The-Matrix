const mongoose = require("mongoose");

const reversalHistorySchema = new mongoose.Schema(
    {
        type: {
            type: String,
            enum: [
                "refund",
                "deferred_cancellation"
            ],
            required: true
        },

        amount: {
            type: Number,
            required: true,
            min: 0
        },

        performedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        reference: {
            type: String,
            default: null
        },

        reason: {
            type: String,
            default: ""
        },

        createdAt: {
            type: Date,
            default: Date.now
        }
    },
    {
        _id: true
    }
);

const financialRecordSchema = new mongoose.Schema(
    {
        student: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Student",
            required: true
        },

        extraHoursRequest: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "ExtraHoursRequest",
            required: true
        },

        amount: {
            type: Number,
            required: true,
            min: 0
        },

        settlementOption: {
            type: String,
            enum: [
                "wallet",
                "gateway",
                "deferred"
            ],
            required: true
        },

        status: {
            type: String,
            enum: [
                "Pending",
                "Paid",
                "Deferred",
                "Failed",
                "Cancelled",
                "Refunded"
            ],
            default: "Pending"
        },

        transactionReference: {
            type: String,
            default: null
        },

        deferredChargeReference: {
            type: String,
            default: null
        },

        installment: {
            type: String,
            default: null
        },

        paidAt: {
            type: Date,
            default: null
        },

        confirmedAt: {
            type: Date,
            default: null
        },

        refundedAt: {
            type: Date,
            default: null
        },

        reversalHistory: [reversalHistorySchema],

        // Requirements 91 and 93: third-party gateway attempt details.
        // Card numbers, CVVs and gateway passwords are never received or stored;
        // the student enters payment details on the gateway's own page.
        gatewayProvider: {
            type: String,
            enum: ["stripe", "sandbox"],
            default: null
        },

        gatewaySessionId: {
            type: String,
            default: null
        },

        // Hosted checkout page, so an interrupted attempt can be resumed.
        gatewayCheckoutUrl: {
            type: String,
            default: null
        },

        // SHA-256 hash of the one-time token in the gateway return URL.
        gatewayReturnTokenHash: {
            type: String,
            default: null,
            select: false
        },

        attempt: {
            type: Number,
            default: 1,
            min: 1
        },

        failureReason: {
            type: String,
            default: ""
        },

        reversalRequired: { type: Boolean, default: false },
        reversalReason: { type: String, default: '' },

        failedAt: {
            type: Date,
            default: null
        },

        cancelledAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

financialRecordSchema.index({ student: 1, createdAt: -1 });
financialRecordSchema.index({ extraHoursRequest: 1, createdAt: -1 });
financialRecordSchema.index(
    { gatewaySessionId: 1 },
    { unique: true, partialFilterExpression: { gatewaySessionId: { $type: "string" } } }
);

require('../services/coordinatorNotifications').attachFinancialReversalHooks(financialRecordSchema, 'record');

module.exports = mongoose.model(
    "FinancialRecord",
    financialRecordSchema
);