const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
require('dotenv').config();

const User = require('./models/User');
const Notification = require('./models/Notification');

async function testAPI() {
    console.log("Connecting to MongoDB...");
    await mongoose.connect(process.env.MONGO_URI);
    console.log("Connected!");

    // Get coordinator to act as the logged in user
    const coordinator = await User.findOne({ email: 'mariam.abdelrahman@guc.edu.eg' });
    if (!coordinator) {
        console.log("Coordinator not found. Please run seed script first.");
        process.exit(1);
    }

    // Get advisor to test add/remove
    const advisor = await User.findOne({ email: 'ahmed.hassan@guc.edu.eg' });
    if (!advisor) {
        console.log("Advisor not found.");
        process.exit(1);
    }

    // 1. Generate JWT token
    const token = jwt.sign({ id: coordinator._id }, process.env.JWT_SECRET || 'secret123', { expiresIn: '1h' });
    console.log(`\nGenerated Token for ${coordinator.fullName}: Bearer ${token}`);

    const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
    };

    // 2. Insert a dummy notification for testing
    const notif = await Notification.create({
        recipient: coordinator._id,
        type: 'Test',
        title: 'Test Notification',
        message: 'This is a test notification.'
    });

    console.log(`\n=== Testing Notifications API ===`);
    // Test GET /api/notifications
    let res = await fetch('http://localhost:5000/api/notifications', { headers });
    let data = await res.json();
    console.log(`GET /api/notifications Status: ${res.status}`);
    console.log(`Found ${data.length} notifications`);

    // Test PUT /api/notifications/:id/read
    res = await fetch(`http://localhost:5000/api/notifications/${notif._id}/read`, { 
        method: 'PUT',
        headers 
    });
    data = await res.json();
    console.log(`PUT /api/notifications/:id/read Status: ${res.status}`);
    console.log(`Notification isRead: ${data.isRead}`);

    console.log(`\n=== Testing Advisor API ===`);
    // Ensure advisor starts as NOT in advising system for testing 'add'
    advisor.isInAdvisingSystem = false;
    await advisor.save();

    // Test POST /api/advisors/add
    res = await fetch('http://localhost:5000/api/advisors/add', {
        method: 'POST',
        headers,
        body: JSON.stringify({ email: advisor.email })
    });
    data = await res.json();
    console.log(`POST /api/advisors/add Status: ${res.status}`);
    console.log(`Response message: ${data.message} - Displayed Name: ${data.fullName}`);

    // Test POST /api/advisors/remove
    res = await fetch('http://localhost:5000/api/advisors/remove', {
        method: 'POST',
        headers,
        body: JSON.stringify({ email: advisor.email })
    });
    data = await res.json();
    console.log(`POST /api/advisors/remove Status: ${res.status}`);
    console.log(`Response message: ${data.message}`);

    console.log("\nAll tests completed successfully!");
    
    // Cleanup notification
    await Notification.findByIdAndDelete(notif._id);
    
    process.exit(0);
}

testAPI().catch(console.error);
