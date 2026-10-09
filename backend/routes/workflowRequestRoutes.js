const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const {
    createMandatoryRemovalRequest,
    decideMandatoryRemovalRequest,
    createExtraHoursRequest,
    decideExtraHoursRequest,
    chooseExtraHoursSettlement
} = require("../controllers/workflowRequestController");

router.post("/mandatory-removals/:studentId", protect, createMandatoryRemovalRequest);
router.patch("/mandatory-removals/request/:requestId", protect, decideMandatoryRemovalRequest);
router.post("/extra-hours/:studentId", protect, createExtraHoursRequest);
router.patch("/extra-hours/request/:requestId", protect, decideExtraHoursRequest);
router.patch("/extra-hours/request/:requestId/settlement", protect, chooseExtraHoursSettlement);

module.exports = router;
