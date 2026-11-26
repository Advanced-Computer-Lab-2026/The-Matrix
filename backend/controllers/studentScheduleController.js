const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const AcademicTerm = require("../models/AcademicTerm");
const ScheduleTemplate = require("../models/ScheduleTemplate");
const PDFDocument = require("pdfkit");
const {
    formatScheduleCourses,
    buildWeeklyTimetable
} = require("../utils/scheduleFormatter");
const { drawWeeklyTimetable } = require("../utils/schedulePdf");
const { validateScheduleItems } = require("../services/scheduleValidation");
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
            .populate("courses.course", "code name creditHours recommendedSemester recommendedSemestersByMajor")
            .populate("courses.offering");

        if (!schedule) {
            return res.status(404).json({
                message: "Schedule not found"
            });
        }
        const isStaff = ["advisor", "coordinator", "administrator"]
            .includes(req.user?.role);
        const canInspectDraft = student.studentType === "advising" &&
            schedule.status === "Draft" &&
            ["advisor", "coordinator"].includes(req.user?.role);

        if (!isStaff && student.studentType === "normal" &&
            schedule.status !== "Processed") {

            return res.status(403).json({
                message: "Schedule is not processed yet"
            });
        }

        if (student.studentType === "advising") {
            const studentMayView = [
                "Ready for Student Review",
                "Ready to Process",
                "Processed"
            ]
                .includes(schedule.status);
            if (!isStaff && !studentMayView) {
                return res.status(403).json({
                    message: "Schedule is not ready for student review"
                });
            }
        }

        try {
            const validation = validateScheduleItems(schedule.courses.map(item => ({
                course: item.course,
                offering: item.offering,
                selectedSlots: item.selectedSlots
            })), {
                term: activeTerm._id,
                major: student.major,
                semester: student.currentSemester,
                requireComplete: schedule.status !== "Draft" && !(schedule.bachelorProject && schedule.courses.length === 0),
                requirePublished: true,
                errorStatus: 409
            });
            if (schedule.status !== "Draft" && validation.selectedCreditHours < 0) {
                throw new Error("Invalid schedule credit hours");
            }
        } catch (error) {
            // Invalid drafts must remain inspectable so staff can open the full
            // validation report. Review, processing and student reads stay strict.
            if (!canInspectDraft || error.status !== 409) {
                return res.status(isStaff ? (error.status || 409) : 403).json({
                    message: isStaff
                        ? error.message
                        : "Schedule is not ready for student review"
                });
            }
        }
        const formattedCourses = formatScheduleCourses(schedule, { allowMissingReferences: canInspectDraft });

        const selectedCourseCode = req.query.courseCode;

        if (selectedCourseCode !== undefined) {
            if (typeof selectedCourseCode !== "string" ||
                !selectedCourseCode.trim()) {
                return res.status(400).json({
                    message: "A valid course code is required"
                });
            }

            const selectedCourse = formattedCourses.find(
                (course) =>
                    course.courseCode.toUpperCase() ===
                    selectedCourseCode.trim().toUpperCase()
            );

            if (!selectedCourse) {
                return res.status(404).json({
                    message: "Course not found in student's schedule"
                });
            }

            return res.status(200).json({
                message: "Course details found",
                studentId: student.studentId,
                course: selectedCourse
            });
        }


        const totalRegisteredCreditHours = formattedCourses.reduce(
            (total, course) => total + Number(course.creditHours ?? 0),
            0
        );

        const weeklyTimetable = buildWeeklyTimetable(formattedCourses);

        return res.status(200).json({
            message: "Schedule found",
            studentId: student.studentId,
            term: activeTerm,
            status: schedule.status,
            bachelorProject: schedule.bachelorProject || null,
            courses: formattedCourses,
            totalRegisteredCreditHours: totalRegisteredCreditHours,
            weeklyTimetable: weeklyTimetable
        });

    } catch (error) {
        return res.status(500).json({
            message: "Failed to retrieve schedule",
            error: error.message
        });
    }
};

