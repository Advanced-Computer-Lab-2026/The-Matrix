const User = require("../models/User");
const Notification = require("../models/Notification");

const publicAdvisor = advisor => advisor ? { fullName: advisor.fullName, email: advisor.email } : null;

// @desc    Assign or reassign an advisor to an advising student (Req 14)
// @route   PATCH /api/students/:studentId/advisor   body: { "advisorEmail": "..." }
// @access  Coordinator
// Only assignedAdvisor and advisorHistory change. The student's schedule,
// requests and plans live in other collections and are not touched.
const assignAdvisor = async (req, res) => {
    try {
        const { advisorEmail } = req.body || {};

        if (!advisorEmail || typeof advisorEmail !== "string") {
            return res.status(400).json({ message: "Please provide advisorEmail" });
        }

        const email = advisorEmail.trim().toLowerCase();
        if (!email.endsWith("@guc.edu.eg")) {
            return res.status(400).json({ message: "Advisor email must end in @guc.edu.eg" });
        }

        const advisor = await User.findOne({ email });
        if (!advisor) {
            return res.status(404).json({ message: "Advisor not found" });
        }
        if (advisor.role !== "advisor") {
            return res.status(400).json({ message: "This user is not an advisor" });
        }
        if (!advisor.isInAdvisingSystem) {
            return res.status(400).json({ message: "This advisor is not in the advising system" });
        }
        if (advisor.enrollmentStatus === "inactive") {
            return res.status(400).json({ message: "This advisor's account is inactive" });
        }

        const student = req.student;
        if (student.assignedAdvisor && student.assignedAdvisor.equals(advisor._id)) {
            return res.status(400).json({ message: "This advisor is already assigned to the student" });
        }

        const previousAdvisor = student.assignedAdvisor
            ? await User.findById(student.assignedAdvisor).select("fullName email")
            : null;

        // Resolve the notification display name before changing the student. A
        // lookup failure must not leave an assignment saved while returning 500.
        let studentName = "A student";
        try {
            const studentUser = await User.findById(student.user).select("fullName");
            if (studentUser?.fullName) studentName = studentUser.fullName;
        } catch (error) {
            // The assignment itself remains valid when an optional display-name
            // lookup is unavailable. Use a generic notification name.
            console.error("Advisor assignment display-name lookup failed");
        }

        // Keep the history: close the current entry, then add the new advisor.
        const now = new Date();
        for (const entry of student.advisorHistory) {
            if (!entry.unassignedAt) entry.unassignedAt = now;
        }
        student.advisorHistory.push({ advisor: advisor._id, assignedAt: now });
        student.assignedAdvisor = advisor._id;
        await student.save();

        // Notify the advisors (Req 119). A failed notification does not undo the assignment.
        try {
            const notes = [{
                recipient: advisor._id,
                type: "advisor_assigned",
                title: "New advising student assigned",
                message: `${studentName} (${student.studentId}) has been assigned to you.`,
                relatedEntityType: "Student",
                relatedEntityId: student._id
            }];
            if (previousAdvisor) {
                notes.push({
                    recipient: previousAdvisor._id,
                    type: "advisor_unassigned",
                    title: "Advising student reassigned",
                    message: `${studentName} (${student.studentId}) has been reassigned to another advisor.`,
                    relatedEntityType: "Student",
                    relatedEntityId: student._id
                });
            }
            await Notification.insertMany(notes);
        } catch (error) {
            console.error("Advisor notification could not be created");
        }

        res.status(200).json({
            message: previousAdvisor ? "Advisor reassigned successfully" : "Advisor assigned successfully",
            student: { studentId: student.studentId, fullName: studentName },
            advisor: publicAdvisor(advisor),
            previousAdvisor: publicAdvisor(previousAdvisor)
        });
    } catch (error) {
        res.status(500).json({ message: "Server error" });
    }
};

// @desc    View the name and GUC email of the assigned advisor (Req 15)
// @route   GET /api/students/:studentId/advisor   (students use /api/students/me/advisor)
// @access  The advising student (own only), Advisor, Coordinator
const getAssignedAdvisor = async (req, res) => {
    try {
        const student = req.student;
        const advisor = student.assignedAdvisor
            ? await User.findById(student.assignedAdvisor).select("fullName email")
            : null;

        res.status(200).json({
            studentId: student.studentId,
            advisor: publicAdvisor(advisor),
            message: advisor ? undefined : "No advisor assigned yet"
        });
    } catch (error) {
        res.status(500).json({ message: "Server error", error: error.message });
    }
};

module.exports = { assignAdvisor, getAssignedAdvisor };
