const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const {
    createSlotChangeRequest,
    updateSlotChangeRequest
} = require("../controllers/slotChangeController");

router.post("/:studentId", protect, createSlotChangeRequest);
router.patch("/:requestId", protect, updateSlotChangeRequest);

module.exports = router;
