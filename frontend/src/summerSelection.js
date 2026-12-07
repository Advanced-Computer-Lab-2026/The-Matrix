const active = request => ['Requested', 'Confirmed'].includes(request?.status);
// Change only this course; concurrent saves and rollbacks retain other choices.
export function updateSummerSelection(data, listingId, request) {
  const course = data.courses.find(row => row._id === listingId);
  if (!course) return data;
  const delta = (Number(active(request)) - Number(active(course.request))) * course.course.creditHours;
  const used = data.creditHours.used + delta;
  return { ...data, creditHours: { ...data.creditHours, used, remaining: Math.max(0, data.creditHours.limit - used) }, courses: data.courses.map(row => row._id === listingId ? { ...row, request } : row) };
}
