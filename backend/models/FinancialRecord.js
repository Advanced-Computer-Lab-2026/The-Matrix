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

        reversalHistory: [reversalHistorySchema]
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model(
    "FinancialRecord",
    financialRecordSchema
);