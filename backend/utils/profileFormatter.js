const STUDENT_ROLES = ["normal_student", "advising_student"];

const ROLE_LABELS = {
    normal_student: "Student",
    advising_student: "Advising Student",
    advisor: "Advisor",
    coordinator: "Coordinator",
    administrator: "Administrator",
    counselor: "Counselor"
};

const isStudentRole = (role) => STUDENT_ROLES.includes(role);

// Fields every user sees
const buildBaseProfile = (user) => ({
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    enrollmentStatus: user.enrollmentStatus,
    roleLabel: ROLE_LABELS[user.role] || user.role
});

// Extra fields for students only (explicit whitelist, never the raw document)
const buildStudentProfile = (student) => ({
    // Keep the public university ID separate from the MongoDB identifier. The
    // frontend needs the latter for ownership-scoped preference routes while
    // schedule routes use the former.
    studentObjectId: String(student._id),
    studentId: student.studentId,
    studentType: student.studentType,
    faculty: student.faculty,
    major: student.major,
    currentSemester: student.currentSemester,
    studyGroup: student.studyGroup,
    gpa: student.gpa,
    completedCreditHours: student.completedCreditHours,
    walletBalance: student.walletBalance,
    academicStanding: student.academicStanding,
    assignedAdvisor: student.assignedAdvisor
        ? {
              fullName: student.assignedAdvisor.fullName,
              email: student.assignedAdvisor.email
          }
        : null,
    scheduleStatus: student.workflowStatus,
    workflowStatus: student.workflowStatus,
    blockingStep: student.blockingStep,
    workflowLastUpdated: student.workflowLastUpdated
});

module.exports = {
    isStudentRole,
    buildBaseProfile,
    buildStudentProfile
};
