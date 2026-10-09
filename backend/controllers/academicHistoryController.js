const AcademicRecord = require("../models/AcademicRecord");
const AcademicTerm = require("../models/AcademicTerm");
const Course = require("../models/Course");
const User = require("../models/User");
const { buildAcademicHistory } = require("../utils/academicHistory");

// @desc    View a student's academic history: completed courses with grades,
//          current courses and remaining courses (Req 54)
// @route   GET /api/students/:studentId/academic-history   (students use "me")
// @access  The advising student (own only), Advisor, Coordinator
const getAcademicHistory = async (req, res) => {
    try {
        const student = req.student;

        const [records, courses, terms, user, advisor] = await Promise.all([
            AcademicRecord.find({ student: student._id }).populate("course").populate("term").lean(),
            Course.find().lean(),
            AcademicTerm.find().lean(),
            User.findById(student.user).select("fullName email").lean(),
            student.assignedAdvisor ? User.findById(student.assignedAdvisor).select("fullName email").lean() : null
        ]);

        const history = buildAcademicHistory({
            student,
            // skip records whose course or term was deleted
            records: records.filter(r => r.course && r.term),
            courses,
            terms,
            extra: {
                fullName: user ? user.fullName : null,
                email: user ? user.email : null,
                advisor: advisor ? { fullName: advisor.fullName, email: advisor.email } : null
            }
        });

        res.status(200).json(history);
    } catch (error) {
        res.status(500).json({ message: "Server error", error: error.message });
    }
};

module.exports = { getAcademicHistory };
