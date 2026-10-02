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
                "administrator"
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

        resetOTP: {
            type: String,
            default: null
        },

        resetOTPExpiresAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model("User", userSchema);