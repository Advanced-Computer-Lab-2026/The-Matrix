const Student = require("../models/Student");
const User = require("../models/User");
const ScheduleTemplate = require("../models/ScheduleTemplate");
const Schedule = require("../models/Schedule");
const CourseOffering = require("../models/CourseOffering");
const AcademicRecord = require("../models/AcademicRecord");
const MandatoryRemovalRequest = require("../models/MandatoryRemovalRequest");
const { calculate } = require("../services/studentWorkflow");

// Requirements 6 and 7: list and search students.
const getStudents = async (req, res) => {
    try {
        const {
            search,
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
        const userFilter = {};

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

            if (!Number.isInteger(semester) || semester < 1) {
                return res.status(400).json({
                    message:
                        "currentSemester must be a positive integer"
                });
            }

            filter.currentSemester = semester;
        }

        if (academicStanding) {
            filter.academicStanding = academicStanding;
        }

        if (enrollmentStatus) {
            userFilter.enrollmentStatus = enrollmentStatus;
        }

        if (
            search !== undefined &&
            (typeof search !== "string" || search.length > 200)
        ) {
            return res.status(400).json({
                message:
                    "search must be text of at most 200 characters"
            });
        }

        const searchText = search ? search.trim() : "";

        if (searchText) {
            const escapedSearch = searchText.replace(
                /[.*+?^${}()|[\]\\]/g,
                "\\$&"
            );

            const pattern = new RegExp(escapedSearch, "i");

            const matchingUsers = await User.find({
                ...userFilter,
                $or: [
                    { fullName: pattern },
                    { email: pattern }
                ]
            }).select("_id");

            filter.$or = [
                { studentId: pattern },
                {
                    user: {
                        $in: matchingUsers.map(user => user._id)
                    }
                }
            ];
        }

        if (enrollmentStatus) {
            const matchingUsers = await User.find(
                userFilter
            ).select("_id");

            filter.user = {
                $in: matchingUsers.map(user => user._id)
            };
        }

        const students = await Student.find(filter)
            .select(
                "user studentId studentType major currentSemester " +
                "assignedAdvisor academicStanding workflowStatus " +
                "blockingStep workflowLastUpdated createdAt"
            )
            .populate(
                "user",
                "fullName email role enrollmentStatus"
            )
            .populate(
                "assignedAdvisor",
                "fullName email"
            )
            .sort({ studentId: 1 });

       // Derive current-term status from workflow records.

const calculatedStudents = await calculate(
    students,
    req.query.termId
);

        // Apply workflow filters to calculated values.
        const results = calculatedStudents.filter(student =>
            (!workflowStatus ||
                student.workflowStatus === workflowStatus) &&
            (!blockingStep ||
                student.blockingStep === blockingStep)
        );

        return res.status(200).json({
            count: results.length,
            students: results
        });
    } catch (error) {
        console.error("Failed to retrieve students:", error);

        return res.status(error.status || 500).json({
            message: error.status
                ? error.message
                : "Failed to retrieve students"
        });
    }
};

