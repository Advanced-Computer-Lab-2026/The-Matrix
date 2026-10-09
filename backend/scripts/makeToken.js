// DEVELOPMENT ONLY: creates a login token for a seeded user so endpoints can be
// tested in Postman without logging in. The real login is POST /api/auth/login.
//
// Usage (from the backend folder):
//   node scripts/makeToken.js youssef.ahmed@student.guc.edu.eg
//   node scripts/makeToken.js --list      (shows every user's email and role)
const path = require("path");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });
const User = require("../models/User");

async function main() {
    const arg = process.argv[2];
    if (!arg) throw new Error("Give an email, or --list");
    if (!process.env.JWT_SECRET) throw new Error("Set JWT_SECRET in backend/.env");

    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });

    if (arg === "--list") {
        const users = await User.find().select("email role").sort({ role: 1, email: 1 });
        for (const u of users) console.log(u.role.padEnd(18), u.email);
        return;
    }

    const user = await User.findOne({ email: arg.trim().toLowerCase() });
    if (!user) throw new Error(`No user with email ${arg}`);

    // Same shape as the real login token: user id + a unique token id (jti) used by logout
    const token = jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, { expiresIn: "8h", jwtid: crypto.randomUUID() });
    console.log(`${user.fullName} (${user.role})`);
    console.log("Paste into Postman -> Authorization -> Bearer Token:");
    console.log(token);
}

main()
    .catch(error => { console.error(error.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
