function deadlineFor(term, kind) {
    if (!term || !["advising", "swap"].includes(kind)) {
        const error = new Error("Invalid academic deadline configuration");
        error.status = 409;
        throw error;
    }

    const value = term[kind === "advising" ? "advisingDeadline" : "swapDeadline"];
    const deadline = value instanceof Date ? value : new Date(value);
    if (!value || Number.isNaN(deadline.getTime())) {
        const error = new Error("Academic term deadline is not configured");
        error.status = 409;
        throw error;
    }
    return deadline;
}

function assertBeforeDeadline(term, kind, now = new Date()) {
    const deadline = deadlineFor(term, kind);
    if (now >= deadline) {
        const error = new Error(
            kind === "advising"
                ? "The advising deadline has passed"
                : "The schedule-swap deadline has passed"
        );
        error.status = 403;
        throw error;
    }
    return deadline;
}

module.exports = { deadlineFor, assertBeforeDeadline };
