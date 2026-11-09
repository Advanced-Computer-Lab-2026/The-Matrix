const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
    createSlotChangeRequest,
    listSlotChangeRequests,
    getSlotChangeRequest,
    withdrawSlotChangeRequest,
    updateSlotChangeRequest
} = require("../controllers/slotChangeController");

router.get("/", protect, authorize("advising_student", "advisor", "coordinator"), listSlotChangeRequests);
router.get("/my", protect, authorize("advising_student", "advisor", "coordinator"), listSlotChangeRequests);
router.get("/student/:studentId", protect, authorize("advising_student", "advisor", "coordinator"), listSlotChangeRequests);
router.get("/request/:requestId", protect, authorize("advising_student", "advisor", "coordinator"), getSlotChangeRequest);
router.get("/:requestId/comparison", protect, authorize("advising_student", "advisor", "coordinator"), getSlotChangeRequest);
router.get("/:requestId/alternatives", protect, authorize("advising_student", "advisor", "coordinator"), getSlotChangeRequest);
router.get("/:requestId", protect, authorize("advising_student", "advisor", "coordinator"), getSlotChangeRequest);

router.post("/", protect, authorize("advising_student"), createSlotChangeRequest);
router.post("/:studentId", protect, authorize("advising_student"), createSlotChangeRequest);

router.patch("/request/:requestId/withdraw", protect, authorize("advising_student"), withdrawSlotChangeRequest);
router.patch("/:requestId/withdraw", protect, authorize("advising_student"), withdrawSlotChangeRequest);
router.delete("/:requestId", protect, authorize("advising_student"), withdrawSlotChangeRequest);

router.patch("/request/:requestId", protect, authorize("advisor", "coordinator"), updateSlotChangeRequest);
router.patch("/:requestId", protect, authorize("advisor", "coordinator"), updateSlotChangeRequest);

module.exports = router;