const getAlternativeGroups = async (req, res) => {
    try {
        const { studentId } = req.params;

        const student = await Student.findOne({ studentId });

        if (!student) {
            return res.status(404).json({
                message: "Student not found"
            });
        }

        // Requirement 34 applies only to normal students
        if (student.studentType !== "normal") {
            return res.status(403).json({
                message: "Alternative groups are only available for normal students"
            });
        }

        const activeTerm = await AcademicTerm.findOne({
            isActive: true
        });

        if (!activeTerm) {
            return res.status(404).json({
                message: "No active academic term found"
            });
        }

        const schedule = await Schedule.findOne({
            student: student._id,
            term: activeTerm._id
        }).populate("courses.course", "code name creditHours");

        if (!schedule) {
            return res.status(404).json({
                message: "Schedule not found"
            });
        }

        if (schedule.status !== "Processed") {
            return res.status(403).json({
                message: "Schedule is not processed yet"
            });
        }

        // Get the student's registered course codes
        const registeredCodes = schedule.courses
            .map(item => item.course?.code)
            .filter(Boolean)
            .sort();

        if (registeredCodes.length !== schedule.courses.length) {
            throw new Error("Schedule contains an invalid course reference");
        }

        // Find published standard-group templates
        const templates = await ScheduleTemplate.find({
            term: activeTerm._id,
            major: student.major,
            semester: student.currentSemester,
            isPublished: true
        }).populate({
            path: "courses.courseOffering",
            populate: {
                path: "course",
                select: "code name creditHours recommendedSemester recommendedSemestersByMajor"
            }
        });

        const alternativeGroups = [];

        for (const template of templates) {

            // Exclude the student's current group
            if (
                String(template._id) === String(schedule.standardGroup) ||
                template.studyGroup === `G${student.studyGroup}`
            ) {
                continue;
            }

            // Get course codes in the alternative group
            const templateCodes = template.courses
                .map(item => item.courseOffering?.course?.code)
                .filter(Boolean)
                .sort();

            // Course sets must match exactly
            if (
                templateCodes.length !== template.courses.length ||
                templateCodes.length !== registeredCodes.length ||
                !templateCodes.every(
                    (code, index) => code === registeredCodes[index]
                )
            ) {
                continue;
            }

            // Reuse our existing schedule formatting functions
            const formattedCourses = formatScheduleCourses({
                courses: template.courses.map(item => ({
                    course: item.courseOffering.course,
                    offering: item.courseOffering,
                    selectedSlots: item.selectedSlots
                }))
            });

            try {
                validateScheduleItems(template.courses.map(item => ({
                    course: item.courseOffering.course,
                    offering: item.courseOffering,
                    selectedSlots: item.selectedSlots
                })), {
                    term: activeTerm._id,
                    major: student.major,
                    semester: student.currentSemester,
                    requireComplete: true,
                    requirePublished: true,
                    errorStatus: 400
                });
            } catch (error) {
                continue;
            }

            const weeklyTimetable = buildWeeklyTimetable(formattedCourses);

            alternativeGroups.push({
                // groupId is what a swap request (Requirement 35) submits.
                groupId: template._id,
                group: template.studyGroup,
                courses: formattedCourses,
                weeklyTimetable
            });
        }

        return res.status(200).json({
            message: "Alternative groups retrieved successfully",
            studentId: student.studentId,
            alternativeGroups
        });

    } catch (error) {
        return res.status(500).json({
            message: "Failed to retrieve alternative groups",
            error: error.message
        });
    }
};
const downloadProcessedSchedule = async (req, res) => {
    try {
        const { studentId } = req.params;

        const student = await Student.findOne({ studentId });

        if (!student) {
            return res.status(404).json({
                message: "Student not found"
            });
        }

        const activeTerm = await AcademicTerm.findOne({
            isActive: true
        });

        if (!activeTerm) {
            return res.status(404).json({
                message: "No active academic term found"
            });
        }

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

        // Only processed schedules can be downloaded
        if (schedule.status !== "Processed") {
            return res.status(403).json({
                message: "Only processed schedules can be downloaded"
            });
        }

        const courses = formatScheduleCourses(schedule);
        const weeklyTimetable = buildWeeklyTimetable(courses);

        const totalCreditHours = courses.reduce(
            (total, course) => total + Number(course.creditHours ?? 0),
            0
        );

        // Create the PDF
        const doc = new PDFDocument({
            size: "A4",
            margin: 50
        });

        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
            "Content-Disposition",
            `attachment; filename="schedule-${student.studentId}.pdf"`
        );

        doc.pipe(res);

        // PDF heading
        doc.fontSize(20).text("Student Schedule", {
            align: "center"
        });

        doc.moveDown();

        doc.fontSize(12)
            .text(`Student ID: ${student.studentId}`)
            .text(`Term: ${activeTerm.season} ${activeTerm.academicYear}`)
            .text(`Status: ${schedule.status}`)
            .text(`Total Registered Credit Hours: ${totalCreditHours}`);

        if (schedule.bachelorProject) doc.text(`Bachelor project: ${schedule.bachelorProject.season}`);

        doc.moveDown();

        // Registered courses
        doc.fontSize(16).text("Registered Courses");
        doc.moveDown(0.5);

        for (const course of courses) {
            doc.fontSize(11).text(
                `${course.courseCode} - ${course.courseName} (${course.creditHours} CH)`
            );
        }

        doc.moveDown();

        drawWeeklyTimetable(doc, weeklyTimetable);

        doc.end();

    } catch (error) {
        console.error(error);

        if (res.headersSent) {
            return res.end();
        }

        return res.status(500).json({
            message: "Failed to generate schedule PDF",
            error: error.message
        });
    }
};
module.exports = {
    getStudentSchedule,
    getAlternativeGroups,
    downloadProcessedSchedule
};
