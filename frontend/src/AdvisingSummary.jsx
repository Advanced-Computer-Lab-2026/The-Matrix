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
  const eligibilityStatus = eligibility?.status || (eligibility?.eligible === true ? "Eligible" :
    eligibility?.eligible === false ? "Not eligible" : "Cannot determine eligibility");
  return <Panel title="Advising information">
    <div className="detail-grid">
      <div><small>Advising reason</small><b>{(student.advisingReasons || []).map(reason => reasonLabels[reason] || reason).join(", ") || "No advising reason recorded"}</b></div>
      <div><small>Schedule status (automatic)</small><b>{student.workflowStatus}</b></div>
      <>
        <div><small>Standard credit-hour allowance</small><b>{allowance?.standard == null ? "Unavailable" : `${allowance.standard} hours`}</b></div>
        <div><small>Calculated credit-hour allowance</small><b>{allowance?.allowed == null ? "Unavailable" : `${allowance.allowed} hours`}</b></div>
        <div><small>Probation</small><b>{!allowance ? "Unavailable" : allowance.probation ? "Yes — 25% reduction, rounded up" : "No"}</b></div>
        <div><small>Credit-hour increase</small><b>{!allowance ? "Unavailable" : allowance.increaseAllowed ? "Subject to extra-hours approval and settlement" : "Not permitted"}</b></div>
      </>
    </div>
    {student.advisingTerm && <p>{student.advisingTerm.season} {student.advisingTerm.academicYear}</p>}
    {allowance?.issue && <Notice>{allowance.issue}</Notice>}
    <p>Bachelor-project eligibility: <Badge>{eligibilityStatus}</Badge></p>
    {(!allowance || !eligibility) && <Notice kind="error">The student-details API response is missing advising calculations. Restart the backend with the current code, then reload student details.</Notice>}
    {eligibility && <>
      {eligibility.failedCourseException && <Notice>Eligible under the exception for one or two failed semester 1–6 courses. All English courses, including RPW, are complete.</Notice>}
      {!!eligibility.missingInformation?.length && <Notice><ul>{eligibility.missingInformation.map(issue => <li key={issue}>{issue}</li>)}</ul></Notice>}
      {!!eligibility.issues?.length && <Notice><ul>{eligibility.issues.map(issue => <li key={issue}>{issue}</li>)}</ul></Notice>}
      {!!eligibility.remainingCourses?.length && <p>Semester 1–6 courses requiring completion or confirmation: {eligibility.remainingCourses.map(course => `${course.code} (${course.status === "unknown" ? "missing academic result" : course.status.replaceAll("_", " ")})`).join(", ")}</p>}
    </>}
  </Panel>;
}
