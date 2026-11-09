import React from "react";
import { Badge, Notice, Panel, Table } from "./components.jsx";

const reasonLabels = {
  probation: "Probation",
  more_than_two_failed_courses_in_a_season: "More than two failed courses in a season",
  unattended_courses: "Unattended courses",
  undeclared_major: "Undeclared CS or DMET major",
  transfer: "Transfer from another major or university",
};

const courseKey = course => String(course._id || course.code);
const resultLabels = { failed: "Failed", unattended: "Not attended", current: "In progress", unknown: "Result missing", completed: "Completed" };

export function BachelorEligibilityDetails({ eligibility }) {
  const rows = [...new Map([...(eligibility.remainingCourses || []), ...(eligibility.incompleteEnglish || []),
    ...(eligibility.missingRecords || [])].map(course => [courseKey(course), course])).values()];
  const english = new Set((eligibility.incompleteEnglish || []).map(courseKey));
  const counts = rows.reduce((totals, course) => {
    const label = resultLabels[course.status] || "Result missing";
    totals[label] = (totals[label] || 0) + 1;
    return totals;
  }, {});
  const missingInformation = (eligibility.missingInformation || []).filter(issue =>
    !((eligibility.missingRecords?.length && issue.startsWith("Academic results are missing for:")) ||
      (eligibility.missingRecords?.length && issue.startsWith("Academic-term information is missing from records for:"))));
  const issues = (eligibility.issues || []).filter(issue =>
    !(eligibility.incompleteEnglish?.length && issue.startsWith("Complete all English courses, including RPW:")));
  return <details className="eligibility-disclosure">
    <summary>View eligibility details{rows.length > 0 ? ` · ${rows.length} course results to review` : ""}</summary>
    <div className="eligibility-disclosure-content">
      <p>Eligibility checks semesters 1–6 and all English courses, including RPW. A missing result means the academic record needs confirmation; it does not mean the student failed.</p>
      {eligibility.missingInformation?.some(issue => issue.startsWith("Academic-term information is missing from records for:")) && <p>Some course records are missing their academic-term information and need confirmation.</p>}
      {missingInformation.length > 0 && <Notice><ul>{missingInformation.map(issue => <li key={issue}>{issue}</li>)}</ul></Notice>}
      {issues.length > 0 && <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
      {eligibility.incompleteEnglish?.length > 0 && <p>English requirements, including RPW, need completion or confirmed results. These courses are marked below.</p>}
      {rows.length > 0 && <>
        <p className="eligibility-result-counts">{Object.entries(counts).map(([label, count]) => `${count} ${label.toLowerCase()}`).join(" · ")}</p>
        <Table label="Bachelor-project academic results" rows={rows} rowKey="code" columns={[
          { label: "Course", render: course => <><strong>{course.code || "Unknown course"}</strong><small>{course.name || "Course name unavailable"}</small></> },
          { label: "Requirement", render: course => english.has(courseKey(course)) ? "English course" : "Semesters 1–6" },
          { label: "Recorded result", render: course => resultLabels[course.status] || "Result missing" },
        ]} />
      </>}
    </div>
  </details>;
}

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
    <div className="eligibility-overview">
      <div className="eligibility-overview-heading"><h3>Bachelor-project eligibility</h3><Badge>{eligibilityStatus}</Badge></div>
      {eligibility && <p>{eligibility.eligible == null ? "Some academic information is missing. Review the course results below before deciding eligibility."
        : eligibility.eligible ? "The recorded academic results meet the bachelor-project requirements."
          : "The recorded academic results do not yet meet the bachelor-project requirements."}</p>}
    {(!allowance || !eligibility) && <Notice kind="error">The student-details API response is missing advising calculations. Restart the backend with the current code, then reload student details.</Notice>}
    {eligibility && <>
      {eligibility.failedCourseException && <Notice>Eligible under the exception for one or two failed semester 1–6 courses. All English courses, including RPW, are complete.</Notice>}
      <BachelorEligibilityDetails eligibility={eligibility} />
    </>}
    </div>
  </Panel>;
}
