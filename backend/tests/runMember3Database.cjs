const { spawnSync } = require("node:child_process");
const path = require("node:path");
const result = spawnSync(process.execPath, ["--test",
    path.join(__dirname, "offeringDuplication.database.test.js"),
    path.join(__dirname, "advisingSummary.database.test.js")], {
    env: { ...process.env, MATRIX_OFFERING_COPY_DB_TEST: "1", MATRIX_ADVISING_SUMMARY_DB_TEST: "1" },
    stdio: "inherit", windowsHide: true
});
process.exit(result.status ?? 1);
