const Student = require("../models/Student");

// Roles allowed to view any advising student's academic information (Req 54, 55, 56).
const STAFF_ROLES = ["advisor", "coordinator"];

// Use after protect. Finds the student named in the URL and checks that the
// logged-in user may view them. On success the student is available as req.student.
//
// :studentId can be:
//   "me"        -> the logged-in advising student's own record
//   "64-10001"  -> a GUC student ID
//   a 24-character database _id
const loadAccessibleStudent = async (req, res, next) => {
    try {
        // protect sets req.user to null if the token's user no longer exists
        if (!req.user) {
            return res.status(401).json({ message: "Not authorized, user not found" });
        }

        if (req.user.enrollmentStatus === "inactive") {
            return res.status(403).json({ message: "Your account is inactive" });
        }

        const role = req.user.role;
        const isAdvisingStudent = role === "advising_student";

        if (!isAdvisingStudent && !STAFF_ROLES.includes(role)) {
            return res.status(403).json({ message: "Not authorized to view academic records" });
        }

        const { studentId } = req.params;
        let student;

        if (studentId === "me") {
            if (!isAdvisingStudent) {
                return res.status(400).json({ message: "Only students can use 'me'. Use a student ID instead" });
            }
            student = await Student.findOne({ user: req.user._id });
        } else if (/^\d{2}-\d{5}$/.test(studentId)) {
            student = await Student.findOne({ studentId });
        } else if (/^[0-9a-fA-F]{24}$/.test(studentId)) {
            student = await Student.findById(studentId);
        } else {
            return res.status(400).json({ message: "Invalid student ID. Use the format XX-XXXXX, for example 64-10001" });
        }

        if (!student) {
            return res.status(404).json({ message: "Student not found" });
        }

        if (student.studentType !== "advising") {
            return res.status(403).json({ message: "Academic records are only available for advising students" });
        }

        // An advising student may only view their own records
        if (isAdvisingStudent && !student.user.equals(req.user._id)) {
            return res.status(403).json({ message: "You can only view your own academic records" });
        }

        req.student = student;
        next();
    } catch (error) {
        res.status(500).json({ message: "Server error", error: error.message });
    }
};

module.exports = { loadAccessibleStudent, STAFF_ROLES };
