const { verifyToken } = require("../utils/jwt");

const requireAuth = (req, res, next) => {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;

    if (!token) {
        return res.status(401).json({ message: "Not authenticated" });
    }

    try {
        const payload = verifyToken(token);
        req.user = { id: payload.id }; // adjust if your token uses another key, e.g. payload.userId
        next();
    } catch (err) {
        return res.status(401).json({ message: "Invalid or expired token" });
    }
};

module.exports = requireAuth;