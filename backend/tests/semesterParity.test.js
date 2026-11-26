const test = require('node:test');
const assert = require('node:assert/strict');
const { validateScheduleItems } = require('../services/scheduleValidation');
const { mandatoryCourseState } = require('../services/mandatoryCourseCandidates');

test('mandatory retakes and offering assignments use the curriculum semester for each major', () => {
    const course = { _id: 'course', recommendedSemester: 2, recommendedSemestersByMajor: { DMET: 1 }, creditHours: 4 };
    const offering = { _id: 'offering', isPublished: true, eligibleSemesters: [3, 4] };
    const items = [{ course, offering, selectedSlots: [] }];
    const records = [{ course: course._id, status: 'failed' }];
    for (const [major, semester, allowed] of [
        ['CSEN', 3, false], ['CSEN', 4, true], ['DMET', 3, true], ['DMET', 4, false]
    ]) {
        const student = { major, currentSemester: semester };
        const state = mandatoryCourseState(records, [], null, student, [course]);
        assert.equal(state.mandatory.has(course._id), allowed);
        const assign = () => validateScheduleItems(items, { major, semester, requireComplete: false });
        if (allowed) assert.doesNotThrow(assign);
        else assert.throws(assign, /odd or both be even/);
    }
});
