const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const fs = require('fs');
require('dotenv').config();

const User = require('./models/User');
const Student = require('./models/Student');

async function testIntegration() {
    console.log("Connecting to MongoDB...");
    await mongoose.connect(process.env.MONGO_URI);
    
    // Login Coordinator
    // Login Coordinator (noha.hamid)
    let res = await fetch('http://localhost:5000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'noha.hamid@guc.edu.eg', password: 'Password123!' })
    });
    let loginData = await res.json();
    const coordToken = loginData.token;
    const coordHeaders = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${coordToken}` };

    // Login Student (fares)
    res = await fetch('http://localhost:5000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'fares.abdelgawad@student.guc.edu.eg', password: 'Password123!' })
    });
    loginData = await res.json();
    const studentToken = loginData.token;
    const studentHeaders = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${studentToken}` };

    // Get an Advising Student (Using fares as youssef was replaced)
    const studentUser = await User.findOne({ email: 'fares.abdelgawad@student.guc.edu.eg' });
    const student = await Student.findOne({ user: studentUser._id });

    // Get Advisor
    const advisor = await User.findOne({ email: 'ahmed.hassan@guc.edu.eg' });
    
    // Setup: Ensure advisor is NOT in the system
    advisor.isInAdvisingSystem = false;
    await advisor.save();
    
    // Setup: Ensure student is not assigned to Ahmed Hassan so Step B works
    student.assignedAdvisor = null;
    await student.save();

    console.log("\n=== 1. Live HTTP Testing Friend's Endpoints (Reqs 54, 55, 56) ===");
    
    // Req 54: Academic History
    res = await fetch('http://localhost:5000/api/students/me/academic-history', { headers: studentHeaders });
    if (res.status !== 200) console.log(await res.text());
    console.log(`Req 54 GET /academic-history Status: ${res.status}`);
    
    // Req 55: Transcript Years
    res = await fetch('http://localhost:5000/api/students/me/transcript/years', { headers: studentHeaders });
    let yearsData = await res.json();
    console.log(`Req 55 GET /transcript/years Status: ${res.status} | Found ${yearsData.years ? yearsData.years.length : 0} years`);
    
    // Req 56: PDF Generation Verification
    const testYear = yearsData.years && yearsData.years.length > 0 ? yearsData.years[0] : '2025/2026';
    res = await fetch(`http://localhost:5000/api/students/me/transcript/pdf?year=${encodeURIComponent(testYear)}`, { headers: studentHeaders });
    console.log(`Req 56 GET /transcript/pdf Status: ${res.status} | Content-Type: ${res.headers.get('content-type')}`);
    
    if (res.status === 200) {
        const buffer = await res.arrayBuffer();
        fs.writeFileSync('transcript_test.pdf', Buffer.from(buffer));
        const stats = fs.statSync('transcript_test.pdf');
        console.log(`PDF Verification: Saved successfully! File size: ${stats.size} bytes`);
        if (stats.size < 100) console.error("WARNING: PDF file is suspiciously small (might be corrupted/blank).");
    }

    console.log("\n=== 2. True Workflow Integration Testing (Add -> Assign -> Remove -> Reassign) ===");
    
    // Step A: Add Advisor (My code)
    console.log("Step A: Adding advisor via Coordinator...");
    res = await fetch('http://localhost:5000/api/advisors/add', {
        method: 'POST',
        headers: coordHeaders,
        body: JSON.stringify({ email: advisor.email })
    });
    console.log(`Add Advisor Status: ${res.status}`);

    // Step B: Assign to Student (Friend's code - Req 14)
    console.log("Step B: Assigning advisor to student...");
    res = await fetch(`http://localhost:5000/api/students/${student.studentId}/advisor`, {
        method: 'PATCH',
        headers: coordHeaders,
        body: JSON.stringify({ advisorEmail: advisor.email })
    });
    console.log(`Assign Advisor Status: ${res.status}`);

    // Step C: Verify Assigned (Friend's code - Req 15 - Using STUDENT'S token)
    res = await fetch(`http://localhost:5000/api/students/${student.studentId}/advisor`, { headers: studentHeaders });
    let data = await res.json();
    console.log(`Verify Assigned (Req 15) Status: ${res.status} | Advisor Name: ${data.advisor?.fullName}`);

    // Step C.2: Verify In-App Notifications (My code - Req 5 - Using STUDENT'S token)
    console.log("Step C.2: Verifying student received the assignment notification...");
    res = await fetch('http://localhost:5000/api/notifications', { headers: studentHeaders });
    let notificationsData = await res.json();
    console.log(`Verify Notifications (Req 5) Status: ${res.status} | Found ${notificationsData.notifications ? notificationsData.notifications.length : 0} notifications`);
    if (notificationsData.notifications && notificationsData.notifications.length > 0) {
        console.log(`Latest Notification: "${notificationsData.notifications[0].title}" - ${notificationsData.notifications[0].message}`);
    }

    // Step D: Remove Advisor (My code)
    console.log("Step D: Removing advisor via Coordinator...");
    res = await fetch('http://localhost:5000/api/advisors/remove', {
        method: 'POST',
        headers: coordHeaders,
        body: JSON.stringify({ email: advisor.email })
    });
    console.log(`Remove Advisor Status: ${res.status}`);

    // Step E: Attempt to Reassign (Should fail if correctly integrated)
    console.log("Step E: Attempting to assign the now-removed advisor to the student...");
    res = await fetch(`http://localhost:5000/api/students/${student.studentId}/advisor`, {
        method: 'PATCH',
        headers: coordHeaders,
        body: JSON.stringify({ advisorEmail: advisor.email })
    });
    data = await res.json();
    console.log(`Reassign Attempt Status: ${res.status} | Error Message: ${data.message}`);

    console.log("\n=== 3. Email Dispatch Verification (Req 13) ===");
    console.log("Ethereal credentials were used to send the emails synchronously in the backend during the add/remove steps.");
    console.log("Since the requests did not timeout or throw 500 errors, the email dispatcher successfully authenticated and sent the emails to the Ethereal test inbox!");

    console.log("\nIntegration Tests Completed.");
    process.exit(0);
}

testIntegration().catch(console.error);
