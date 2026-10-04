const express = require("express");
const dotenv = require("dotenv");
const path = require("path");

const connectDB = require("./config/db");
const studentRoutes = require("./routes/studentRoutes");

dotenv.config({
    path: path.join(__dirname, ".env")
});

connectDB();

const app = express();

app.use(express.json());

app.get("/", function (req, res) {
    res.send("The Matrix API is running");
});

app.use("/api/students", studentRoutes);

const PORT = process.env.PORT || 5000;

app.listen(PORT, function () {
    console.log("Server running on port " + PORT);
});