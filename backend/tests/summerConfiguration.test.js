const test = require('node:test');
const assert = require('node:assert/strict');
const { configureStartup, policyFile } = require('../services/summerConfiguration');
const qa = require('../services/summerQa');
test('standard configuration enables Summer without changing existing job defaults', () => {
    const env = {}; configureStartup(env);
    assert.equal(env.SUMMER_REQUESTS_ENABLED, 'true'); assert.equal(env.SCHEDULED_JOBS_DISABLED, undefined);
    assert.equal(env.SUMMER_QA_CLOCK_ENABLED, undefined);
});
test('explicit Summer disable and existing job configuration are preserved', () => {
    const env = { SUMMER_REQUESTS_ENABLED: 'false', SCHEDULED_JOBS_DISABLED: 'false' }; configureStartup(env);
    assert.equal(env.SUMMER_REQUESTS_ENABLED, 'false'); assert.equal(env.SCHEDULED_JOBS_DISABLED, 'false');
});
test('the standard policy is the approved temporary 10/6 profile', () => {
    const profiles = require('../config/summerTestingPolicies.json').policies;
    assert.equal(profiles.length, 1); assert.equal(profiles[0].goodStandingHours, 10); assert.equal(profiles[0].probationHours, 6);
    assert.match(profiles[0].reference, /TEMPORARY QA ONLY/);
    assert.equal(profiles[0].prerequisites, 'conditional_current'); assert.equal(profiles[0].participation, 'both_student_types');
    assert.deepEqual(require('../config/summerPolicies.json').policies, []);
    if (!process.env.SUMMER_APPROVED_POLICIES_FILE) assert.match(policyFile(), /summerTestingPolicies\.json$/);
});
test('a leftover QA configuration path cannot enable clock controls', () => {
    const previous = { file: process.env.SUMMER_QA_CONFIG_FILE, clock: process.env.SUMMER_QA_CLOCK_ENABLED, node: process.env.NODE_ENV };
    try {
        process.env.SUMMER_QA_CONFIG_FILE = 'must-not-be-read.json'; delete process.env.SUMMER_QA_CLOCK_ENABLED;
        assert.equal(qa.config(), null);
        process.env.SUMMER_QA_CLOCK_ENABLED = 'true'; process.env.NODE_ENV = 'production'; assert.equal(qa.config(), null);
    } finally {
        for (const [key,value] of [['SUMMER_QA_CONFIG_FILE',previous.file],['SUMMER_QA_CLOCK_ENABLED',previous.clock],['NODE_ENV',previous.node]]) {
            if (value === undefined) delete process.env[key]; else process.env[key] = value;
        }
    }
});
test('persisted test audience does not restrict ordinary Summer periods', () => {
    const user = { _id: 'outside', role: 'normal_student' };
    assert.equal(qa.mayAccess({}, user), true);
    assert.equal(qa.mayAccess({ qaAudience: { students: ['selected'], coordinators: ['staff'] } }, user), false);
    assert.deepEqual(qa.recipients({ qaAudience: { students: ['selected'] } }, ['selected','outside']), ['selected']);
});
