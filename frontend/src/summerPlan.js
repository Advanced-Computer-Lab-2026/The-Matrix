export const activeRequest = request => ['Requested', 'Confirmed'].includes(request?.status);
export function savedOrder(data) {
  return data.courses.filter(c => activeRequest(c.request)).sort((a, b) => (a.request.preference ?? Infinity) - (b.request.preference ?? Infinity)).map(c => c._id);
}
export function planHours(data, order) {
  return order.reduce((sum, id) => sum + (data.courses.find(c => c._id === id)?.course?.creditHours || 0), 0);
}
export function movePlan(order, id, direction) {
  const index = order.indexOf(id), target = index + direction;
  if (index < 0 || target < 0 || target >= order.length) return order;
  const result = [...order]; [result[index], result[target]] = [result[target], result[index]]; return result;
}
// Existing per-course API calls are intentionally sequential; partial results stay visible.
export async function submitSummerPlan(api, periodId, snapshot, order) {
  const base = '/summer-requests/periods/' + periodId;
  const active = new Set(savedOrder(snapshot)), errors = [], changes = [];
  let data = { ...snapshot, courses: snapshot.courses.map(c => ({ ...c, request: c.request && { ...c.request } })) };
  const record = (id, selected) => {
    data.courses = data.courses.map(c => c._id === id ? { ...c, request: { ...c.request, status: selected ? 'Requested' : 'Withdrawn', preference: selected ? order.indexOf(id) + 1 : null, displayStatus: selected ? 'Requested' : 'Withdrawn' } } : c);
    changes.push(id);
  };
  for (const id of [...active].filter(id => !order.includes(id))) {
    try { await api(base + '/requests/' + id + '/withdraw', { method: 'POST', body: {} }); active.delete(id); record(id, false); }
    catch (error) { errors.push({ id, message: error.message }); }
  }
  for (const id of order.filter(id => !active.has(id))) {
    try { await api(base + '/requests/' + id, { method: 'PUT', body: { enrollmentIntent: true } }); active.add(id); record(id, true); }
    catch (error) { errors.push({ id, message: error.message }); }
  }
  const finalOrder = [...order.filter(id => active.has(id)), ...[...active].filter(id => !order.includes(id))];
  try {
    await api(base + '/preferences', { method: 'PATCH', body: { order: finalOrder } });
    data.courses = data.courses.map(c => active.has(c._id) ? { ...c, request: { ...c.request, preference: finalOrder.indexOf(c._id) + 1 } } : c);
  } catch (error) { errors.push({ message: 'Preference order: ' + error.message }); }
  const used = planHours(data, finalOrder);
  data.creditHours = { ...data.creditHours, used, remaining: Math.max(0, data.creditHours.limit - used) };
  try { data = await api(base + '/me'); }
  catch (error) { errors.push({ message: 'Changes may be saved, but refreshing the saved requests failed: ' + error.message }); }
  return { data, errors, changes, complete: errors.length === 0 };
}
export function requestOutcome(course, period) {
  const request = course.request;
  if (!request) return 'Not requested';
  if (request.status === 'Withdrawn') return 'Withdrawn';
  if (request.status === 'Declined') return 'Declined';
  if (!course.eligibility.eligible || /invalid/i.test(request.displayStatus || '')) return 'Academically Ineligible';
  if (period.status === 'FINALIZED' && course.decision === 'Rejected') return 'Rejected';
  if (request.status !== 'Confirmed' && ['UNDER_REVIEW', 'FINALIZED'].includes(period.status)) return 'Not Confirmed';
  if (period.status === 'FINALIZED' && course.decision === 'Approved') return 'Approved';
  return request.status === 'Confirmed' ? (period.status === 'UNDER_REVIEW' ? 'Under Review' : 'Confirmed') : 'Awaiting confirmation';
}
