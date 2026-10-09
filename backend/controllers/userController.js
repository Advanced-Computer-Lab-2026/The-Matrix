const mongoose = require("mongoose");
const User = require("../models/User");

const setAccountStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const { enrollmentStatus } = req.body;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({ success: false, error: "Invalid user id" });
        }

        if (!["active", "inactive"].includes(enrollmentStatus)) {
            return res.status(400).json({
                success: false,
                error: 'enrollmentStatus must be "active" or "inactive"'
            });
        }

        // An admin must not lock themselves out
        if (
            String(req.user._id).toLowerCase() === String(id).toLowerCase() &&
            enrollmentStatus === "inactive"
        ) {
            return res.status(400).json({ success: false, error: "You cannot deactivate your own account" });
        }

        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({ success: false, error: "User not found" });
        }

        user.enrollmentStatus = enrollmentStatus;
        await user.save();

        return res.status(200).json({
            success: true,
            message: `Account ${enrollmentStatus === "active" ? "activated" : "deactivated"}`,
            data: {
                id: user._id,
                fullName: user.fullName,
                email: user.email,
                role: user.role,
                enrollmentStatus: user.enrollmentStatus
            }
        });
    } catch (error) {
        return res.status(500).json({ success: false, error: error.message });
    }
};

module.exports = { setAccountStatus };