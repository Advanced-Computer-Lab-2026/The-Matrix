const mongoose = require("mongoose");
const Student = require("../models/Student");
const AcademicTerm = require("../models/AcademicTerm");
const Schedule = require("../models/Schedule");
const ScheduleTemplate = require("../models/ScheduleTemplate");
const SwapRequest = require("../models/SwapRequest");
const { assertBeforeDeadline } = require("../services/termDeadlines");
const { validateScheduleItems } = require("../services/scheduleValidation");

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

function templatePopulation(query) {
    return query.populate({
        path: "courses.courseOffering",
        populate: {
            path: "course",
            select: "code name creditHours"
        }
    });
}

function templateCodes(template) {
    return template.courses
        .map(item => item.courseOffering?.course?.code)
        .filter(Boolean)
        .sort();
}

function validateTemplate(template, term, student) {
    if (!template || !template.isPublished) {
        fail(409, "The selected schedule group is not published");
    }
    if (String(template.term) !== String(term._id)) {
        fail(409, "The selected schedule group belongs to another term");
    }
    if (template.major !== student.major || Number(template.semester) !== Number(student.currentSemester)) {
        fail(409, "The selected schedule group is not eligible for this student");
    }
    try {
        validateScheduleItems(template.courses.map(item => ({
            course: item.courseOffering?.course,
            offering: item.courseOffering,
            selectedSlots: item.selectedSlots
        })), {
            term: term._id,
            major: student.major,
            semester: student.currentSemester,
            requireComplete: true,
            requirePublished: true,
            errorStatus: 409
        });
    } catch (error) {
        throw error.status ? error : Object.assign(error, { status: 409 });
    }
}

async function loadStudentForOwner(studentId, userId) {
    const student = await Student.findOne({ studentId });
    if (!student) fail(404, "Student not found");
    if (student.studentType !== "normal") {
        fail(403, "Whole-schedule swaps are only available to normal students");
    }
    if (String(student.user) !== String(userId)) {
        fail(403, "You can only manage your own swap requests");
    }
    return student;
}

async function createSwapRequest(req, res) {
    try {
        if (req.user?.role !== "normal_student") {
            return res.status(403).json({ message: "Only normal students can request a schedule swap" });
        }

        const student = await loadStudentForOwner(req.params.studentId, req.user._id);
        const term = await AcademicTerm.findOne({ isActive: true });
        if (!term) fail(404, "No active academic term found");
        assertBeforeDeadline(term, "swap");

        const schedule = await Schedule.findOne({
            student: student._id,
            term: term._id,
            scheduleType: "standard",
            status: "Processed"
        });
        if (!schedule || !schedule.standardGroup) {
            fail(409, "A processed standard schedule is required before requesting a swap");
        }

        const desiredIds = req.body?.desiredGroups;
        if (!Array.isArray(desiredIds) || desiredIds.length === 0 ||
            desiredIds.some(id => !mongoose.isValidObjectId(id))) {
            return res.status(400).json({ message: "desiredGroups must contain at least one valid group ID" });
        }
        const uniqueIds = [...new Set(desiredIds.map(String))];
        if (uniqueIds.includes(String(schedule.standardGroup))) {
            return res.status(400).json({ message: "The current schedule group cannot be a swap destination" });
        }

        const currentGroup = await templatePopulation(
            ScheduleTemplate.findById(schedule.standardGroup)
        );
        validateTemplate(currentGroup, term, student);

        const desiredGroups = await templatePopulation(
            ScheduleTemplate.find({
                _id: { $in: uniqueIds },
                term: term._id,
                major: student.major,
                semester: student.currentSemester,
                isPublished: true
            })
        );

        if (desiredGroups.length !== uniqueIds.length) {
            fail(409, "One or more requested destination groups are unavailable");
        }

        const currentCodes = templateCodes(currentGroup);
        for (const template of desiredGroups) {
            validateTemplate(template, term, student);
            const codes = templateCodes(template);
            if (codes.length !== currentCodes.length ||
                codes.some((code, index) => code !== currentCodes[index])) {
                fail(409, "Swap destinations must contain the same course set as the current group");
            }
        }

        const openRequest = await SwapRequest.findOne({
            requester: student._id,
            term: term._id,
            status: "Open"
        });
        if (openRequest) fail(409, "An open swap request already exists");

        const request = await SwapRequest.create({
            requester: student._id,
            term: term._id,
            currentGroup: currentGroup._id,
            desiredGroups: desiredGroups.map(group => group._id),
            status: "Open"
        });

        return res.status(201).json({
            message: "Schedule swap request created successfully",
            swapRequest: request
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to create schedule swap request"
        });
    }
}

async function withdrawSwapRequest(req, res) {
    try {
        if (req.user?.role !== "normal_student") {
            return res.status(403).json({ message: "Only the requesting student can withdraw a swap" });
        }
        const student = await loadStudentForOwner(req.params.studentId, req.user._id);
        const term = await AcademicTerm.findOne({ isActive: true });
        if (!term) fail(404, "No active academic term found");
        assertBeforeDeadline(term, "swap");
        if (!mongoose.isValidObjectId(req.params.swapId)) fail(400, "Invalid swap request ID");

        const request = await SwapRequest.findOne({
            _id: req.params.swapId,
            requester: student._id,
            term: term._id,
            status: "Open"
        });
        if (!request) fail(404, "Open swap request not found");
        request.status = "Withdrawn";
        request.withdrawnAt = new Date();
        await request.save();

        return res.status(200).json({
            message: "Schedule swap request withdrawn successfully",
            swapRequest: request
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to withdraw schedule swap request"
        });
    }
}

async function updateSwapStatus(req, res) {
    if (![
        "coordinator",
        "administrator"
    ].includes(req.user?.role)) {
        return res.status(403).json({ message: "Coordinator or administrator access is required" });
    }

    const status = req.body?.status;
    if (!["Completed", "Expired"].includes(status)) {
        return res.status(400).json({ message: "status must be Completed or Expired" });
    }

    try {
        if (!mongoose.isValidObjectId(req.params.swapId)) fail(400, "Invalid swap request ID");
        const request = await SwapRequest.findById(req.params.swapId);
        if (!request) fail(404, "Swap request not found");
        if (request.status !== "Open") fail(409, "Only an open swap request can be resolved");

        if (status === "Completed") {
            if (!mongoose.isValidObjectId(req.body.completedWith) ||
                !mongoose.isValidObjectId(req.body.completedIntoGroup)) {
                return res.status(400).json({
                    message: "completedWith and completedIntoGroup are required for a completed swap"
                });
            }
            if (!request.desiredGroups.some(group => String(group) === String(req.body.completedIntoGroup))) {
                fail(400, "completedIntoGroup must be one of the requested destination groups");
            }
            request.completedWith = req.body.completedWith;
            request.completedIntoGroup = req.body.completedIntoGroup;
            request.completedAt = new Date();
        } else {
            request.expiredAt = new Date();
        }
        request.status = status;
        await request.save();

        return res.status(200).json({
            message: `Swap request ${status.toLowerCase()} successfully`,
            swapRequest: request
        });
    } catch (error) {
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to update swap request"
        });
    }
}

module.exports = {
    createSwapRequest,
    withdrawSwapRequest,
    updateSwapStatus
};
