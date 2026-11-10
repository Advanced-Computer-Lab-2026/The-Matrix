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
  const remaining = eligibility?.remainingCourses || [];
  const courseGroups = [...new Set(remaining.map(course => course.status))].map(status => ({
    status,
    label: status === "unknown" ? "Missing academic results" : status === "current" ? "Currently enrolled" : status.replaceAll("_", " "),
    courses: remaining.filter(course => course.status === status),
  }));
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
    <div className="advising-summary-eligibility">
      <strong>Bachelor project</strong><Badge>{eligibilityStatus}</Badge>
    </div>
    {(!allowance || !eligibility) && <Notice kind="error">The student-details API response is missing advising calculations. Restart the backend with the current code, then reload student details.</Notice>}
    {eligibility && <>
      {eligibility.failedCourseException && <Notice>Eligible under the exception for one or two failed semester 1–6 courses. All English courses, including RPW, are complete.</Notice>}
      {(!!eligibility.missingInformation?.length || !!eligibility.issues?.length || remaining.length > 0) &&
        <details className="advising-summary-details">
          <summary>Eligibility requirements{remaining.length > 0 && <span>{remaining.length} courses to review</span>}</summary>
          {!!eligibility.issues?.length && <ul className="advising-summary-issues">{eligibility.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
          {!!eligibility.missingInformation?.length && <details className="advising-summary-missing">
            <summary>Missing information ({eligibility.missingInformation.length})</summary>
            <ul className="advising-summary-issues">{eligibility.missingInformation.map(issue => <li key={issue}>{issue}</li>)}</ul>
          </details>}
          {courseGroups.map(group => <section className="advising-summary-courses" key={group.status}>
            <h3>{group.label} <span>{group.courses.length}</span></h3>
            <ul>{group.courses.map(course => <li key={course.code} title={course.name}>{course.code} ({course.status === "unknown" ? "missing academic result" : course.status.replaceAll("_", " ")})</li>)}</ul>
          </section>)}
        </details>}
    </>}
  </Panel></div>;
}
