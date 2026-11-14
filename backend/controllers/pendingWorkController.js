const Student = require("../models/Student");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const SwapRequest = require("../models/SwapRequest"); // or whatever model handles swaps/drafts

async function getPendingWorkDashboard(req, res) {
    try {
        if (!["coordinator", "administrator"].includes(req.user?.role)) {
            return res.status(403).json({ message: "Only coordinators can access the pending-work dashboard" });
        }

        // Aggregate open / pending requests and workflow statuses grouped by student type, request type, and Advisor
        const extraHoursPending = await ExtraHoursRequest.find({ requestStatus: "Pending" })
            .populate({ path: "student", select: "studentType assignedAdvisor", populate: { path: "assignedAdvisor", select: "fullName email" } })
            .lean();

        const swapRequestsPending = await SwapRequest.find({ status: "Pending" })
            .populate({ path: "student", select: "studentType assignedAdvisor", populate: { path: "assignedAdvisor", select: "fullName email" } })
            .lean();

        // Grouping logic
        const dashboard = {
            byStudentType: {},
            byRequestType: {
                extraHours: extraHoursPending.length,
                swaps: swapRequestsPending.length
            },
            byAdvisor: {},
            blockingSteps: []
        };

        // Combine and group
        const allRequests = [
            ...extraHoursPending.map(r => ({ ...r, requestType: "Extra Hours" })),
            ...swapRequestsPending.map(r => ({ ...r, requestType: "Swap" }))
        ];

        for (const reqItem of allRequests) {
            const advisorName = reqItem.student?.assignedAdvisor?.fullName || "Unassigned";
            const studentType = reqItem.student?.studentType || "normal";

            // By Advisor
            dashboard.byAdvisor[advisorName] = (dashboard.byAdvisor[advisorName] || 0) + 1;

            // By Student Type
            dashboard.byStudentType[studentType] = (dashboard.byStudentType[studentType] || 0) + 1;
        }

        return res.json({ dashboard, pendingRequests: allRequests });
    } catch (error) {
        console.error("Pending work dashboard error:", error);
        return res.status(500).json({ message: "Failed to load pending-work dashboard" });
    }
}

module.exports = { getPendingWorkDashboard };