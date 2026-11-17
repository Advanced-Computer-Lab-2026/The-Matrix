export const TEACHING_DAYS = Object.freeze([
  "Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday",
]);

export const TEACHING_PERIODS = Object.freeze([
  { number: 1, start: "08:15", end: "09:45", breakAfter: 15 },
  { number: 2, start: "10:00", end: "11:30", breakAfter: 15 },
  { number: 3, start: "11:45", end: "13:15", breakAfter: 30 },
  { number: 4, start: "13:45", end: "15:15", breakAfter: 30 },
  { number: 5, start: "15:45", end: "17:15", breakAfter: 0 },
].map(Object.freeze));

export const teachingPeriodFor = time => TEACHING_PERIODS.find(period => time >= period.start && time < period.end);
