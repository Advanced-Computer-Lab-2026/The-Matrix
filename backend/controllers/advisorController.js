const User = require('../models/User');
const sendEmail = require('../utils/sendEmail');

// @desc    Add an advisor to the advising system
// @route   POST /api/advisors/add
// @access  Private/Coordinator
const addAdvisor = async (req, res) => {
    try {
        const { email } = req.body;
        
        if (!email || typeof email !== 'string') {
            return res.status(400).json({ message: 'Please provide a valid email string' });
        }

        if (!email.toLowerCase().endsWith('@guc.edu.eg')) {
            return res.status(400).json({ message: 'Email must be a valid GUC email ending in @guc.edu.eg' });
        }

        // Edge case: Protect against trailing spaces or weird capitalization before DB query
        const safeEmail = email.trim().toLowerCase();
        const user = await User.findOne({ email: safeEmail });

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        if (user.role !== 'advisor') {
            return res.status(400).json({ message: 'User is not an advisor' });
        }

        if (user.isInAdvisingSystem) {
            return res.status(400).json({ message: 'Advisor is already in the advising system' });
        }

        user.isInAdvisingSystem = true;
        await user.save();

        // Send email (Req 13)
        try {
            await sendEmail({
                email: user.email,
                subject: 'Added to Advising System',
                message: `Hello ${user.fullName},\n\nYou have been added to the GUC Advising System.`
            });
        } catch (error) {
            console.error('Email could not be sent', error);
        }

        res.status(200).json({
            message: 'Advisor added successfully',
            fullName: user.fullName
        });

    } catch (error) {
        res.status(500).json({ message: 'Server error', error: error.message });
    }
};

// @desc    Remove an advisor from the advising system
// @route   POST /api/advisors/remove
// @access  Private/Coordinator
const removeAdvisor = async (req, res) => {
    try {
        const { email } = req.body;
        
        if (!email || typeof email !== 'string') {
            return res.status(400).json({ message: 'Please provide a valid email string' });
        }

        if (!email.toLowerCase().endsWith('@guc.edu.eg')) {
            return res.status(400).json({ message: 'Email must be a valid GUC email ending in @guc.edu.eg' });
        }

        // Edge case: Protect against trailing spaces or weird capitalization before DB query
        const safeEmail = email.trim().toLowerCase();
        const user = await User.findOne({ email: safeEmail });

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        if (user.role !== 'advisor') {
            return res.status(400).json({ message: 'User is not an advisor' });
        }

        if (!user.isInAdvisingSystem) {
            return res.status(400).json({ message: 'Advisor is not in the advising system' });
        }

        user.isInAdvisingSystem = false;
        await user.save();

        // Send email (Req 13)
        try {
            await sendEmail({
                email: user.email,
                subject: 'Removed from Advising System',
                message: `Hello ${user.fullName},\n\nYou have been removed from the GUC Advising System.`
            });
        } catch (error) {
            console.error('Email could not be sent', error);
        }

        res.status(200).json({
            message: 'Advisor removed successfully',
            fullName: user.fullName
        });

    } catch (error) {
        res.status(500).json({ message: 'Server error', error: error.message });
    }
};

module.exports = {
    addAdvisor,
    removeAdvisor
};
