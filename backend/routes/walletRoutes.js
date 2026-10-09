const express = require("express");
const requireAuth = require("../middleware/authMiddleware");
const { getMyWallet } = require("../controllers/walletController");

const router = express.Router();

router.get("/me", requireAuth, getMyWallet);

module.exports = router;
