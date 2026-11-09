const Notification = require('../models/Notification');

// @desc    Get logged in user notifications
// @route   GET /api/notifications
// @access  Private
const getNotifications = async (req, res) => {
    try {
        const notifications = await Notification.find({ recipient: req.user._id })
            .sort({ createdAt: -1 });
        res.status(200).json(notifications);
    } catch (error) {
        res.status(500).json({ message: 'Server error', error: error.message });
    }
};

// @desc    Mark a notification as read
// @route   PUT /api/notifications/:id/read
// @access  Private
const markAsRead = async (req, res) => {
    try {
        const { id } = req.params;

        // Edge case: Invalid ObjectId format causes a 500 Server Crash instead of a 400
        if (!id.match(/^[0-9a-fA-F]{24}$/)) {
            return res.status(400).json({ message: 'Invalid notification ID format' });
        }

        const notification = await Notification.findById(id);

        if (!notification) {
            return res.status(404).json({ message: 'Notification not found' });
        }

        // Make sure user owns notification
        if (notification.recipient.toString() !== req.user._id.toString()) {
            return res.status(403).json({ message: 'Not authorized' });
        }

        notification.isRead = true;
        notification.readAt = Date.now();

        await notification.save();

        res.status(200).json(notification);
    } catch (error) {
        res.status(500).json({ message: 'Server error', error: error.message });
    }
};

// @desc    Run the advising-deadline reminders and swap expiry now (Requirement 121).
//          The same job also runs automatically every hour.
// @route   POST /api/notifications/reminders/run
// @access  Coordinator / Administrator
const runReminders = async (req, res) => {
    try {
        const { runAdvisingDeadlineReminders, expireSwapsForActiveTerms } = require('../services/scheduledJobs');
        // force=true sends today's reminder even outside the 7/3/1-day windows (once per day).
        const reminders = await runAdvisingDeadlineReminders({ force: req.body?.force === true });
        const expiredSwaps = await expireSwapsForActiveTerms();
        res.status(200).json({ message: 'Reminder job completed', ...reminders, expiredSwaps });
    } catch (error) {
        res.status(500).json({ message: 'Reminder job failed', error: error.message });
    }
};

// @desc    Mark all of the logged in user's notifications as read
// @route   PUT /api/notifications/read-all
// @access  Private
const markAllAsRead = async (req, res) => {
    try {
        const result = await Notification.updateMany(
            { recipient: req.user._id, isRead: false },
            { $set: { isRead: true, readAt: new Date() } }
        );
        res.status(200).json({ updated: result.modifiedCount });
    } catch (error) {
        res.status(500).json({ message: 'Server error', error: error.message });
    }
};

module.exports = {
    getNotifications,
    markAsRead,
    markAllAsRead,
    runReminders
};
