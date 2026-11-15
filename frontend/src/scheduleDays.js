import periods from '../../shared/teachingPeriods.json' with { type: 'json' };

export const TEACHING_DAYS = Object.freeze([
  "Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday",
]);

export const TEACHING_PERIODS = Object.freeze(periods.map(period => Object.freeze({ ...period })));

// Keep saved sessions visible until the reviewed database migration is applied.
// Session creation and updates still require exact fixed boundaries.
export const teachingPeriodFor = time => TEACHING_PERIODS.find(period => time >= period.start && time < period.end)
  || TEACHING_PERIODS[["08:00", "09:45", "11:30", "13:30", "15:30"].indexOf(time)];
export const teachingPeriodForSlot = slot => TEACHING_PERIODS.find(period => slot?.startTime === period.start && slot?.endTime === period.end);
