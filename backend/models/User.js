const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
    {
        fullName: {
            type: String,
            required: true,
            trim: true
        },

        email: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            lowercase: true
        },

        password: {
            type: String,
            required: true
        },

        role: {
            type: String,
            enum: [
                "normal_student",
                "advising_student",
                "advisor",
                "coordinator",
                "administrator",
                // Back on Track: student-success counselor
                "counselor"
            ],
            required: true
        },

        enrollmentStatus: {
            type: String,
            enum: ["active", "inactive"],
            default: "active"
        },

        isInAdvisingSystem: {
            type: Boolean,
            default: false
        },

        // Stores the bcrypt HASH of the OTP, never the raw code
        resetOTP: {
            type: String,
            default: null
        },

        resetOTPExpiresAt: {
            type: Date,
            default: null
        },

        // NEW: wrong-guess counter (max 5 per OTP)
        resetOTPAttempts: {
            type: Number,
            default: 0
        },

        // NEW: when the last OTP was sent (resend cooldown)
        resetOTPSentAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model("User", userSchema);