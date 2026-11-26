const Student = require("../models/Student");
const { calculate, resolveTerm } = require("../services/studentWorkflow");

const requestTypes = [
    { key: "slotChanges", label: "Slot change", action: "Review slot change" },
    { key: "mandatoryRemovals", label: "Mandatory removal", action: "Review mandatory removal" },
    { key: "extraHours", label: "Extra hours", action: "Review extra-hours request" },
    { key: "swaps", label: "Group swap", action: "Find a matching swap" }
];

function studentRequests(student) {
    return requestTypes.flatMap(({ key, label, action }) => student.requests[key].flatMap(request => {
        if (key === "swaps" && (!["Open", "Completed"].includes(request.status)
            || String(request.requester) !== String(student._id))) return [];
        const status = request.requestStatus || request.status;
        if (key === "extraHours" && !["Pending", "Approved"].includes(status)) return [];
        const settlement = key === "extraHours" ? request.settlementStatus || null : null;
        const nextAction = ["Open", "Pending"].includes(status) ? action
            : status === "Approved" && ["Awaiting Payment Choice", "Failed", "Cancelled"].includes(settlement)
                ? "Student must complete settlement"
                : null;
        return [{ id: request._id, type: label, status, settlement, nextAction, studentId: student._id }];
    }));
}

async function getPendingWorkDashboard(req, res) {
    try {
        if (req.user?.role !== "coordinator") {
            return res.status(403).json({ message: "Only coordinators can access pending work" });
        }

        const term = await resolveTerm(req.query?.termId);
        const students = await Student.find({})
            .select("studentId studentType assignedAdvisor user")
            .populate("assignedAdvisor", "fullName")
            .populate("user", "fullName")
            .sort({ studentId: 1 })
            .lean();
        const workflows = await calculate(students, term._id, { includeRequests: true });
        return res.json({
            term: { id: term._id, season: term.season, academicYear: term.academicYear },
            students: workflows.map(student => ({
                id: student._id,
                studentId: student.studentId,
                name: student.user?.fullName,
                studentType: student.studentType,
                advisor: student.assignedAdvisor || null,
                workflowStatus: student.workflowStatus,
                blockingStep: student.blockingStep,
                updatedAt: student.workflowLastUpdated
            })),
            requests: workflows.flatMap(studentRequests)
        });
    } catch (error) {
        if (!error.status) console.error("Pending work dashboard error:", error);
        return res.status(error.status || 500).json({
            message: error.status ? error.message : "Failed to load pending work"
        });
    }
}

module.exports = { getPendingWorkDashboard };
