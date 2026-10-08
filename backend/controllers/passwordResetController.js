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

// POST /api/auth/forgot-password   body: { email }
exports.forgotPassword = async (req, res) => {
    try {
        const email = String(req.body.email || "").trim().toLowerCase();

        if (!GUC_EMAIL_REGEX.test(email)) {
            return res.status(400).json({ message: "Please enter a valid GUC email address." });
        }

        // Same response whether or not the user exists (prevents email enumeration)
        const user = await User.findOne({ email });
        console.log("[forgot-password] email:", email, "| userFound:", !!user);
        if (!user) return res.status(200).json({ message: GENERIC_MESSAGE });

        // Resend cooldown
        if (
            user.resetOTPSentAt &&
            Date.now() - user.resetOTPSentAt.getTime() < RESEND_COOLDOWN_SECONDS * 1000
        ) {
            console.log("[forgot-password] skipped: resend cooldown active");
            return res.status(200).json({ message: GENERIC_MESSAGE });
        }

        // Cryptographically secure 6-digit OTP
        const otp = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
        console.log("[forgot-password] DEV OTP:", otp);
        user.resetOTP = await bcrypt.hash(otp, 10);
        user.resetOTPExpiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);
        user.resetOTPAttempts = 0;
        user.resetOTPSentAt = new Date();
        await user.save();

        try {
            await sendEmail({
                to: email,
                subject: "Your password reset code",
                text: `Hi ${user.fullName}, your one-time password is ${otp}. It expires in ${OTP_EXPIRY_MINUTES} minutes. If you did not request this, ignore this email.`,
                html: `<p>Hi ${user.fullName},</p>
                       <p>Your one-time password is:</p>
                       <h2 style="letter-spacing:4px">${otp}</h2>
                       <p>It expires in ${OTP_EXPIRY_MINUTES} minutes. If you did not request this, you can ignore this email.</p>`,
            });
        } catch (mailErr) {
            // Local/dev: keep the OTP so you can test reset with the console code
            if (process.env.NODE_ENV === "production") {
                clearOtp(user);
                user.resetOTPSentAt = null;
                await user.save();
                console.error("Email send failed:", mailErr);
                return res.status(500).json({ message: "Could not send email. Try again later." });
            }
            console.error("Email send failed (dev — OTP kept):", mailErr.message);
        }

        return res.status(200).json({ message: GENERIC_MESSAGE });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: "Something went wrong." });
    }
};

// POST /api/auth/reset-password   body: { email, otp, newPassword }
exports.resetPassword = async (req, res) => {
    try {
        const email = String(req.body.email || "").trim().toLowerCase();
        const otp = String(req.body.otp || "").trim();
        const { newPassword } = req.body;

        if (!GUC_EMAIL_REGEX.test(email) || !/^\d{6}$/.test(otp)) {
            return res.status(400).json({ message: "Invalid email or OTP." });
        }
        if (typeof newPassword !== "string" || newPassword.length < 8) {
            return res.status(400).json({ message: "Password must be at least 8 characters." });
        }

        const user = await User.findOne({ email });
        console.log("EMAIL:", email, "| USER FOUND:", !!user);   // add this

        if (!user || !user.resetOTP || !user.resetOTPExpiresAt || user.resetOTPExpiresAt < new Date()) {
            return res.status(400).json({ message: "OTP is invalid or has expired." });
        }

        if (user.resetOTPAttempts >= MAX_ATTEMPTS) {
            clearOtp(user);
            await user.save();
            return res.status(429).json({ message: "Too many attempts. Please request a new OTP." });
        }

        const isMatch = await bcrypt.compare(otp, user.resetOTP);
        if (!isMatch) {
            user.resetOTPAttempts += 1;
            await user.save();
            return res.status(400).json({ message: "OTP is invalid or has expired." });
        }

        user.password = await bcrypt.hash(newPassword, 12);
        clearOtp(user); // single use
        user.resetOTPSentAt = null;
        await user.save();

        return res.status(200).json({ message: "Password reset successfully. You can now log in." });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: "Something went wrong." });
    }
};