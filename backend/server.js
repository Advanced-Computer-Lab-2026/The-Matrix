const express = require("express");
const dotenv = require("dotenv");
const connectDB = require("./config/db");
const path = require("path");
dotenv.config({
    path: path.join(__dirname, ".env")
});
require('./services/summerConfiguration').configureStartup();
const scheduleTemplateRoutes = require("./routes/scheduleTemplateRoutes");
const offeringManagementRoutes = require("./routes/offeringManagementRoutes");
const courseOfferingRoutes = require("./routes/courseOfferingRoutes");
const termRoutes = require("./routes/termRoutes");
const courseRoutes = require("./routes/courseRoutes");
const studentRoutes = require("./routes/studentRoutes");
const passwordResetRoutes = require("./routes/passwordResetRoutes");
const studentScheduleRoutes = require("./routes/studentScheduleRoutes");
const courseImportRoutes = require("./routes/courseImportRoutes");
const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");


const schedulingPreferenceRoutes = require("./routes/schedulingPreferenceRoutes");

connectDB().then(() => require('./services/appointmentJobs').startAppointmentJobs());
// Hourly background jobs: advising-deadline reminders (Req 121) and swap expiry.
require("./services/scheduledJobs").startScheduledJobs();

const app = express();

app.use(express.json());
// Explicit activation only; importing disabled feature must not initialize its collections.
if (process.env.SUMMER_REQUESTS_ENABLED === 'true') {
    require('./services/summerLifecycle').startSummerLifecycle();
    app.use('/api/summer-requests', require('./routes/summerRequestRoutes'));
}
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/student-schedules", studentScheduleRoutes);
app.use("/api/swaps", require("./routes/swapRoutes"));
app.use("/api/slot-change-requests", require("./routes/slotChangeRoutes"));
app.use("/api/graduation-plans", require("./routes/graduationPlanRoutes"));
app.use("/api/academic-advisor", require("./routes/academicAdvisorRoutes"));
app.use("/api/exit-exams", require("./routes/exitExamRoutes"));
app.use("/api/schedule-activities", require("./routes/scheduleActivityRoutes"));
app.use("/api/workflow-requests", require("./routes/workflowRequestRoutes"));
app.use("/api/course-offerings", courseOfferingRoutes);
app.use("/api/profile", require("./routes/profileRoutes"));
app.use("/api/wallet", require("./routes/walletRoutes"));
// Requirements 90-94, 97: extra-hours settlement, receipts and payment history.
app.use("/api/payments", require("./routes/paymentRoutes"));
// Built-in sandbox payment gateway pages (used when no Stripe test key is set).
app.use("/api/sandbox-gateway", require("./routes/sandboxGatewayRoutes"));
// Requirement 116: Google Calendar connection and schedule synchronization.
app.use("/api/calendar", require("./routes/calendarRoutes"));
app.use("/api/personal-calendar", require("./routes/personalCalendarRoutes"));
// Student jobs: Junior TA positions and event ushers.
app.use("/api/jobs", require("./routes/jobRoutes"));
app.use("/api/events", require("./routes/eventRoutes"));
app.use("/api/advising-appointments", require("./routes/appointmentRoutes"));
app.use( "/api/course-offerings", offeringManagementRoutes);

app.use("/api/terms", termRoutes);
// 2. Tell the app to use the course routes for any requests to /api/courses
app.use("/api/courses", courseRoutes);
app.use("/api/schedule-templates", scheduleTemplateRoutes);
app.use("/api/courses/import", courseImportRoutes);
app.use("/api/auth", passwordResetRoutes);

// Routes
app.use('/api/notifications', require('./routes/notificationRoutes'));
app.use('/api/advisors', require('./routes/advisorRoutes'));
app.use('/api/students', require('./routes/academicRoutes')); // Area 9
// Sprint 3 extra feature: Back on Track (advisor support for struggling students)
app.use('/api/back-on-track', require('./routes/backOnTrackRoutes'));

app.get("/", function (req, res) {
    res.send("The Matrix API is running");
});

app.use("/api/students", studentRoutes);
app.use("/api/students", schedulingPreferenceRoutes);
const PORT = process.env.PORT || 5001;


app.listen(PORT, function () {
    console.log("Server running on port " + PORT);
});
