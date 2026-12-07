export function summerDate(value) {
  return value ? new Date(value).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }) : 'Unavailable';
}
export function windowOpen(period, kind, now = period.qaClock ? new Date(period.qaServerTime) : new Date()) {
  const initial = kind === 'requests';
  return period.status === (initial ? 'REQUESTS_OPEN' : 'CONFIRMATION_OPEN') &&
    now >= new Date(period[initial ? 'requestsOpen' : 'confirmationOpen']) && now < new Date(period[initial ? 'requestsClose' : 'confirmationClose']);
}
export function movePreference(order, value, direction) {
  const index = order.indexOf(value), target = index + direction, result = [...order];
  if (index >= 0 && target >= 0 && target < result.length) [result[index], result[target]] = [result[target], result[index]];
  return result;
}
