const mongoose = require("mongoose");

const calendarConnectionSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        provider: {
            type: String,
            enum: [
                "google",
                "microsoft"
            ],
            required: true
        },

        providerAccountId: {
            type: String,
            default: null
        },

        accessToken: {
            type: String,
            required: true
        },

        refreshToken: {
            type: String,
            default: null
        },

        tokenExpiresAt: {
            type: Date,
            default: null
        },

        connectedAt: {
            type: Date,
            default: Date.now
        },

        lastSyncedAt: {
            type: Date,
            default: null
        },

        isConnected: {
            type: Boolean,
            default: true
        }
    },
    {
        timestamps: true
    }
);

calendarConnectionSchema.index(
    { user: 1, provider: 1 },
    { unique: true }
);

module.exports = mongoose.model(
    "CalendarConnection",
    calendarConnectionSchema
);