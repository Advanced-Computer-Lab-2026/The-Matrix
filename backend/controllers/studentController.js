const Student = require("../models/Student");
const User = require("../models/User");
const ScheduleTemplate = require("../models/ScheduleTemplate");
const Schedule = require("../models/Schedule");
const CourseOffering = require("../models/CourseOffering");
const AcademicRecord = require("../models/AcademicRecord");
const MandatoryRemovalRequest = require("../models/MandatoryRemovalRequest");
const { calculate, resolveTerm } = require("../services/studentWorkflow");
const { validateScheduleItems } = require("../services/scheduleValidation");
const Course = require("../models/Course");
const mongoose = require("mongoose");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const SlotChangeRequest = require("../models/SlotChangeRequest");
const ExitExamRequest = require("../models/ExitExamRequest");
const { advisingSummary } = require("../services/advisingSummary");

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
            enrollmentStatus,
            advisingReason,
            scheduleStatus,
            pendingRequestType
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

    const scheduleTerm = await resolveTerm(req.query.termId);
    const schedules = await Schedule.find({
        status: scheduleStatus,
        scheduleType: "advising",
        term: scheduleTerm._id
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

    if (!Object.prototype.hasOwnProperty.call(requestModels, pendingRequestType)) {
        return res.status(400).json({
            message: "Invalid pending request type"
        });
    }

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
        // Advisors may only retrieve advising students
        if (req.user.role === "advisor") {
            filter.studentType = "advising";
        }
        const students = await Student.find(filter)
            .select(
                "user studentId studentType major currentSemester " +
                "assignedAdvisor academicStanding advisingReasons workflowStatus " +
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
    const { studentId } = req.params;
    const { term, studyGroup } = req.body;

    if (!term || !studyGroup) {
        return res.status(400).json({
            message: "Term and study group are required"
        });
    }

    if (req.user?.role !== "coordinator") {
        return res.status(403).json({
            message: "A valid coordinator is required"
        });
    }

    const groupNumber = Number(studyGroup);

    if (
        !Number.isInteger(groupNumber) ||
        groupNumber < 1 ||
        !mongoose.isValidObjectId(studentId) ||
        !mongoose.isValidObjectId(term)
    ) {
        return res.status(400).json({
            message: "Invalid student, term, or study group"
        });
    }

    const fail = (status, message) => {
        throw Object.assign(new Error(message), { status });
    };

    let session;

    try {
        session = await mongoose.startSession();

        let result;

        await session.withTransaction(async () => {
            const student = await Student.findById(studentId)
                .session(session);

            if (!student) {
                fail(404, "Student not found");
            }

            if (student.studentType !== "normal") {
                fail(400, "Only normal students can receive standard schedules");
            }

            const template = await ScheduleTemplate.findOne({
                term,
                major: student.major,
                semester: student.currentSemester,
                studyGroup: `G${groupNumber}`,
                isPublished: true
            }).session(session);

            if (!template) {
                fail(404, "No matching published schedule template found");
            }

            const previousSchedule = await Schedule.findOne({
                student: student._id,
                term
            }).session(session);

            // Include both new and previous offerings for reassignment.
            const offeringIds = [...new Set([
                ...template.courses.map(item =>
                    String(item.courseOffering)
                ),
                ...(previousSchedule?.courses || []).map(item =>
                    String(item.offering)
                )
            ])];

            const offerings = await CourseOffering.find({
                _id: { $in: offeringIds }
            }).session(session);

            if (offerings.length !== offeringIds.length) {
                fail(409, "A referenced course offering no longer exists");
            }

            const offeringMap = new Map(
                offerings.map(offering => [
                    String(offering._id),
                    offering
                ])
            );

            const scheduleCourses = [];
            const validationItems = [];
            const seenOfferings = new Set();
            let selectedCreditHours = 0;

            for (const item of template.courses) {
                const id = String(item.courseOffering);
                const offering = offeringMap.get(id);

                if (seenOfferings.has(id)) {
                    fail(409, "Template contains a duplicate offering");
                }

                seenOfferings.add(id);

                if (String(offering.term) !== String(term)) {
                    fail(409, "Offering belongs to a different term");
                }

                const validSlotIds = new Set(
                    offering.slots.map(slot => String(slot._id))
                );

                const selectedSlotIds = item.selectedSlots.map(String);

                if (
                    new Set(selectedSlotIds).size !== selectedSlotIds.length ||
                    selectedSlotIds.some(id => !validSlotIds.has(id))
                ) {
                    fail(409, "Template contains invalid or duplicate slots");
                }

                const course = await Course.findById(offering.course)
                    .session(session);

                if (!course) {
                    fail(404, "A referenced course no longer exists");
                }

                selectedCreditHours += course.creditHours;

                validationItems.push({
                    course,
                    offering,
                    selectedSlots: item.selectedSlots
                });

                scheduleCourses.push({
                    course: offering.course,
                    offering: offering._id,
                    selectedSlots: item.selectedSlots,
                    mandatory: false,
                    extraHours: false
                });
            }

            const validation = validateScheduleItems(validationItems, {
                term,
                major: student.major,
                semester: student.currentSemester,
                requireComplete: true,
                requirePublished: true,
                errorStatus: 409
            });
            selectedCreditHours = validation.selectedCreditHours;

            // Recalculate occupancy from actual schedules.
            const counts = new Map(
                offeringIds.map(id => [id, new Map()])
            );

            const addScheduleCounts = courses => {
                const seenSlots = new Set();

                for (const item of courses) {
                    const offeringId = String(item.offering);

                    if (!counts.has(offeringId)) {
                        continue;
                    }

                    for (const slot of item.selectedSlots) {
                        const slotId = String(slot);
                        const key = `${offeringId}:${slotId}`;

                        // Count each student only once per slot.
                        if (seenSlots.has(key)) {
                            continue;
                        }

                        seenSlots.add(key);

                        const slotCounts = counts.get(offeringId);

                        slotCounts.set(
                            slotId,
                            (slotCounts.get(slotId) || 0) + 1
                        );
                    }
                }
            };

            const existingSchedules = await Schedule.find({
                "courses.offering": { $in: offeringIds }
            })
                .select("courses")
                .session(session);

            for (const schedule of existingSchedules) {
                // Exclude the student's old assignment.
                if (
                    previousSchedule &&
                    String(schedule._id) === String(previousSchedule._id)
                ) {
                    continue;
                }

                addScheduleCounts(schedule.courses);
            }

            // Include the student's proposed new assignment.
            addScheduleCounts(scheduleCourses);

            // Validate capacity and synchronize counters.
            for (const offering of offerings) {
                const slotCounts = counts.get(String(offering._id));
                const validIds = new Set(
                    offering.slots.map(slot => String(slot._id))
                );

                for (const slotId of slotCounts.keys()) {
                    if (!validIds.has(slotId)) {
                        fail(409, "An existing schedule references a deleted slot");
                    }
                }

                const updates = {};

                offering.slots.forEach((slot, index) => {
                    const count = slotCounts.get(String(slot._id)) || 0;

                    if (count > slot.maximumCapacity) {
                        fail(409, "Assignment exceeds slot capacity");
                    }

                    updates[`slots.${index}.assignedStudentCount`] = count;
                });

                // Incrementing __v forces a write, helping concurrent
                // transactions detect conflicts on the same offering.
                const update = {
                    $inc: { __v: 1 }
                };

                if (Object.keys(updates).length > 0) {
                    update.$set = updates;
                }

                await CourseOffering.updateOne(
                    { _id: offering._id },
                    update,
                    { session }
                );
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
                    selectedCreditHours,
                    status: "Processed",
                    createdBy: req.user._id,
                    processedAt: new Date()
                },
                {
                    new: true,
                    upsert: true,
                    runValidators: true,
                    setDefaultsOnInsert: true,
                    session
                }
            );

            student.studyGroup = groupNumber;
            student.workflowStatus = "Schedule Assigned";
            student.blockingStep = null;
            student.workflowLastUpdated = new Date();

            await student.save({ session });

            result = { student, schedule };
        }, {
            readConcern: { level: "snapshot" },
            writeConcern: { w: "majority" }
        });

        return res.status(200).json({
            message: "Student assigned to standard schedule group successfully",
            ...result
        });
    } catch (error) {
        console.error(error);

        return res.status(error.status || 500).json({
            message: error.status
                ? error.message
                : "Failed to assign standard schedule group"
        });

    } finally {
        if (session) {
            await session.endSession();
        }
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
                status: "Approved",
                $or: [{ term: (await resolveTerm(req.query.term))._id }, { term: null }]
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

        if (error.status) return res.status(error.status).json({ message: error.message });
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

        if (!student) {
            return res.status(404).json({
                message: "Student not found"
            });
        }

        if (student.studentType !== "advising" &&
            !["coordinator", "administrator"].includes(req.user?.role)) {
            return res.status(404).json({
                message: "Student not found"
            });
        }

        // Use the same derived workflow as the directory, rather than the stored
        // seed-time status, so the header reflects the actual schedule.
        const term = await resolveTerm(req.query.termId);
        const [currentStudent] = await calculate([student], String(term._id));
        if (student.studentType === "advising") {
            const [catalogue, records] = await Promise.all([
                Course.find().lean(),
                AcademicRecord.find({ student: student._id }).populate("term").lean()
            ]);
            Object.assign(currentStudent, advisingSummary(student, catalogue, records, term), { advisingTerm: term });
        }
        return res.status(200).json({ student: currentStudent });

    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to retrieve student details"
        });
    }
};


module.exports = {
    getStudents,
    getStudentById,
    assignStandardScheduleGroup,
    getMandatoryCourseCandidates
};
