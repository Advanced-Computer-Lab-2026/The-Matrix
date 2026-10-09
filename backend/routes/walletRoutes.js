const express = require("express");
const { protect } = require("../middleware/auth");
const { getMyWallet } = require("../controllers/walletController");

const router = express.Router();

router.get("/me", protect, getMyWallet);

module.exports = router;