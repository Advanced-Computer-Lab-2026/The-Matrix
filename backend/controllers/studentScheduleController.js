const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const AcademicTerm = require("../models/AcademicTerm");
const {
    formatScheduleCourses,
    buildWeeklyTimetable
} = require("../utils/scheduleFormatter");
const getStudentSchedule = async (req, res) => {
    try {
        const { studentId } = req.params;

        // Find student using university student ID
        const student = await Student.findOne({ studentId });

        if (!student) {
            return res.status(404).json({
                message: "Student not found"
            });
        }

        // Find current academic term
        const activeTerm = await AcademicTerm.findOne({
            isActive: true
        });

        if (!activeTerm) {
            return res.status(404).json({
                message: "No active academic term found"
            });
        }

        // Find student's schedule for current term
        const schedule = await Schedule.findOne({
            student: student._id,
            term: activeTerm._id
        })
            .populate("courses.course", "code name creditHours")
            .populate("courses.offering");

        if (!schedule) {
            return res.status(404).json({
                message: "Schedule not found"
            });
        }
        if (student.studentType === "normal" &&
            schedule.status !== "Processed") {

            return res.status(403).json({
                message: "Schedule is not processed yet"
            });
        }

        if (student.studentType === "advising" &&
            !["Ready for Student Review", "Processed"].includes(schedule.status)) {

            return res.status(403).json({
                message: "Schedule is not ready for student review"
            });
        }
        const formattedCourses = formatScheduleCourses(schedule);
        const weeklyTimetable = buildWeeklyTimetable(formattedCourses);

        return res.status(200).json({
            message: "Schedule found",
            studentId: student.studentId,
            term: activeTerm,
            status: schedule.status,
            courses: formattedCourses,
            weeklyTimetable: weeklyTimetable
        });

    } catch (error) {
        return res.status(500).json({
            message: "Failed to retrieve schedule",
            error: error.message
        });
    }
};

module.exports = {
    getStudentSchedule
};