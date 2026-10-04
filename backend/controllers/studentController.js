const Student = require("../models/Student");
const User = require("../models/User");

const getStudents = async (req, res) => {
    try {
        const {
            studentType,
            assignedAdvisor,
            major,
            currentSemester,
            academicStanding,
            workflowStatus,
            blockingStep,
            enrollmentStatus
        } = req.query;

        const filter = {};

        if (studentType) {
            filter.studentType = studentType;
        }

        if (assignedAdvisor) {
            filter.assignedAdvisor = assignedAdvisor;
        }

        if (major) {
            filter.major = major;
        }

        if (currentSemester) {
            const semester = Number(currentSemester);

            if (Number.isNaN(semester)) {
                return res.status(400).json({
                    message: "currentSemester must be a number"
                });
            }

            filter.currentSemester = semester;
        }

        if (academicStanding) {
            filter.academicStanding = academicStanding;
        }

        if (workflowStatus) {
            filter.workflowStatus = workflowStatus;
        }

        if (blockingStep) {
            filter.blockingStep = blockingStep;
        }

        // Account status is stored in User.js
        if (enrollmentStatus) {
            const users = await User.find({
                enrollmentStatus: enrollmentStatus
            }).select("_id");

            const userIds = users.map(user => user._id);

            filter.user = {
                $in: userIds
            };
        }

        const students = await Student.find(filter)
            .populate(
                "user",
                "fullName email role enrollmentStatus"
            )
            .populate(
                "assignedAdvisor",
                "fullName email"
            );

        res.status(200).json({
            count: students.length,
            students: students
        });

    } catch (error) {
        res.status(500).json({
            message: "Failed to retrieve students",
            error: error.message
        });
    }
};

module.exports = {
    getStudents
};