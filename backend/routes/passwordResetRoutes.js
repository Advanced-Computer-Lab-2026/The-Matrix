const express = require('express');
const rateLimit = require('express-rate-limit');
const { forgotPassword, resetPassword, verifyResetOtp } = require('../controllers/passwordResetController');

const router = express.Router();

// Per-IP limits on top of the per-email cooldown/attempt limits
const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { message: 'Too many requests. Try again later.' },
});
const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { message: 'Too many requests. Try again later.' },
});

router.post('/forgot-password', forgotLimiter, forgotPassword);
router.post('/reset-password', resetLimiter, resetPassword);
router.post('/verify-reset-otp', resetLimiter, verifyResetOtp);

module.exports = router;
