const User = require("../models/User");
const Student = require("../models/Student");
const {
    isStudentRole,
    buildBaseProfile,
    buildStudentProfile
} = require("../utils/profileFormatter");

// GET /api/profile/me
const getMyProfile = async (req, res) => {
    try {
        // Identity comes ONLY from the verified token, so a user can't request another profile
        const user = await User.findById(req.user.id).select(
            "fullName email role enrollmentStatus"
        );

        if (!user) {
            return res.status(401).json({ message: "User not found" });
        }

        const profile = buildBaseProfile(user);

        if (isStudentRole(user.role)) {
            const student = await Student.findOne({ user: user._id }).populate(
                "assignedAdvisor",
                "fullName email"
            );

            if (!student) {
                return res
                    .status(404)
                    .json({ message: "Student record not found" });
            }

            Object.assign(profile, buildStudentProfile(student));
        }

        return res.status(200).json(profile);
    } catch (err) {
        console.error("getMyProfile error:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

module.exports = { getMyProfile };