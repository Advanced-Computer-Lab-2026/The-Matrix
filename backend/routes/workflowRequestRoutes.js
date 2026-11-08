const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const { loadAccessibleStudent } = require("../middleware/studentAccess");
const { listMandatoryRemovalRequests, getMandatoryRemovalRequest } = require("../controllers/mandatoryRemovalController");
const {
    createMandatoryRemovalRequest,
    decideMandatoryRemovalRequest,
    createExtraHoursRequest,
    extraHoursContext,
    decideExtraHoursRequest,
    listExtraHoursRequests,
    getExtraHoursRequest,
    withdrawExtraHoursRequest,
    chooseExtraHoursSettlement
} = require("../controllers/workflowRequestController");

// Student selectors accept university IDs or MongoDB IDs via loadAccessibleStudent.
router.get("/mandatory-removals", protect, listMandatoryRemovalRequests);
router.get("/mandatory-removals/request/:requestId", protect, getMandatoryRemovalRequest);
router.post("/mandatory-removals/:studentId", protect, loadAccessibleStudent, createMandatoryRemovalRequest);
router.patch("/mandatory-removals/request/:requestId", protect, decideMandatoryRemovalRequest);
router.get("/extra-hours", protect, listExtraHoursRequests);
router.get("/extra-hours/request/:requestId", protect, getExtraHoursRequest);
router.get("/extra-hours/:studentId/context", protect, loadAccessibleStudent, extraHoursContext);
router.post("/extra-hours/:studentId", protect, loadAccessibleStudent, createExtraHoursRequest);
router.patch("/extra-hours/request/:requestId", protect, decideExtraHoursRequest);
router.patch("/extra-hours/request/:requestId/withdraw", protect, withdrawExtraHoursRequest);
router.patch("/extra-hours/request/:requestId/settlement", protect, chooseExtraHoursSettlement);

module.exports = router;
