const mongoose = require("mongoose");
const Student = require("../models/Student");
const Course = require("../models/Course");
const AcademicTerm = require("../models/AcademicTerm");
const AcademicRecord = require("../models/AcademicRecord");
const MandatoryRemovalRequest = require("../models/MandatoryRemovalRequest");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");

const STAFF_ROLES = ["advisor", "coordinator", "administrator"];

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

async function ownerStudent(studentId, user) {
    const student = await Student.findOne({ studentId });
    if (!student) fail(404, "Student not found");
    if (student.studentType !== "advising") fail(403, "This workflow is only available to advising students");
    if (String(student.user) !== String(user._id)) fail(403, "You can only submit requests for yourself");
    if (!student.assignedAdvisor) fail(409, "An assigned advisor is required before submitting this request");
    return student;
}

async function createMandatoryRemovalRequest(req, res) {
    try {
        if (req.user?.role !== "advising_student") {
            return res.status(403).json({ message: "Only advising students can submit this request" });
        }
        const student = await ownerStudent(req.params.studentId, req.user);
        const course = req.body?.course;
        const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
        if (!mongoose.isValidObjectId(course) || !reason) {
            return res.status(400).json({ message: "A valid course and reason are required" });
        }

        const failedRecord = await AcademicRecord.findOne({
            student: student._id,
            course,
            status: { $in: ["failed", "unattended"] }
        });
        if (!failedRecord) fail(409, "Only failed or unattended courses can be requested for removal");

        const duplicate = await MandatoryRemovalRequest.findOne({
            student: student._id,
            course,
            status: "Pending"
        });
        if (duplicate) fail(409, "A pending removal request already exists for this course");

        const request = await MandatoryRemovalRequest.create({
            student: student._id,
            course,
            advisor: student.assignedAdvisor,
            reason,
            status: "Pending"
        });
        return res.status(201).json({ message: "Mandatory-course removal request created successfully", request });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to create mandatory-course removal request"
        });
    }
}

async function decideMandatoryRemovalRequest(req, res) {
    if (!STAFF_ROLES.includes(req.user?.role)) {
        return res.status(403).json({ message: "Staff access is required" });
    }
    try {
        if (!mongoose.isValidObjectId(req.params.requestId)) fail(400, "Invalid request ID");
        const status = req.body?.status;
        if (!["Approved", "Rejected"].includes(status)) fail(400, "status must be Approved or Rejected");
        const request = await MandatoryRemovalRequest.findById(req.params.requestId);
        if (!request) fail(404, "Mandatory-course removal request not found");
        if (request.status !== "Pending") fail(409, "Only a pending request can be resolved");
        request.status = status;
        request.coordinator = req.user._id;
        request.responseNote = typeof req.body.responseNote === "string" ? req.body.responseNote.trim() : "";
        request.decidedAt = new Date();
        await request.save();
        return res.status(200).json({ message: `Mandatory-course removal request ${status.toLowerCase()} successfully`, request });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to resolve mandatory-course removal request"
        });
    }
}

