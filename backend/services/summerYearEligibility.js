function summerYearAllowed(academicYear, now = new Date()) {
  const start = String(academicYear || '').match(/^(\d{4})(?:\s*[/?-]\s*\d{4})?$/);
  const current = Number(new Intl.DateTimeFormat('en', { timeZone: 'Africa/Cairo', year: 'numeric' }).format(now));
  return Boolean(start && Number(start[1]) >= current);
}
module.exports = { summerYearAllowed };
