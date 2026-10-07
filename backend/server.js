const express = require("express");
const dotenv = require("dotenv");
const connectDB = require("./config/db");

const path = require("path");
const scheduleTemplateRoutes = require("./routes/scheduleTemplateRoutes");

dotenv.config({
    path: path.join(__dirname, ".env")
});

connectDB();

const app = express();

app.use(express.json());
app.use("/api/schedule-templates", scheduleTemplateRoutes);

app.get("/", function (req, res) {
    res.send("The Matrix API is running");
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, function () {
    console.log("Server running on port " + PORT);
});