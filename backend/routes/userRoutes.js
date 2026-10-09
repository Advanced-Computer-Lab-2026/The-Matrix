const express = require("express");
const router = express.Router();
const { setAccountStatus } = require("../controllers/userController");
const { protect, authorize } = require("../middleware/auth");

router.patch("/:id/status", protect, authorize("administrator"), setAccountStatus);

module.exports = router;