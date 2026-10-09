const express = require('express');
const { getAdvisors, addAdvisor, removeAdvisor } = require('../controllers/advisorController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

// Protect all routes
router.use(protect);

// Only coordinators can view or change advising membership.
router.use(authorize('coordinator'));

router.get('/', getAdvisors);
router.post('/add', addAdvisor);
router.post('/remove', removeAdvisor);

module.exports = router;
