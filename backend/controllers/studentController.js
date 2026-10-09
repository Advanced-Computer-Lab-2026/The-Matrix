const Student = require("../models/Student");
const User = require("../models/User");
const ScheduleTemplate = require("../models/ScheduleTemplate");
const Schedule = require("../models/Schedule");
const CourseOffering = require("../models/CourseOffering");
const AcademicRecord = require("../models/AcademicRecord");
const MandatoryRemovalRequest = require("../models/MandatoryRemovalRequest");
const Course = require("../models/Course");
const mongoose = require("mongoose");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const ExitExamRequest = require("../models/ExitExamRequest");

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
            enrollmentStatus,
            search,
            advisingReason,
            scheduleStatus,
            pendingRequestType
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
        // Requirement 52: Filter by advising reason
        if (advisingReason) {
            filter.advisingReasons = advisingReason;
        }
        // Requirement 52: Filter by schedule status
        if (scheduleStatus) {
            const validStatuses = [
             "Draft",
            "Ready for Student Review",
            "Processed"
        ];

        if (!validStatuses.includes(scheduleStatus)) {
            return res.status(400).json({
            message: "Invalid schedule status"
         });
        }  

    const schedules = await Schedule.find({
        status: scheduleStatus,
        scheduleType: "advising"
    }).select("student");

    const studentIds = schedules.map(schedule => schedule.student);

    filter._id = {
        $in: studentIds
    };
}
    
// Requirement 52: Filter by pending request type
if (pendingRequestType) {
    const requestModels = {
        mandatory_removal: {
            model: MandatoryRemovalRequest,
            statusField: "status"
        },
        extra_hours: {
            model: ExtraHoursRequest,
            statusField: "requestStatus"
        },
        slot_change: {
            model: SlotChangeRequest,
            statusField: "status"
        },
        exit_exam: {
            model: ExitExamRequest,
            statusField: "status"
        }
    };

    const selectedRequest = requestModels[pendingRequestType];

    if (!selectedRequest) {
        return res.status(400).json({
            message: "Invalid pending request type"
        });
    }

    const pendingRequests = await selectedRequest.model.find({
        [selectedRequest.statusField]: "Pending"
    }).select("student");

    const studentIds = pendingRequests.map(request => request.student);

    // Intersect with any existing student ID filter,
    // including the schedule status filter.
    if (filter._id?.$in) {
        const allowedIds = new Set(studentIds.map(String));

        filter._id.$in = filter._id.$in.filter(id =>
            allowedIds.has(String(id))
        );
    } else {
        filter._id = { $in: studentIds };
    }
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
        // Advisors may only retrieve advising students
        if (req.user.role === "advisor") {
            filter.studentType = "advising";
        }

        // Requirement 51: Search advising students
        if (typeof search === "string" && search.trim()) {
            const searchText = search.trim();

        // Escape special regex characters
            const escapedSearch = searchText.replace(
             /[.*+?^${}()|[\]\\]/g,
            "\\$&"
            );

        // Search student names and emails in User collection
         const matchingUsers = await User.find({
            $or: [
            { fullName: { $regex: escapedSearch, $options: "i" } },
            { email: { $regex: escapedSearch, $options: "i" } }
            ]
        }).select("_id");

        // Search by student ID, name, or email
        filter.$or = [
        { studentId: { $regex: escapedSearch, $options: "i" } },
        { user: { $in: matchingUsers.map(user => user._id) } }
        ];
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
const assignStandardScheduleGroup = async (req, res) => {
    try {
        const { studentId } = req.params;
        const { term, studyGroup, coordinatorId } = req.body;

        if (!term || !studyGroup || !coordinatorId) {
            return res.status(400).json({
                message: "term, studyGroup and coordinatorId are required"
            });
        }

        // Find the student
        const student = await Student.findById(studentId);

        if (!student) {
            return res.status(404).json({
                message: "Student not found"
            });
        }

        // Requirement 30 only applies to normal students
        if (student.studentType !== "normal") {
            return res.status(400).json({
                message: "Only normal students can be assigned to a standard schedule group"
            });
        }

        // Make sure the user performing the action is a coordinator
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

        // Student stores 2, while ScheduleTemplate stores "G2"
        const templateGroup = `G${groupNumber}`;

        // Find the PUBLISHED template matching this student
        const template = await ScheduleTemplate.findOne({
            term: term,
            major: student.major,
            semester: student.currentSemester,
            studyGroup: templateGroup,
            isPublished: true
        });

        if (!template) {
            return res.status(404).json({
                message: "No published schedule template found for this student and study group"
            });
        }

        // Convert template courses into actual Schedule courses
        const scheduleCourses = [];

        for (const templateCourse of template.courses) {
            const offering = await CourseOffering.findById(
                templateCourse.courseOffering
            );

            if (!offering) {
                return res.status(404).json({
                    message: "A course offering in the template no longer exists"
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

        // Create the schedule, or replace it if the student is being reassigned
        const schedule = await Schedule.findOneAndUpdate(
            {
                student: student._id,
                term: term
            },
            {
                student: student._id,
                term: term,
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

        // Assign/reassign the student's group
        student.studyGroup = groupNumber;
        student.workflowStatus = "Schedule Assigned";
        student.blockingStep = null;
        student.workflowLastUpdated = new Date();

        await student.save();

        return res.status(200).json({
            message: "Student assigned to standard schedule group successfully",
            student: student,
            schedule: schedule
        });

    } catch (error) {
        console.error(error);

        return res.status(500).json({
            message: "Failed to assign standard schedule group",
            error: error.message
        });
    }
};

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
                message: "Mandatory course candidates are only available for advising students"
            });
        }

        // Retrieve failed and unattended courses
        const records = await AcademicRecord.find({
            student: student._id,
            status: { $in: ["failed", "unattended"] }
        }).populate("course", "code name creditHours");

        // Retrieve approved mandatory course removals
        const approvedRemovals = await MandatoryRemovalRequest.find({
            student: student._id,
            status: "Approved"
        }).select("course");

        const removedCourseIds = new Set(
            approvedRemovals.map(request => String(request.course))
        );

        // Exclude courses the student has already passed
        const completedRecords = await AcademicRecord.find({
            student: student._id,
            status: "completed"
        }).select("course");

        const completedCourseIds = new Set(
            completedRecords.map(record => String(record.course))
        );

        // Avoid duplicate courses
        const candidates = new Map();

        for (const record of records) {
            if (!record.course) continue;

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

            if (!candidate.academicStatuses.includes(record.status)) {
                candidate.academicStatuses.push(record.status);
            }
        }

        return res.status(200).json({
            message: "Mandatory course candidates retrieved successfully",
            studentId: student.studentId,
            count: candidates.size,
            mandatoryCourseCandidates: Array.from(candidates.values())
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
    
const getStudentById = async (req, res) => {
    try {
        const { studentId } = req.params;

        if (!mongoose.isValidObjectId(studentId)) {
            return res.status(400).json({
                message: "Invalid student ID"
            });
        }

        const student = await Student.findById(studentId)
            .populate("user", "fullName email role enrollmentStatus")
            .populate("assignedAdvisor", "fullName email");

        if (!student || student.studentType !== "advising") {
            return res.status(404).json({
                message: "Advising student not found"
            });
        }

        return res.status(200).json({
            student
        });

    } catch (error) {
        return res.status(500).json({
            message: "Failed to retrieve student details"
        });
    }
};


module.exports = {
    getStudents,
    getStudentById,
    assignStandardScheduleGroup,
    getMandatoryCourseCandidates
};