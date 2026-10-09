const bcrypt = require("bcryptjs"); // if your project uses "bcrypt", change this line
const crypto = require("crypto");
const User = require("../models/User");
const sendEmail = require("../utils/sendEmail");

const OTP_EXPIRY_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_SECONDS = 60;
const GUC_EMAIL_REGEX = /^[^\s@]+@(student\.)?guc\.edu\.eg$/i;
const GENERIC_MESSAGE =
    "If an account exists for this email, a one-time password has been sent.";

const clearOtp = (user) => {
    user.resetOTP = null;
    user.resetOTPExpiresAt = null;
    user.resetOTPAttempts = 0;
};

// POST /api/auth/forgot-password
// body: { email }
exports.forgotPassword = async (req, res) => {
    try {
        const email = String(req.body?.email || "")
            .trim()
            .toLowerCase();

        if (!GUC_EMAIL_REGEX.test(email)) {
            return res.status(400).json({
                message: "Please enter a valid GUC email address."
            });
        }

        // Check deployment configuration before any account lookup or OTP write.
        // This failure is identical for all accounts and reveals no membership.
        if (typeof sendEmail.validateConfiguration === "function") {
            sendEmail.validateConfiguration();
        }

        // Same response whether or not the account exists.
        const user = await User.findOne({ email });

        if (!user) {
            return res.status(200).json({
                message: GENERIC_MESSAGE
            });
        }

        // Generate a cryptographically secure 6-digit OTP.
        const otp = String(
            crypto.randomInt(0, 1000000)
        ).padStart(6, "0");

        const otpHash = await bcrypt.hash(otp, 10);

        const now = new Date();

        const expiresAt = new Date(
            now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000
        );

        const cooldownCutoff = new Date(
            now.getTime() - RESEND_COOLDOWN_SECONDS * 1000
        );

        // Atomically enforce the resend cooldown.
        // Only one concurrent request can update the OTP.
        const updatedUser = await User.findOneAndUpdate(
            {
                _id: user._id,
                $or: [
                    { resetOTPSentAt: null },
                    {
                        resetOTPSentAt: {
                            $lte: cooldownCutoff
                        }
                    }
                ]
            },
            {
                $set: {
                    resetOTP: otpHash,
                    resetOTPExpiresAt: expiresAt,
                    resetOTPAttempts: 0,
                    resetOTPSentAt: now
                }
            },
            {
                new: true
            }
        );

        // Cooldown is active.
        if (!updatedUser) {
            return res.status(200).json({
                message: GENERIC_MESSAGE
            });
        }

        try {
            await sendEmail({
                to: email,
                subject: "Your password reset code",

                text: `Hi ${user.fullName}, your one-time password is ${otp}. It expires in ${OTP_EXPIRY_MINUTES} minutes. If you did not request this, ignore this email.`,

                html: `
                    <p>Hi ${user.fullName},</p>
                    <p>Your one-time password is:</p>
                    <h2 style="letter-spacing:4px">${otp}</h2>
                    <p>
                        It expires in ${OTP_EXPIRY_MINUTES} minutes.
                        If you did not request this, ignore this email.
                    </p>
                `
            });

        } catch (mailErr) {

            const safeCodes = ["EAUTH", "ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ETLS", "EOAUTH2"];
            console.error("Password reset email delivery failed" +
                (safeCodes.includes(mailErr.code) ? ` (${mailErr.code})` : ""));

            // Clear only the OTP created by this request.
            // A newer OTP must not be deleted.
            await User.updateOne(
                {
                    _id: user._id,
                    resetOTP: otpHash
                },
                {
                    $set: {
                        resetOTP: null,
                        resetOTPExpiresAt: null,
                        resetOTPAttempts: 0,
                        resetOTPSentAt: null
                    }
                }
            );

            // Keep the public response generic to avoid
            // revealing whether an account exists.
            return res.status(200).json({
                message: GENERIC_MESSAGE
            });
        }

        return res.status(200).json({
            message: GENERIC_MESSAGE
        });

    } catch (err) {
        if (err.code === "EMAIL_NOT_CONFIGURED") {
            console.error("Password reset email is not configured");
            return res.status(503).json({
                message: "Password reset email is temporarily unavailable. Contact the system administrator."
            });
        }
        console.error("Password reset request failed");

        return res.status(500).json({
            message: "Something went wrong."
        });
    }
};

// POST /api/auth/reset-password
// body: { email, otp, newPassword }
exports.resetPassword = async (req, res) => {
    try {
        const body = req.body ?? {};
        const email = String(body.email || "").trim().toLowerCase();
        const otp = String(body.otp || "").trim();
        const { newPassword } = body;

        // Validate input
        if (!GUC_EMAIL_REGEX.test(email) || !/^\d{6}$/.test(otp)) {
            return res.status(400).json({
                message: "Invalid email or OTP."
            });
        }

        if (typeof newPassword !== "string" || newPassword.length < 8) {
            return res.status(400).json({
                message: "Password must be at least 8 characters."
            });
        }

        // Atomically reserve one verification attempt.
        // Only an existing, unexpired OTP with fewer than
        // five attempts can be checked.
        const user = await User.findOneAndUpdate(
            {
                email,
                resetOTP: { $nin: [null, ""] },
                resetOTPExpiresAt: { $gt: new Date() },
                resetOTPAttempts: { $lt: MAX_ATTEMPTS }
            },
            {
                $inc: { resetOTPAttempts: 1 }
            },
            {
                new: true
            }
        );

        if (!user) {
            return res.status(400).json({
                message: "OTP is invalid, expired, or maximum attempts reached."
            });
        }

        // Compare the submitted OTP with the stored hash
        const isMatch = await bcrypt.compare(otp, user.resetOTP);

        if (!isMatch) {
            return res.status(400).json({
                message: "OTP is invalid or has expired."
            });
        }

        // Hash the new password
        const hashedPassword = await bcrypt.hash(newPassword, 12);

        // Atomically update the password and consume the OTP.
        // Matching the OTP hash prevents an older request from
        // consuming a newly generated OTP.
        const result = await User.updateOne(
            {
                _id: user._id,
                resetOTP: user.resetOTP,
                resetOTPExpiresAt: { $gt: new Date() },
                resetOTPAttempts: { $lte: MAX_ATTEMPTS }
            },
            {
                $set: {
                    password: hashedPassword,
                    resetOTP: null,
                    resetOTPExpiresAt: null,
                    resetOTPAttempts: 0,
                    resetOTPSentAt: null
                }
            }
        );

        // Another request may have already consumed this OTP
        if (result.modifiedCount !== 1) {
            return res.status(400).json({
                message: "OTP is invalid or has already been used."
            });
        }

        return res.status(200).json({
            message: "Password reset successfully. You can now log in."
        });

    } catch (err) {
        console.error("Password reset verification failed");

        return res.status(500).json({
            message: "Something went wrong."
        });
    }
};
