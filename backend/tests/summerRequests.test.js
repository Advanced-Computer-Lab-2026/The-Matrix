const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../services/summerRequestPolicy');
const term = { _id: 'summer', academicYear: '2090/2091', season: 'Summer', termStart: new Date('2091-07-01Z'), termEnd: new Date('2091-09-01Z') };
const past = { _id: 'past', academicYear: '2090/2091', season: 'Spring', termStart: new Date('2091-02-01Z'), termEnd: new Date('2091-06-01Z') };
const course = { _id: 'c', code: 'TEST101', name: 'Test', creditHours: 3, courseType: 'core', majors: ['CSEN'], recommendedSemester: 3, offeringSeasons: ['Summer'], prerequisites: [] };
const student = { major: 'CSEN', currentSemester: 3, academicStanding: 'Good Academic Standing', studentType: 'normal' };
const user = { enrollmentStatus: 'active', role: 'normal_student' };
const policy = { reference: 'Synthetic test policy', goodStandingHours: 5, probationHours: 3, participation: 'both_student_types', curriculum: 'major_requirements', prerequisites: 'completed_only' };
const period = () => ({ status: 'REQUESTS_OPEN', policy: { ...policy }, requestsOpen: new Date('2091-06-01Z'), requestsClose: new Date('2091-06-10Z'), confirmationOpen: new Date('2091-06-11Z'), confirmationClose: new Date('2091-06-20Z') });
const check = extra => P.eligibility({ student, user, course, records: [], courses: [course], terms: [past, term], term, policy, ...extra });
test('eligible remaining major course is eligible', () => assert.equal(check().eligible, true));
test('inactive account is ineligible', () => assert.equal(check({ user: { ...user, enrollmentStatus: 'inactive' } }).eligible, false));
test('wrong major is ineligible', () => assert.equal(check({ student: { ...student, major: 'DMET' } }).eligible, false));
test('completed courses cannot be repeated', () => assert.equal(check({ records: [{ course, term: past, status: 'completed', attemptNumber: 1, assessmentPeriod: 'Regular' }] }).eligible, false));
test('missing prerequisites are rejected', () => assert.equal(check({ course: { ...course, prerequisites: ['p'] } }).eligible, false));
test('failed courses remain eligible', () => assert.equal(check({ records: [{ course, term: past, status: 'failed', attemptNumber: 1, assessmentPeriod: 'Regular' }] }).eligible, true));
test('explicit coordinator authorization permits catalog courses without a Summer season tag', () => assert.equal(check({ course: { ...course, offeringSeasons: ['Winter'] } }).eligible, true));
test('conditional prerequisite becomes invalid at final revalidation', () => {
    const extra = { course: { ...course, prerequisites: ['p'] }, records: [{ course: { ...course, _id: 'p', code: 'PRE' }, term: past, status: 'current', attemptNumber: 1 }], policy: { ...policy, prerequisites: 'conditional_current' } };
    assert.equal(check(extra).conditional, true); assert.equal(check(extra).eligible, true);
    assert.equal(check({ ...extra, final: true }).eligible, false);
});
test('existing progression policy retains parity restrictions', () => assert.equal(check({ student: { ...student, currentSemester: 4 }, policy: { ...policy, curriculum: 'existing_progression' } }).eligible, false));
test('participation configuration is enforced', () => assert.equal(check({ policy: { ...policy, participation: 'advising_only' } }).eligible, false));
test('publication requires explicit limits and a policy reference', () => {
    assert.doesNotThrow(() => P.validateConfiguration(period()));
    for (const key of ['reference', 'goodStandingHours', 'probationHours', 'participation', 'curriculum', 'prerequisites']) {
        const p = period(); delete p.policy[key]; assert.throws(() => P.validateConfiguration(p));
    }
});
test('unrecognized options and invalid limits are rejected', () => {
    for (const value of [0, -1, Infinity, NaN, '6']) assert.throws(() => P.validateConfiguration({ ...period(), policy: { ...policy, goodStandingHours: value } }));
    assert.throws(() => P.validateConfiguration({ ...period(), policy: { ...policy, probationHours: 10 } }));
});
test('request window is inclusive at opening and exclusive at close', () => {
    const p = period(); assert.throws(() => P.assertWindow(p, 'requests', new Date('2091-05-31Z')));
    assert.doesNotThrow(() => P.assertWindow(p, 'requests', p.requestsOpen));
    assert.throws(() => P.assertWindow(p, 'requests', p.requestsClose));
});
test('confirmation window is enforced', () => {
    const p = { ...period(), status: 'CONFIRMATION_OPEN' };
    assert.throws(() => P.assertWindow(p, 'confirmation', new Date('2091-06-10Z')));
    assert.doesNotThrow(() => P.assertWindow(p, 'confirmation', p.confirmationOpen));
    assert.throws(() => P.assertWindow(p, 'confirmation', p.confirmationClose));
});
test('transitions cannot skip states or close windows early', () => {
    assert.throws(() => P.assertTransition(period(), 'FINALIZED', new Date('2091-06-05Z')));
    assert.throws(() => P.assertTransition(period(), 'REQUESTS_CLOSED', new Date('2091-06-05Z')));
    assert.doesNotThrow(() => P.assertTransition(period(), 'REQUESTS_CLOSED', new Date('2091-06-10Z')));
});
test('configured standing limit is used without a default', () => { assert.equal(P.creditLimit(student, policy), 5); assert.equal(P.creditLimit({ ...student, academicStanding: 'Probation' }, policy), 3); });
test('proposed schedules detect overlapping sessions', () => {
    const a = P.validateProposal({ sessions: [{ day: 'Sunday', startTime: '08:15', endTime: '09:45' }] });
    assert.equal(P.conflicts(a, a), true); assert.equal(P.conflicts(a, { sessions: [{ day: 'Sunday', startTime: '09:45', endTime: '11:00' }] }), false);
    assert.throws(() => P.validateProposal({ fee: -1, currency: 'EGP' }));
    assert.throws(() => P.validateProposal({ sessions: [{ day: 'Sunday', startTime: '25:00', endTime: '26:00' }] }));
});
test('missing proposal data is explicitly conditional', () => assert.equal(P.proposalConditions({}).length, 3));

test('confirmation cannot be bypassed to enter review', () => { const p = { ...period(), status: 'REQUESTS_CLOSED' }; assert.throws(() => P.assertTransition(p, 'UNDER_REVIEW', new Date('2091-06-21Z'))); });
test('missing confirmation boundaries fail closed', () => assert.throws(() => P.assertWindow({ ...period(), status: 'CONFIRMATION_OPEN', confirmationOpen: undefined }, 'confirmation', new Date('2091-06-15Z'))));