async function createExtraHoursRequest(req, res) {
    try {
        if (req.user?.role !== "advising_student") {
            return res.status(403).json({ message: "Only advising students can submit this request" });
        }
        const student = await ownerStudent(req.params.studentId, req.user);
        const term = await AcademicTerm.findOne({ isActive: true });
        if (!term) fail(404, "No active academic term found");
        const inputCourses = req.body?.courses;
        const eligibilityChecks = req.body?.eligibilityChecks;
        if (!Array.isArray(inputCourses) || inputCourses.length === 0 || !eligibilityChecks) {
            return res.status(400).json({ message: "courses and eligibilityChecks are required" });
        }

        const courseIds = inputCourses.map(item => String(item?.course));
        if (courseIds.some(id => !mongoose.isValidObjectId(id)) ||
            new Set(courseIds).size !== courseIds.length) {
            return res.status(400).json({ message: "Each requested course must be valid and unique" });
        }
        const courses = await Course.find({ _id: { $in: courseIds } }).select("_id");
        if (courses.length !== courseIds.length) fail(404, "One or more requested courses were not found");

        const requestedCourses = inputCourses.map(item => {
            const hours = Number(item.hours);
            const pricePerHour = Number(item.pricePerHour);
            if (!["new", "repeated"].includes(item.courseCategory) ||
                !Number.isInteger(hours) || hours < 1 || !Number.isFinite(pricePerHour) || pricePerHour < 0) {
                fail(400, "Each requested course must have a valid category, hours, and price");
            }
            return {
                course: item.course,
                courseCategory: item.courseCategory,
                hours,
                pricePerHour,
                subtotal: hours * pricePerHour
            };
        });

        const requestedHours = requestedCourses.reduce((sum, item) => sum + item.hours, 0);
        const totalCost = requestedCourses.reduce((sum, item) => sum + item.subtotal, 0);
        if (eligibilityChecks.eligible !== true) fail(409, "The student is not eligible for extra hours");

        const request = await ExtraHoursRequest.create({
            student: student._id,
            advisor: student.assignedAdvisor,
            term: term._id,
            courses: requestedCourses,
            requestedHours,
            totalCost,
            eligibilityChecks,
            requestStatus: "Pending",
            settlementStatus: "Pending"
        });
        return res.status(201).json({ message: "Extra-hours request created successfully", request });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to create extra-hours request"
        });
    }
}

async function decideExtraHoursRequest(req, res) {
    if (!STAFF_ROLES.includes(req.user?.role)) {
        return res.status(403).json({ message: "Staff access is required" });
    }
    try {
        if (!mongoose.isValidObjectId(req.params.requestId)) fail(400, "Invalid request ID");
        const status = req.body?.status;
        if (!["Approved", "Rejected"].includes(status)) fail(400, "status must be Approved or Rejected");
        const request = await ExtraHoursRequest.findById(req.params.requestId);
        if (!request) fail(404, "Extra-hours request not found");
        if (request.requestStatus !== "Pending") fail(409, "Only a pending request can be resolved");
        request.requestStatus = status;
        request.decidedBy = req.user._id;
        request.responseNote = typeof req.body.responseNote === "string" ? req.body.responseNote.trim() : "";
        request.decidedAt = new Date();
        request.settlementStatus = status === "Approved" ? "Awaiting Payment Choice" : "Cancelled";
        await request.save();
        return res.status(200).json({ message: `Extra-hours request ${status.toLowerCase()} successfully`, request });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to resolve extra-hours request"
        });
    }
}

async function chooseExtraHoursSettlement(req, res) {
    try {
        if (req.user?.role !== "advising_student") {
            return res.status(403).json({ message: "Only the advising student can choose settlement" });
        }
        if (!mongoose.isValidObjectId(req.params.requestId)) fail(400, "Invalid request ID");
        const request = await ExtraHoursRequest.findById(req.params.requestId);
        if (!request) fail(404, "Extra-hours request not found");
        const student = await Student.findOne({ user: req.user._id });
        if (!student || String(request.student) !== String(student._id)) fail(403, "You can only settle your own request");
        if (request.requestStatus !== "Approved" || request.settlementStatus !== "Awaiting Payment Choice") {
            fail(409, "The request is not awaiting a settlement choice");
        }
        const option = req.body?.settlementOption;
        if (!["Pay Now", "Next Installment"].includes(option)) fail(400, "Invalid settlement option");
        request.settlementOption = option;
        request.settlementStatus = option === "Next Installment"
            ? "Deferred to Next Installment"
            : "Awaiting Payment Choice";
        await request.save();
        return res.status(200).json({ message: "Settlement choice saved successfully", request });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to save settlement choice"
        });
    }
}

module.exports = {
    createMandatoryRemovalRequest,
    decideMandatoryRemovalRequest,
    createExtraHoursRequest,
    decideExtraHoursRequest,
    chooseExtraHoursSettlement
};
