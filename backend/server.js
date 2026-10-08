const express = require("express");
const dotenv = require("dotenv");
const connectDB = require("./config/db");

const path = require("path");

dotenv.config({
    path: path.join(__dirname, ".env")
});

connectDB();

const app = express();

app.use(express.json());

// Routes
app.use('/api/notifications', require('./routes/notificationRoutes'));
app.use('/api/advisors', require('./routes/advisorRoutes'));
app.use('/api/students', require('./routes/academicRoutes')); // Area 9

app.get("/", function (req, res) {
    res.send("The Matrix API is running");
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, function () {
    console.log("Server running on port " + PORT);
});