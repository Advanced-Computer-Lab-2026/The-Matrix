import React from "react";
import { Badge, Notice, Panel } from "./components.jsx";

const reasonLabels = {
  probation: "Probation",
  more_than_two_failed_courses_in_a_season: "More than two failed courses in a season",
  unattended_courses: "Unattended courses",
  undeclared_major: "Undeclared CS or DMET major",
  transfer: "Transfer from another major or university",
};

export function AdvisingSummary({ student }) {
  const allowance = student.allowance;
  const eligibility = student.bachelorProjectEligibility;
  const eligibilityStatus = eligibility?.eligible === true ? "Eligible"
    : eligibility?.eligible === false ? "Not eligible" : "Cannot determine eligibility";
  return <div className="advising-summary"><Panel title="Advising summary"
    action={student.advisingTerm && <span className="advising-summary-term">{student.advisingTerm.season} {student.advisingTerm.academicYear}</span>}>
    <dl className="advising-summary-facts">
      <div><dt>Credit-hour allowance</dt><dd>{allowance?.allowed == null ? "Unavailable" : `${allowance.allowed} hours`}</dd></div>
      <div><dt>Schedule status (automatic)</dt><dd><Badge>{student.workflowStatus}</Badge></dd></div>
      <div><dt>Advising reason</dt><dd>{(student.advisingReasons || []).map(reason => reasonLabels[reason] || reason).join(", ") || "No advising reason recorded"}</dd></div>
      <div><dt>Blocking step</dt><dd>{student.blockingStep || "None"}</dd></div>
    </dl>
    <details className="advising-summary-details">
      <summary>Credit allowance details</summary>
      <dl className="advising-summary-rules">
        <div><dt>Standard allowance</dt><dd>{allowance?.standard == null ? "Unavailable" : `${allowance.standard} hours`}</dd></div>
        <div><dt>Probation adjustment</dt><dd>{!allowance ? "Unavailable" : allowance.probation ? "75% of standard allowance, rounded up" : "None"}</dd></div>
        <div><dt>Credit-hour increase</dt><dd>{!allowance ? "Unavailable" : allowance.increaseAllowed ? "Subject to extra-hours approval and settlement" : "Not permitted"}</dd></div>
      </dl>
    </details>
    {allowance?.issue && <Notice>{allowance.issue}</Notice>}
    <div className="eligibility-overview">
      <div className="eligibility-overview-heading"><h3>Bachelor-project eligibility</h3><Badge>{eligibilityStatus}</Badge></div>
      <details className="advising-summary-details">
        <summary>Bachelor-project eligibility rules</summary>
        <p className="advising-eligibility-rule">Complete all courses from semesters 1–6 and all English courses, including RPW. One or two failed courses from semesters 1–6 may remain if all English courses are complete.</p>
      </details>
      {eligibility?.failedCourseException && <p className="advising-eligibility-rule">Eligible under the one-or-two-failed-course exception.</p>}
      {eligibility?.eligible === false && eligibility.issues?.length > 0 && <ul className="advising-summary-issues">{eligibility.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
      {eligibility?.eligible == null && eligibility?.missingInformation?.length > 0 && <details className="advising-summary-missing"><summary>Missing information</summary><ul>{eligibility.missingInformation.map(issue => <li key={issue}>{issue}</li>)}</ul></details>}
    </div>
    {(!allowance || !eligibility) && <Notice kind="error">Advising information is unavailable. Reload the student's profile or contact an administrator.</Notice>}
  </Panel></div>;
}
