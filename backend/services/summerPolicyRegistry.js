const fs = require('node:fs');
const { validatePolicy, fail } = require('./summerRequestPolicy');
const fields = ['reference', 'goodStandingHours', 'probationHours', 'participation', 'curriculum', 'prerequisites'];
// Institution-controlled deployment configuration, never writable through an API.
// Standard startup selects the explicitly temporary project testing profile.
// The separate institutional registry remains unchanged.
function approvedPolicies() {
    const file = require('./summerConfiguration').policyFile();
    let config;
    try { config = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch { fail(503, 'Approved summer policy configuration is unavailable.'); }
    if (!Array.isArray(config.policies)) fail(503, 'Approved summer policy configuration is invalid.');
    const ids = new Set();
    for (const policy of config.policies) {
        if (typeof policy.id !== 'string' || !policy.id.trim() || ids.has(policy.id)) fail(503, 'Approved summer policy identifiers must be unique.');
        ids.add(policy.id);
        validatePolicy(policy);
    }
    return config.policies.map(policy => ({ id: policy.id, ...Object.fromEntries(fields.map(key => [key, policy[key]])) }));
}
function resolvePolicy(policyId) {
    const policy = approvedPolicies().find(p => p.id === policyId);
    if (!policy) fail(400, 'Select an institution-approved summer policy. Coordinators cannot override academic requirements.');
    return Object.fromEntries(fields.map(key => [key, policy[key]]));
}
function assertApprovedPolicy(policy) {
    if (!approvedPolicies().some(approved => fields.every(key => approved[key] === policy?.[key]))) fail(409, 'This summer policy is not in the institution-approved configuration. Publication is blocked.');
}
module.exports = { approvedPolicies, resolvePolicy, assertApprovedPolicy };
