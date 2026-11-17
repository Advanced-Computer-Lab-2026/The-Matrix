const periods = require('../../shared/teachingPeriods.json');

const TEACHING_PERIODS = Object.freeze(periods.map(period => Object.freeze({ ...period })));
const teachingPeriodForSlot = slot => TEACHING_PERIODS.find(period =>
    slot?.startTime === period.start && slot?.endTime === period.end);

function assertTeachingPeriod(slot, status = 400) {
    if (!teachingPeriodForSlot(slot)) {
        throw Object.assign(new Error('Choose one fixed teaching period: ' +
            TEACHING_PERIODS.map(period => `${period.start}–${period.end}`).join(', ') + '.'), { status });
    }
}

module.exports = { TEACHING_PERIODS, teachingPeriodForSlot, assertTeachingPeriod };
