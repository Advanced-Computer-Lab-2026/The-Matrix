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
  const eligibilityStatus = eligibility?.eligible === true ? "Eligible" : "Not eligible";
  return <div className="advising-summary"><Panel title="Advising summary"
    action={student.advisingTerm && <span className="advising-summary-term">{student.advisingTerm.season} {student.advisingTerm.academicYear}</span>}>
    <dl className="advising-summary-facts">
      <div><dt>Credit-hour allowance</dt><dd>{allowance?.allowed == null ? "Unavailable" : `${allowance.allowed} hours`}</dd></div>
      <div><dt>Schedule status (automatic)</dt><dd><Badge>{student.workflowStatus}</Badge></dd></div>
      <div><dt>Advising reason</dt><dd>{(student.advisingReasons || []).map(reason => reasonLabels[reason] || reason).join(", ") || "No advising reason recorded"}</dd></div>
    </dl>
    <details className="advising-summary-details">
      <summary>Credit allowance details</summary>
      <dl className="advising-summary-rules">
        <div><dt>Standard allowance</dt><dd>{allowance?.standard == null ? "Unavailable" : `${allowance.standard} hours`}</dd></div>
        <div><dt>Probation adjustment</dt><dd>{!allowance ? "Unavailable" : allowance.probation ? "25% reduction, rounded up" : "None"}</dd></div>
        <div><dt>Credit-hour increase</dt><dd>{!allowance ? "Unavailable" : allowance.increaseAllowed ? "Subject to extra-hours approval and settlement" : "Not permitted"}</dd></div>
      </dl>
    </details>
    {allowance?.issue && <Notice>{allowance.issue}</Notice>}
    <div className="eligibility-overview">
      <div className="eligibility-overview-heading"><h3>Bachelor-project eligibility</h3><Badge>{eligibilityStatus}</Badge></div>
    </div>
    {(!allowance || !eligibility) && <Notice kind="error">The student-details API response is missing advising calculations. Restart the backend with the current code, then reload student details.</Notice>}
  </Panel></div>;
}
