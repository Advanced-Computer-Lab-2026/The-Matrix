const { spawnSync } = require("node:child_process");
const result = spawnSync(process.execPath, ["--test", require("node:path").join(__dirname, "backOnTrack.database.test.js")], {
    env: { ...process.env, MATRIX_BOT_DB_TEST: "1", NODE_ENV: "test" }, stdio: "inherit"
});
process.exit(result.status ?? 1);
