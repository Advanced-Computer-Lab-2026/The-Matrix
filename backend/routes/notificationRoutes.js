const express = require('express');
const { getNotifications, markAsRead, markAllAsRead, runReminders } = require('../controllers/notificationController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

router.route('/')
    .get(getNotifications);

router.route('/read-all')
    .put(markAllAsRead);

router.post('/reminders/run', authorize('coordinator', 'administrator'), runReminders);

router.route('/:id/read')
    .put(markAsRead);

module.exports = router;
