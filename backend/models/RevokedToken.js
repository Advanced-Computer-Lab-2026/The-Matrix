const mongoose = require("mongoose");

const revokedTokenSchema = new mongoose.Schema({
    jti: { type: String, required: true, unique: true },
    // MongoDB deletes the document automatically once this date passes
    expiresAt: { type: Date, required: true, index: { expires: 0 } }
});

module.exports = mongoose.model("RevokedToken", revokedTokenSchema);