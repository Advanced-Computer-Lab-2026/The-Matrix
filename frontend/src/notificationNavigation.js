// Destinations are app page IDs, never URLs supplied by a notification.
export function notificationDestination(notification, role) {
  const type = notification?.type || "";
  const entity = notification?.relatedEntityType;
  const student = role === "advising_student" || role === "normal_student";
  if (/^advising_appointment_/.test(type) || entity === 'AdvisingAppointment') return student || role === 'advisor' ? 'appointments' : null;
  if (/^summer_request_/.test(type) || entity === 'SummerRequestPeriod') return student || role === 'coordinator' ? 'summer-requests' : null;
  if (/^slot_change_/.test(type) || entity === "SlotChangeRequest") return "slot-changes";
  if (/^swap_/.test(type) || entity === "SwapRequest") return "swaps";
  if (/^schedule_/.test(type) || entity === "Schedule") return student ? "schedule" : "students";
  if (/^graduation_plan_/.test(type) || entity === "GraduationPlan") return student ? "graduation-plan" : "graduation-plans";
  if (/^exit_exam_/.test(type) || entity === "ExitExamRequest") return student ? "exit-exam" : "exit-exams";
  if (/^mandatory_removal_/.test(type) || entity === "MandatoryRemovalRequest") return "mandatory-removals";
  if (/^extra_hours_/.test(type) || entity === "ExtraHoursRequest") return "extra-hours";
  if (/^(payment_|deferred_charge_|refund_|financial_)/.test(type) || entity === "FinancialRecord") {
    return student ? "payments" : "extra-hours";
  }
  if (/^job_/.test(type) || entity === "JobApplication") return student || role === "administrator" || role === "coordinator" ? "jobs" : null;
  // Back on Track (Sprint 3)
  if (/^(support_|counselor_assigned|counseling_session_|student_grades_dropped|advising_reasons_cleared|counselor_recommendation|recommendation_answered)/.test(type)
    || ["SupportOffer", "SupportCase", "CounselingSession", "AdvisorRecommendation"].includes(entity)) {
    if (student) return "back-on-track";
    if (role === "counselor") return type === "counseling_session_booked" || type === "counseling_session_cancelled" ? "counselor-availability" : "home";
    if (role === "advisor" || role === "coordinator") {
      return type === "counselor_recommendation" || entity === "AdvisorRecommendation" ? "counselor-recommendations" : "students";
    }
    return "back-on-track-admin";
  }
  if (type === "advisor_assigned") return student ? "profile" : "students";
  if (type === "advising_deadline_reminder" || entity === "AcademicTerm") return role === "administrator" ? "terms" : student ? "schedule" : "students";
  return null;
}
