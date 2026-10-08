const express = require("express");
const requireAuth = require("../middleware/authMiddleware");
const { getMyProfile } = require("../controllers/profileController");

const router = express.Router();

router.get("/me", requireAuth, getMyProfile);

module.exports = router;