const { buildAcademicHistory } = require('../utils/academicHistory');
const { mandatoryCourseState, hasOppositeSemester } = require('./mandatoryCourseCandidates');
const id = value => String(value?._id || value || '');
function fail(status, message) { throw Object.assign(new Error(message), { status }); }
const ACTIVE = ['Requested', 'Confirmed'];
const NEXT = { DRAFT: 'REQUESTS_OPEN', REQUESTS_OPEN: 'REQUESTS_CLOSED', REQUESTS_CLOSED: 'CONFIRMATION_OPEN', CONFIRMATION_OPEN: 'UNDER_REVIEW', UNDER_REVIEW: 'FINALIZED' };
function validatePolicy(p = {}) {
    if (typeof p.reference !== 'string' || !p.reference.trim() || p.reference.length > 1000) fail(400, 'Provide the authoritative summer policy reference.');
    for (const field of ['goodStandingHours', 'probationHours']) {
        if (!Number.isFinite(p[field]) || p[field] <= 0) fail(400, 'Both academic-standing credit limits must be positive finite numbers.');
    }
    if (p.probationHours > p.goodStandingHours) fail(400, 'The probation limit cannot exceed the good-standing limit.');
    if (!['both_student_types', 'advising_only'].includes(p.participation) ||
        !['existing_progression', 'major_requirements'].includes(p.curriculum) ||
        !['completed_only', 'conditional_current'].includes(p.prerequisites)) fail(400, 'Select the predefined summer policy options.');
}
function validateConfiguration(period) {
    validatePolicy(period.policy);
    const dates = ['requestsOpen', 'requestsClose', 'confirmationOpen', 'confirmationClose'].map(k => new Date(period[k]).getTime());
    if (dates.some(n => !Number.isFinite(n)) || !(dates[0] < dates[1] && dates[1] <= dates[2] && dates[2] < dates[3])) fail(400, 'Submission and confirmation windows must be valid and ordered.');
}
function assertWindow(period, kind, now) {
    if (!['requests', 'confirmation'].includes(kind)) fail(409, 'Invalid request window.');
    const request = kind === 'requests';
    if (![period[request ? 'requestsOpen' : 'confirmationOpen'], period[request ? 'requestsClose' : 'confirmationClose']].every(value => value && Number.isFinite(new Date(value).getTime()))) fail(409, 'The request window is not configured.');
    if (period.status !== (request ? 'REQUESTS_OPEN' : 'CONFIRMATION_OPEN') ||
        now < new Date(period[request ? 'requestsOpen' : 'confirmationOpen']) ||
        now >= new Date(period[request ? 'requestsClose' : 'confirmationClose'])) fail(409, `${request ? 'Submission' : 'Confirmation'} is not open.`);
}
function assertTransition(period, next, now) {
    if (NEXT[period.status] !== next) fail(409, 'Invalid summer period transition.');
    validateConfiguration(period);
    if (next === 'REQUESTS_OPEN' && now >= new Date(period.requestsClose)) fail(409, 'The submission deadline has passed.');
    if (next === 'REQUESTS_CLOSED' && now < new Date(period.requestsClose)) fail(409, 'Submissions cannot close before the configured deadline.');
    if (next === 'CONFIRMATION_OPEN' && (now < new Date(period.confirmationOpen) || now >= new Date(period.confirmationClose))) fail(409, 'The confirmation window is not open.');
    if (next === 'UNDER_REVIEW' && now < new Date(period.confirmationClose)) fail(409, 'Confirmation cannot close before its deadline.');
}
function creditLimit(student, policy) {
    if (!['Good Academic Standing', 'Probation'].includes(student.academicStanding)) fail(409, 'Academic standing is unavailable.');
    return student.academicStanding === 'Probation' ? policy.probationHours : policy.goodStandingHours;
}
function eligibility({ student, user, course, records, courses, terms, term, policy, final = false }) {
    const reasons = [], conditions = [];
    if (!user || user.enrollmentStatus !== 'active' || !['normal_student', 'advising_student'].includes(user.role)) reasons.push('An active student account is required.');
    if (policy.participation === 'advising_only' && student.studentType !== 'advising') reasons.push('This period is limited to advising students by its configured policy.');
    if (!course || !term || term.season !== 'Summer') return { eligible: false, conditional: false, reasons: [...reasons, 'Course or Summer term data is unavailable.'], conditions };
    const scoped = records.filter(r => r.course && r.term);
    const history = buildAcademicHistory({ student, records: scoped, courses, terms });
    const state = mandatoryCourseState(records, [], term, student, courses);
    const key = id(course);
    if (state.completed.has(key) || state.uncertainCompletions.has(key)) reasons.push('Completed courses cannot be repeated without authoritative authorization.');
    const majorOK = student.major === 'undeclared' ? ['CSEN', 'DMET'].every(m => course.majors?.includes(m)) : course.majors?.includes(student.major);
    if (!majorOK) reasons.push('Course is outside your major curriculum.');
    if (!Number.isFinite(course.creditHours) || course.creditHours < 0) reasons.push('Course credit hours are unavailable.');
    const remaining = history.remainingCourses.some(c => c.code === course.code) ||
        (course.courseType === 'elective' && history.remainingCourses.some(c => c.kind === 'elective_slot'));
    if (!remaining) reasons.push('Course is not an outstanding academic requirement.');
    if (records.some(r => id(r.course) === key && r.status === 'current')) reasons.push('Course is currently in progress.');
    if (policy.curriculum === 'existing_progression') {
        if (hasOppositeSemester(course, student)) reasons.push('Course does not match your curriculum semester parity.');
        const semester = course.recommendedSemestersByMajor?.[student.major] ?? course.recommendedSemester;
        if (!Number.isInteger(semester) || semester > student.currentSemester) reasons.push('Course is ahead of, or missing from, your curriculum progression.');
    }
    for (const prerequisite of course.prerequisites || []) {
        if (state.completed.has(id(prerequisite))) continue;
        const current = records.some(r => id(r.course) === id(prerequisite) && r.status === 'current' && r.term && new Date(r.term.termEnd) < new Date(term.termStart));
        const label = courses.find(c => id(c) === id(prerequisite))?.code || id(prerequisite);
        if (!final && current && policy.prerequisites === 'conditional_current') conditions.push(`Awaiting a passing result in ${label}.`);
        else reasons.push(`Complete prerequisite ${label} first.`);
    }
    return { eligible: reasons.length === 0, conditional: conditions.length > 0, reasons, conditions };
}
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function validateProposal(raw = {}) {
    const proposal = { sessions: [] };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(400, 'Invalid proposal.');
    if (raw.fee != null && raw.fee !== '') {
        if (typeof raw.fee !== 'number' || !Number.isFinite(raw.fee) || raw.fee < 0 || !/^[A-Z]{3}$/.test(raw.currency || '')) fail(400, 'Provide a nonnegative proposed fee and a three-letter currency.');
        proposal.fee = raw.fee; proposal.currency = raw.currency;
    }
    if (raw.start || raw.end) {
        if ([raw.start, raw.end].some(value => typeof value !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(value))) fail(400, 'Proposed dates require an explicit timezone offset or Z.');
        if (!raw.start || !raw.end || !Number.isFinite(new Date(raw.start).getTime()) || !Number.isFinite(new Date(raw.end).getTime()) || new Date(raw.start) >= new Date(raw.end)) fail(400, 'Proposed start and end dates must be valid and ordered.');
        proposal.start = new Date(raw.start); proposal.end = new Date(raw.end);
    }
    if (!Array.isArray(raw.sessions || [])) fail(400, 'Sessions must be a list.');
    for (const s of raw.sessions || []) {
        if (!DAYS.includes(s.day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.endTime) || s.startTime >= s.endTime) fail(400, 'Each proposed session needs a valid day and time range.');
        proposal.sessions.push({ day: s.day, startTime: s.startTime, endTime: s.endTime });
    }
    return proposal;
}
function conflicts(a, b) {
    if (a?.start && a?.end && b?.start && b?.end && (new Date(a.end) <= new Date(b.start) || new Date(b.end) <= new Date(a.start))) return false;
    return (a?.sessions || []).some(x => (b?.sessions || []).some(y => x.day === y.day && x.startTime < y.endTime && y.startTime < x.endTime));
}
function proposalConditions(proposal) {
    return [!proposal?.sessions?.length && 'Final schedule is unavailable; conflicts may still arise.',
        proposal?.fee == null && 'Final fees are unavailable.', !proposal?.start && 'Final course dates are unavailable.'].filter(Boolean);
}
module.exports = { id, fail, ACTIVE, NEXT, validatePolicy, validateConfiguration, assertWindow, assertTransition, creditLimit, eligibility, validateProposal, conflicts, proposalConditions };
