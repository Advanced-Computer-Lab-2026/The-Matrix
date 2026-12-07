export const PREPARED_TEST_PERIOD = '55943345cace08ba17d9c028';
export const TEST_COURSES = ['COMM401', 'CSEN202', 'MATH401', 'CSEN403', 'CSEN603', 'DMET601'];

// Called only by an explicit coordinator action. Reuse the authorized APIs and
// their revision checks; do not manufacture catalog records or publish a period.
export async function selectTestCourses(api, periodId, revision) {
  if (periodId !== PREPARED_TEST_PERIOD) throw new Error('This shortcut is available only for the prepared test period.');
  const root = `/summer-requests/periods/${periodId}`;
  await api(`${root}/generate-candidates`, { method: 'POST', body: { revision } });
  const { period, listings } = await api(root);
  const chosen = TEST_COURSES.map(code => listings.find(l => l.course?.code === code));
  if (chosen.some(l => !l)) throw new Error('Some prepared courses are missing from the Summer catalog. No course records were created.');
  let currentRevision = period.revision;
  for (const listing of chosen.filter(l => !l.included)) {
    const result = await api(`${root}/listings/${listing._id}`, { method: 'PATCH', body: { revision: currentRevision, included: true } });
    currentRevision = result.period.revision;
  }
  return chosen.length;
}

const cairoParts = value => Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).formatToParts(new Date(value)).map(p => [p.type, p.value]));
export function cairoInput(value) {
  if (!value) return '';
  const p = cairoParts(value);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export function cairoInstant(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Choose a valid date and time for every deadline.');
  const target = Date.parse(`${value}:00Z`);
  let candidate = target;
  for (let i = 0; i < 3; i++) candidate += target - Date.parse(`${cairoInput(candidate)}:00Z`);
  if (!Number.isFinite(candidate) || cairoInput(candidate) !== value) throw new Error('This Cairo time is unavailable because of a clock change. Choose another time.');
  return new Date(candidate).toISOString();
}

export function summerYearAllowed(academicYear, now = new Date()) {
  const start = String(academicYear || '').match(/^(\d{4})(?:\s*[/?-]\s*\d{4})?$/);
  const current = Number(new Intl.DateTimeFormat('en', { timeZone: 'Africa/Cairo', year: 'numeric' }).format(now));
  return Boolean(start && Number(start[1]) >= current);
}
