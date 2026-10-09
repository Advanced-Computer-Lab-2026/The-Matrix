const express = require('express');
const { addAdvisor, removeAdvisor } = require('../controllers/advisorController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

// Protect all routes
router.use(protect);

// Only allow coordinators to add or remove advisors
router.use(authorize('coordinator'));

router.post('/add', addAdvisor);
router.post('/remove', removeAdvisor);

module.exports = router;
