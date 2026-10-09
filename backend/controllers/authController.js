const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const User = require("../models/User");
const RevokedToken = require("../models/RevokedToken");

const STAFF_DOMAIN = "@guc.edu.eg";
const STUDENT_DOMAIN = "@student.guc.edu.eg";

const login = async (req, res) => {
    try {
        const { email, password } = req.body ?? {};

        if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
            return res.status(400).json({ success: false, error: "Email and password are required" });
        }

        const cleanEmail = email.trim().toLowerCase();

        // Only GUC emails are accepted
        if (!cleanEmail.endsWith(STAFF_DOMAIN) && !cleanEmail.endsWith(STUDENT_DOMAIN)) {
            return res.status(400).json({ success: false, error: "Please use your GUC email" });
        }

        const user = await User.findOne({ email: cleanEmail });

        // Same message for "no such user" and "wrong password" so emails can't be probed
        const passwordOk = user && await bcrypt.compare(password, user.password);
        if (!passwordOk) {
            return res.status(401).json({ success: false, error: "Invalid email or password" });
        }

        // Email domain must match the role (students vs staff)
        const isStudentRole = user.role.endsWith("_student");
        const domainOk = isStudentRole
            ? cleanEmail.endsWith(STUDENT_DOMAIN)
            : (cleanEmail.endsWith(STAFF_DOMAIN) && !cleanEmail.endsWith(STUDENT_DOMAIN));
        if (!domainOk) {
            return res.status(401).json({ success: false, error: "Invalid email or password" });
        }

        // Only active accounts may log in
        if (user.enrollmentStatus !== "active") {
            return res.status(403).json({ success: false, error: "This account is deactivated" });
        }

        const token = jwt.sign(
            { id: user._id, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRES_IN || "8h", jwtid: crypto.randomUUID() }
        );

        return res.status(200).json({
            success: true,
            token,
            user: {
                id: user._id,
                fullName: user.fullName,
                email: user.email,
                role: user.role
            }
        });
    } catch (error) {
        return res.status(500).json({ success: false, error: error.message });
    }
};

const logout = async (req, res) => {
    try {
        // req.token comes from the protect middleware (Step 1.3)
        await RevokedToken.updateOne(
            { jti: req.token.jti },
            { $setOnInsert: { jti: req.token.jti, expiresAt: new Date(req.token.exp * 1000) } },
            { upsert: true }
        );
        return res.status(200).json({ success: true, message: "Logged out successfully" });
    } catch (error) {
        return res.status(500).json({ success: false, error: error.message });
    }
};

module.exports = { login, logout };