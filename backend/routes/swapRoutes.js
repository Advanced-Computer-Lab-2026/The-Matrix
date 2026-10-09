const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const { updateSwapStatus } = require("../controllers/swapController");

router.patch("/:swapId", protect, updateSwapStatus);

module.exports = router;
