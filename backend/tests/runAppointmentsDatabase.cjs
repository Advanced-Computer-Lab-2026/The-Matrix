const { spawnSync } = require('node:child_process');
const result = spawnSync(process.execPath, ['--test', require('node:path').join(__dirname, 'appointments.database.test.js')], {
    env: { ...process.env, MATRIX_APPOINTMENTS_DB_TEST: '1' }, stdio: 'inherit', windowsHide: true,
});
process.exit(result.status ?? 1);
