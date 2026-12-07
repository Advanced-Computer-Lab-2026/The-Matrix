const service = require('../services/summerRequests');
function endpoint(work) {
    return async (req, res) => {
        try { res.json(await work(req)); }
        catch (error) {
            const status = error.code === 11000 ? 409 : error.name === 'ValidationError' || error.name === 'CastError' ? 400 : error.status || 500;
            if (status >= 500) console.error('Summer request operation failed:', error.message);
            res.status(status).json({ message: status === 500 ? 'Unable to complete the summer request operation.' : error.code === 11000 ? 'A competing change was saved. Reload and try again.' : error.message });
        }
    };
}
exports.periods = endpoint(req => service.periods(req.user));
exports.policies = endpoint(() => ({ policies: require('../services/summerPolicyRegistry').approvedPolicies() }));
exports.me = endpoint(req => service.studentView(req.params.id, req.user));
exports.view = endpoint(req => service.coordinatorView(req.params.id, req.user));
exports.activity = endpoint(req => service.activity(req.params.id, Math.max(1, Math.min(100000, Number.parseInt(req.query.page, 10) || 1)), req.user));
exports.qa = action => endpoint(req => service.qaControl(req.params.id, req.user, action, req.body || {}));
exports.student = action => endpoint(req => {
    if (Object.keys(req.body || {}).some(k => !['enrollmentIntent', 'acknowledgeProposal', 'response', 'order'].includes(k))) {
        throw Object.assign(new Error('Unexpected request fields. Student identity is taken from your session.'), { status: 400 });
    }
    return service.studentAction(req.params.id, req.params.listingId, req.user, action, req.body || {});
});
exports.coordinator = action => endpoint(async req => {
    const result = await service.coordinatorAction(req.params.id, req.user, action, req.body || {}, req.params.listingId);
    if (action === 'deadline') {
        result.notificationStatus = 'queued';
        try { await require('../services/summerNotifications').dispatch(); }
        catch (error) { console.error('Summer deadline notifications remain queued:', error.message); }
    }
    return result;
});
