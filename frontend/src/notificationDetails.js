const idOf = value => value?._id || value?.id || value;
const displayDate = value => value ? new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "";
const termName = term => [term?.season, term?.academicYear].filter(Boolean).join(" ");
const courseName = course => [course?.code, course?.name].filter(Boolean).join(" — ");

// Titles such as "Mr." or "Dr." end in a full stop but do not end a sentence.
const TITLE_ABBREVIATIONS = /(?:^|\s)(?:Mr|Mrs|Ms|Dr|Prof|Eng|St)\.$/i;

function firstSentence(text) {
  const boundary = /[.!?](?:\s|$)/g;
  let match;
  while ((match = boundary.exec(text))) {
    const end = match.index + 1;
    if (!TITLE_ABBREVIATIONS.test(text.slice(0, end))) return text.slice(0, end).trim();
  }
  return text;
}

export function notificationSummary(message = "") {
  const text = String(message).replace(/\s+/g, " ").trim();
  const sentence = firstSentence(text);
  if (sentence.length <= 150) return sentence;
  const shortened = sentence.slice(0, 147).replace(/\s+\S*$/, "");
  return shortened + "…";
}

export async function loadNotificationDetails(notification, ctx, signal) {
  if (!notification || ctx.demo || !notification.relatedEntityId) return [];
  const id = encodeURIComponent(idOf(notification.relatedEntityId));
  const options = { signal };
  let record;
  let fields = [];
  switch (notification.relatedEntityType) {
    case "AdvisingAppointment": {
      const { appointment } = await ctx.api(`/advising-appointments/${id}`, options);
      if (!appointment) return [];
      const clock = value => new Date(value).toLocaleString('en-GB', { timeZone: appointment.timeZone, dateStyle: 'medium', timeStyle: 'short' });
      return [
        ['Student', `${appointment.studentName} (${appointment.studentId})`], ['Advisor', appointment.advisorName],
        ['Starts', clock(appointment.startsAt)], ['Ends', clock(appointment.endsAt)], ['Timezone', appointment.timeZone],
        ['Location', appointment.location], ['Reason', appointment.reason], ['Current status', appointment.status],
        ['Cancellation reason', appointment.cancellationReason],
      ].filter(([, value]) => value);
    }
    case "AcademicTerm": {
      const { term } = await ctx.api(`/terms/${id}`, options);
      if (!term) return [];
      return [
        ["Academic term", termName(term)],
        ["Advising deadline", displayDate(term.advisingDeadline)],
        ["Deadline status now", term.advisingDeadline ? (new Date(term.advisingDeadline) < new Date() ? "Passed" : "Upcoming") : ""],
        ["Term status now", term.isActive ? "Active" : "Inactive"],
        ["Next step", ctx.role === "coordinator" ? "Review students with open advising schedules and follow up with their assigned advisors." : "Review your assigned students and complete any outstanding advising schedules."],
      ].filter(([, value]) => value);
    }
    case "ExtraHoursRequest":
      ({ request: record } = await ctx.api(`/workflow-requests/extra-hours/request/${id}`, options));
      if (record) fields = [
        ["Requested credit hours", record.requestedHours],
        ["Total cost", record.totalCost != null ? `EGP ${Number(record.totalCost).toLocaleString("en-US")}` : ""],
        ["Settlement status", record.settlementStatus],
        ["Requested courses", record.courses?.map(item => `${courseName(item.course)}${item.hours != null ? ` (${item.hours} hours)` : ""}`).join("\n")],
      ];
      break;
    case "MandatoryRemovalRequest":
      if (ctx.role !== "coordinator") return [];
      ({ request: record } = await ctx.api(`/workflow-requests/mandatory-removals/request/${id}`, options));
      break;
    case "GraduationPlan":
      ({ graduationPlan: record } = await ctx.api(`/graduation-plans/${id}`, options));
      if (record) fields = [["Planned terms", record.plannedTerms?.map(term => `${termName(term)}: ${(term.courses || []).map(courseName).join(", ")}`).join("\n")]];
      break;
    case "ExitExamRequest": {
      const path = ctx.role === "advising_student" ? "/exit-exams/my" : "/exit-exams";
      const { requests = [] } = await ctx.api(path, options);
      record = requests.find(item => String(idOf(item)) === String(idOf(notification.relatedEntityId)));
      break;
    }
    case "FinancialRecord":
      if (!["coordinator", "administrator"].includes(ctx.role)) return [];
      ({ record } = await ctx.api(`/payments/financial-records/${id}`, options));
      if (record) fields = [["Amount", record.amount != null ? `EGP ${Number(record.amount).toLocaleString("en-US")}` : ""], ["Settlement option", record.settlementOption]];
      break;
    default:
      return [];
  }
  if (!record) return [];
  return [
    ["Student", [record.student?.user?.fullName || record.student?.fullName, record.student?.studentId].filter(Boolean).join(" — ")],
    ["Advisor", record.advisor?.fullName],
    ["Academic term", termName(record.term)],
    ["Course", courseName(record.course)],
    ["Current status", record.requestStatus || record.status],
    ...fields,
    ["Reason", record.reason],
    ["Response note", record.responseNote],
    ["Submitted", displayDate(record.submittedAt || record.createdAt)],
    ["Decided", displayDate(record.decidedAt)],
  ].filter(([, value]) => value !== undefined && value !== null && value !== "");
}
