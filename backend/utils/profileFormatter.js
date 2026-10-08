const STUDENT_ROLES = ["normal_student", "advising_student"];

const ROLE_LABELS = {
    normal_student: "Student",
    advising_student: "Advising Student",
    advisor: "Advisor",
    coordinator: "Coordinator",
    administrator: "Administrator"
};

const isStudentRole = (role) => STUDENT_ROLES.includes(role);

// Fields every user sees
const buildBaseProfile = (user) => ({
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    roleLabel: ROLE_LABELS[user.role] || user.role
});

// Extra fields for students only (explicit whitelist, never the raw document)
const buildStudentProfile = (student) => ({
    studentId: student.studentId,
    studentType: student.studentType,
    major: student.major,
    currentSemester: student.currentSemester,
    academicStanding: student.academicStanding,
    assignedAdvisor: student.assignedAdvisor
        ? {
              fullName: student.assignedAdvisor.fullName,
              email: student.assignedAdvisor.email
          }
        : null,
    scheduleStatus: student.workflowStatus
});

module.exports = {
    isStudentRole,
    buildBaseProfile,
    buildStudentProfile
};