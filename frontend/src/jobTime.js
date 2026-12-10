export const jobTimeZone = "Africa/Cairo";
export const jobLocalInput = instant => instant
  ? new Intl.DateTimeFormat("sv-SE", {
      timeZone: jobTimeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(new Date(instant)).replace(" ", "T")
  : "";
export const jobTime = instant => instant
  ? new Intl.DateTimeFormat("en-GB", { timeZone: jobTimeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(instant))
  : "";
export function jobTimeRange(start, end) {
  const from = jobLocalInput(start);
  const to = jobLocalInput(end);
  const ends = from.slice(0, 10) === to.slice(0, 10) ? to.slice(11) : jobTime(end);
  return `${jobTime(start)} – ${ends}`;
}