// Existing standard-schedule assignment feature.
const assignStandardScheduleGroup = async (req, res) => {
    try {
        const { studentId } = req.params;
        const { term, studyGroup, coordinatorId } = req.body;

        if (!term || !studyGroup || !coordinatorId) {
            return res.status(400).json({
                message:
                    "term, studyGroup and coordinatorId are required"
            });
        }

        const student = await Student.findById(studentId);

        if (!student) {
            return res.status(404).json({
                message: "Student not found"
            });
        }

        if (student.studentType !== "normal") {
            return res.status(400).json({
                message:
                    "Only normal students can be assigned to a standard schedule group"
            });
        }

        const coordinator = await User.findById(coordinatorId);

        if (!coordinator || coordinator.role !== "coordinator") {
            return res.status(403).json({
                message: "A valid coordinator is required"
            });
        }

        const groupNumber = Number(studyGroup);

        if (!Number.isInteger(groupNumber) || groupNumber < 1) {
            return res.status(400).json({
                message: "studyGroup must be a positive number"
            });
        }

        const templateGroup = `G${groupNumber}`;

        const template = await ScheduleTemplate.findOne({
            term,
            major: student.major,
            semester: student.currentSemester,
            studyGroup: templateGroup,
            isPublished: true
        });

        if (!template) {
            return res.status(404).json({
                message:
                    "No published schedule template found for this student and study group"
            });
        }

        const scheduleCourses = [];

        for (const templateCourse of template.courses) {
            const offering = await CourseOffering.findById(
                templateCourse.courseOffering
            );

            if (!offering) {
                return res.status(404).json({
                    message:
                        "A course offering in the template no longer exists"
                });
            }

            scheduleCourses.push({
                course: offering.course,
                offering: offering._id,
                selectedSlots: templateCourse.selectedSlots,
                mandatory: false,
                extraHours: false
            });
        }

        const schedule = await Schedule.findOneAndUpdate(
            {
                student: student._id,
                term
            },
            {
                student: student._id,
                term,
                scheduleType: "standard",
                standardGroup: template._id,
                courses: scheduleCourses,
                status: "Processed",
                createdBy: coordinator._id,
                processedAt: new Date()
            },
            {
                new: true,
                upsert: true,
                runValidators: true,
                setDefaultsOnInsert: true
            }
        );

        student.studyGroup = groupNumber;
        student.workflowStatus = "Schedule Assigned";
        student.blockingStep = null;
        student.workflowLastUpdated = new Date();

        await student.save();

        return res.status(200).json({
            message:
                "Student assigned to standard schedule group successfully",
            student,
            schedule
        });
    } catch (error) {
        console.error(error);

        return res.status(500).json({
            message: "Failed to assign standard schedule group",
            error: error.message
        });
    }
};

// Existing mandatory-course candidate feature.
const getMandatoryCourseCandidates = async (req, res) => {
    try {
        const { studentId } = req.params;

        const student = await Student.findById(studentId);

        if (!student) {
            return res.status(404).json({
                message: "Student not found"
            });
        }

        if (student.studentType !== "advising") {
            return res.status(400).json({
                message:
                    "Mandatory course candidates are only available for advising students"
            });
        }

        const records = await AcademicRecord.find({
            student: student._id,
            status: { $in: ["failed", "unattended"] }
        }).populate("course", "code name creditHours");

        const approvedRemovals =
            await MandatoryRemovalRequest.find({
                student: student._id,
                status: "Approved"
            }).select("course");

        const removedCourseIds = new Set(
            approvedRemovals.map(request =>
                String(request.course)
            )
        );

        const completedRecords = await AcademicRecord.find({
            student: student._id,
            status: "completed"
        }).select("course");

        const completedCourseIds = new Set(
            completedRecords.map(record =>
                String(record.course)
            )
        );

        const candidates = new Map();

        for (const record of records) {
            if (!record.course) {
                continue;
            }

            const courseId = String(record.course._id);

            if (
                removedCourseIds.has(courseId) ||
                completedCourseIds.has(courseId)
            ) {
                continue;
            }

            if (!candidates.has(courseId)) {
                candidates.set(courseId, {
                    courseId,
                    courseCode: record.course.code,
                    courseName: record.course.name,
                    creditHours: record.course.creditHours,
                    academicStatuses: [],
                    mandatory: true
                });
            }

            const candidate = candidates.get(courseId);

            if (
                !candidate.academicStatuses.includes(record.status)
            ) {
                candidate.academicStatuses.push(record.status);
            }
        }

        return res.status(200).json({
            message:
                "Mandatory course candidates retrieved successfully",
            studentId: student.studentId,
            count: candidates.size,
            mandatoryCourseCandidates:
                Array.from(candidates.values())
        });
    } catch (error) {
        if (error.name === "CastError") {
            return res.status(400).json({
                message: "Invalid student ID"
            });
        }

        return res.status(500).json({
            message: "Failed to retrieve mandatory course candidates",
            error: error.message
        });
    }
};

module.exports = {
    getStudents,
    assignStandardScheduleGroup,
    getMandatoryCourseCandidates
};