const mongoose = require("mongoose");

const walletTransactionSchema = new mongoose.Schema(
    {
        student: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Student",
            required: true
        },

        type: {
            type: String,
            enum: [
                "credit",
                "debit"
            ],
            required: true
        },

        reason: {
            type: String,
            enum: [
                "payment",
                "refund"
            ],
            required: true
        },

        amount: {
            type: Number,
            required: true,
            min: 0
        },

        relatedExtraHoursRequest: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "ExtraHoursRequest",
            default: null
        },

        relatedFinancialRecord: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "FinancialRecord",
            default: null
        },

        balanceAfter: {
            type: Number,
            required: true,
            min: 0
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model(
    "WalletTransaction",
    walletTransactionSchema
);