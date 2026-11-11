const { createMandatoryRemovalRequest, decideMandatoryRemovalRequest } = require("./mandatoryRemovalController");
const extraHours = require("./extraHoursController");
// Requirement 90: the settlement choice lives with the other settlement actions.
const { chooseExtraHoursSettlement } = require("./extraHoursPaymentController");

module.exports = { createMandatoryRemovalRequest, decideMandatoryRemovalRequest, ...extraHours, chooseExtraHoursSettlement };
