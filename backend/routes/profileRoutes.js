const express = require("express");
const { protect } = require("../middleware/auth");
const { getMyProfile } = require("../controllers/profileController");

const router = express.Router();

router.get("/me", protect, getMyProfile);

module.exports = router;