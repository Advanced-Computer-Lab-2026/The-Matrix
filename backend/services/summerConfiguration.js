const path = require('node:path');
const settings = require('../config/summerFeature.json');
function configureStartup(env = process.env) {
    if (env.SUMMER_REQUESTS_ENABLED === undefined) env.SUMMER_REQUESTS_ENABLED = String(settings.enabled === true);
    // Opt-in only. Ordinary startup retains existing jobs and schema initialization.
    if (env.APPLICATION_PROTECTED_TESTING === 'true') {
        const mongoose = require('mongoose');
        mongoose.set('autoCreate', false); mongoose.set('autoIndex', false);
        env.SCHEDULED_JOBS_DISABLED = 'true';
        const email = require.resolve('../utils/sendEmail');
        require.cache[email] = { id: email, filename: email, loaded: true, exports: async () => { throw new Error('External email is disabled in protected testing.'); } };
    }
}
function policyFile() {
    return process.env.SUMMER_APPROVED_POLICIES_FILE || path.resolve(__dirname, '../config', settings.policyFile);
}
module.exports = { configureStartup, policyFile };
