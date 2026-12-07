const P = require('./summerRequestPolicy');
function deadlineUpdate(period, deadline, now, academicYear) {
    const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Africa/Cairo', year: 'numeric' }).format(now));
    if (Number(String(academicYear || '').match(/^(\d{4})/)?.[1]) < year || !/^\d{4}/.test(String(academicYear || ''))) P.fail(409, 'Only current or future academic year petition deadlines can be edited.');
    if (!['REQUESTS_OPEN', 'REQUESTS_CLOSED'].includes(period.status)) P.fail(409, 'Only an open or closed petition deadline can be edited.');
    if (!(new Date(deadline) > now)) P.fail(400, 'Choose a deadline in the future.');
    if (!(new Date(deadline) > new Date(period.requestsOpen))) P.fail(400, 'The deadline must be after the petition opens.');
    P.validatePolicy(period.policy);
    return { requestsClose: deadline, status: 'REQUESTS_OPEN' };
}
module.exports = { deadlineUpdate };
