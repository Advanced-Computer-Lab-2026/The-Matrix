const mongoose = require("mongoose");

const passwordResetOtpSchema = new mongoose.Schema({
    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true
    },

    // bcrypt hash of the OTP, never the raw code
    otpHash: {
        type: String,
        required: true
    },

    attempts: {
        type: Number,
        default: 0
    },

    lastSentAt: {
        type: Date,
        default: Date.now
    },

    // MongoDB TTL index: the document is auto-deleted once expiresAt passes
    expiresAt: {
        type: Date,
        required: true,
        index: { expires: 0 }
    }
});

module.exports = mongoose.model("PasswordResetOtp", passwordResetOtpSchema);