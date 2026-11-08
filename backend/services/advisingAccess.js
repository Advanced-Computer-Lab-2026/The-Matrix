const idOf = value => String(value?._id || value);

function assertCanAdvise(user, student) {
    if (!student || student.studentType !== "advising") {
        throw Object.assign(new Error("An advising student is required"), { status: 403 });
    }
    if (user?.enrollmentStatus === "inactive") {
        throw Object.assign(new Error("This account is inactive"), { status: 403 });
    }
    if (user?.role === "coordinator") return;
    if (user?.role !== "advisor" || user.isInAdvisingSystem !== true ||
        idOf(student.assignedAdvisor) !== idOf(user._id)) {
        throw Object.assign(new Error("Only the student's assigned active advisor or a coordinator can manage this draft"), { status: 403 });
    }
}

module.exports = { assertCanAdvise };
