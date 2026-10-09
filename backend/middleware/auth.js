const jwt = require("jsonwebtoken");
const User = require("../models/User");
const RevokedToken = require("../models/RevokedToken");

const protect = async (req, res, next) => {
    try {
        const header = req.headers.authorization || "";
        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({ success: false, error: "Not authenticated" });
        }

        const token = header.split(" ")[1];

        let decoded;
        try {
            decoded = jwt.verify(token, process.env.JWT_SECRET);
        } catch {
            return res.status(401).json({ success: false, error: "Invalid or expired token" });
        }

        // Token was invalidated by logout
        if (await RevokedToken.exists({ jti: decoded.jti })) {
            return res.status(401).json({ success: false, error: "Session has ended, please log in again" });
        }

        const user = await User.findById(decoded.id);
        if (!user) {
            return res.status(401).json({ success: false, error: "User no longer exists" });
        }

        // Deactivated users are blocked immediately, even with a still-valid token
        if (user.enrollmentStatus !== "active") {
            return res.status(403).json({ success: false, error: "This account is deactivated" });
        }

        req.user = user;
        req.token = decoded;
        next();
    } catch (error) {
        return res.status(500).json({ success: false, error: error.message });
    }
};

const authorize = (...roles) => (req, res, next) => {
    if (!roles.includes(req.user.role)) {
        return res.status(403).json({ success: false, error: "You are not allowed to do this" });
    }
    next();
};

module.exports = { protect, authorize };