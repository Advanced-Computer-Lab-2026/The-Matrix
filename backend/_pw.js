require("dotenv").config({ path: require("path").join(__dirname, ".env") });
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("./models/User");
(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const hash = await bcrypt.hash("Password123!", 12);
  await User.updateOne({ email: "abdullah.reda@student.guc.edu.eg" }, { $set: { password: hash } });
  console.log("ok");
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
