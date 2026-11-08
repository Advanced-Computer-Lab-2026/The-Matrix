const { createMandatoryRemovalRequest, decideMandatoryRemovalRequest } = require("./mandatoryRemovalController");
const extraHours = require("./extraHoursController");

module.exports = { createMandatoryRemovalRequest, decideMandatoryRemovalRequest, ...extraHours };
