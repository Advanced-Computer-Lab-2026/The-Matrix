// Encrypts OAuth tokens at rest (AES-256-GCM). Calendar passwords are never
// requested or stored; only the provider's revocable OAuth tokens are kept.
const crypto = require("node:crypto");

function key() {
    const secret = process.env.CALENDAR_TOKEN_SECRET || process.env.JWT_SECRET;
    if (!secret) throw Object.assign(new Error("CALENDAR_TOKEN_SECRET or JWT_SECRET must be configured"), { status: 500 });
    return crypto.createHash("sha256").update(`calendar-tokens:${secret}`).digest();
}

function encrypt(plain) {
    if (plain == null || plain === "") return null;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
    const data = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
    return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(":");
}

function decrypt(value) {
    if (!value) return null;
    const [version, iv, tag, data] = String(value).split(":");
    if (version !== "v1" || !iv || !tag || !data) throw Object.assign(new Error("Stored calendar credentials are unreadable; reconnect the calendar"), { status: 409 });
    try {
        const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
        decipher.setAuthTag(Buffer.from(tag, "base64"));
        return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
    } catch {
        throw Object.assign(new Error("Stored calendar credentials are unreadable; reconnect the calendar"), { status: 409 });
    }
}

module.exports = { encrypt, decrypt };
