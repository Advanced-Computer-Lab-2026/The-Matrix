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

        // OAuth tokens are stored encrypted (services/tokenCrypto.js) and never
        // returned by the API. Calendar passwords are never requested or stored.
        accessToken: {
            type: String,
            required: true,
            select: false
        },

        refreshToken: {
            type: String,
            default: null,
            select: false
        },

        scope: {
            type: String,
            default: null
        },

        // The dedicated "GUC schedule" calendar created in the student's account.
        personalCalendarId: String,
        calendarId: {
            type: String,
            default: null
        },

        // Event IDs created by the last synchronization, replaced on every re-sync.
        syncedEventIds: {
            type: [String],
            default: []
        },

        // Prevents two synchronizations from running at once.
        syncLockUntil: {
            type: Date,
            default: null
        },

        syncedTerm: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AcademicTerm",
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