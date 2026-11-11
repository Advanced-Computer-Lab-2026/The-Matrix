export const TEACHING_DAYS = Object.freeze([
  "Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday",
]);

export const TEACHING_PERIODS = Object.freeze([
  { number: 1, start: "08:00", end: "09:30", breakAfter: 15 },
  { number: 2, start: "09:45", end: "11:15", breakAfter: 15 },
  { number: 3, start: "11:30", end: "13:00", breakAfter: 30 },
  { number: 4, start: "13:30", end: "15:00", breakAfter: 30 },
  { number: 5, start: "15:30", end: "17:00", breakAfter: 0 },
].map(Object.freeze));

export const teachingPeriodFor = time => TEACHING_PERIODS.find(period => time >= period.start && time < period.end);
