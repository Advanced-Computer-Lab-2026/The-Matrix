const { creditAllowance } = require("./advisingDraft");
const { bachelorProjectEligibility } = require("./bachelorProjectEligibility");

function advisingSummary(student, catalogue, records, term) {
    let allowance;
    try {
        const { standard, allowed, probation } = creditAllowance(student);
        allowance = { standard, allowed, probation, increaseAllowed: !probation };
    } catch (error) {
        // No allowance is specified for semesters 1–2; do not invent one or hide the rest of the details.
        allowance = { standard: null, allowed: null, probation: Number(student.gpa) >= 3.7,
            increaseAllowed: false, issue: error.message };
    }
    return { allowance, bachelorProjectEligibility: bachelorProjectEligibility(student, catalogue, records, term) };
}

module.exports = { advisingSummary, bachelorProjectEligibility };
