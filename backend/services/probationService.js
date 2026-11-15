const Student = require("../models/Student");
const User = require("../models/User");
const { sendEmail } = require("../utils/email"); // adjust if your project uses a different email utility

async function checkAndSendProbationWarnings() {
    try {
        // Find advising students who have been on probation for 2 consecutive semesters
        // (Assuming a field like consecutiveProbationSemesters or semesterStanding)
        const students = await Student.find({
            studentType: "advising",
            academicStanding: "probation",
            consecutiveProbationSemesters: { $gte: 2 },
            probationWarningSent: { $ne: true }
        }).populate("user", "email fullName");

        for (const student of students) {
            if (!student.user?.email) continue;

            const subject = "Urgent: Academic Probation Warning";
            const html = `
                <p>Dear ${student.user.fullName},</p>
                <p>This is an official warning from the university regarding your academic standing.</p>
                <p>You have remained on academic probation for <strong>two consecutive semesters</strong>. If you do not clear probation in the following semester, you may be subject to termination from the university.</p>
                <p>Please consult your assigned academic advisor immediately.</p>
                <p>Best regards,<br>GUC Administration</p>
            `;

            await sendEmail({ to: student.user.email, subject, html });

            // Mark warning as sent so it's not duplicated
            student.probationWarningSent = true;
            await student.save();
        }
    } catch (error) {
        console.error("Probation warning job error:", error);
    }
}

module.exports = { checkAndSendProbationWarnings };