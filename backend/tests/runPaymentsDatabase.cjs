const { spawnSync } = require("node:child_process");
const result = spawnSync(process.execPath, ["--test", require("node:path").join(__dirname, "payments.database.test.js")], {
    env: { ...process.env, MATRIX_PAYMENTS_DB_TEST: "1" }, stdio: "inherit"
});
process.exit(result.status ?? 1);
