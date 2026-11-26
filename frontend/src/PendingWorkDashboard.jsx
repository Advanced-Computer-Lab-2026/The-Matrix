import React, { useState } from "react";
import { Badge, ErrorBox, Loading, Notice, Select, Table, date, idOf, pretty, useResource } from "./components.jsx";
import { useTerms } from "./students.jsx";

const studentColumns = [
  { label: "Student", render: student => <>{student.studentId}<small>{student.name}</small></> },
  { label: "Type", render: student => pretty(student.studentType) },
  { label: "Advisor", render: student => student.advisor?.fullName || "Unassigned" },
  { label: "Workflow status", render: student => <Badge>{student.workflowStatus}</Badge> },
  { label: "Blocking step", render: student => student.blockingStep || "—" },
  { label: "Updated", render: student => date(student.updatedAt) }
];

const requestColumns = [
  { label: "Student", render: request => <>{request.student?.studentId}<small>{request.student?.name}</small></> },
  { label: "Student type", render: request => pretty(request.student?.studentType) },
  { label: "Advisor", render: request => request.student?.advisor?.fullName || "Unassigned" },
  { label: "Request type", key: "type" },
  { label: "Status", render: request => <Badge>{request.status}</Badge> },
  { label: "Settlement", render: request => request.settlement || "—" },
  { label: "Next action", render: request => request.nextAction || "—" }
];

function groupRows(rows, keyFor, labelFor = keyFor) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyFor(row);
    if (!groups.has(key)) groups.set(key, { key, label: labelFor(row), rows: [] });
    groups.get(key).rows.push(row);
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function PendingWorkDashboard({ ctx }) {
  const terms = useTerms(ctx);
  const [termId, setTermId] = useState("");
  const [grouping, setGrouping] = useState("studentType");
  const [requestGrouping, setRequestGrouping] = useState("type");
  const [tab, setTab] = useState("students");
  const selectedTerm = termId || idOf(terms.terms.find(term => term.isActive));
  const dashboard = useResource(signal => selectedTerm && !ctx.demo
    ? ctx.api(`/payments/pending-work-dashboard?termId=${encodeURIComponent(selectedTerm)}`, { signal })
    : null, [ctx.api, ctx.demo, selectedTerm]);
  const students = dashboard.data?.students || [];
  const studentsById = new Map(students.map(student => [student.id, student]));
  const requests = (dashboard.data?.requests || []).map(request => ({ ...request, student: studentsById.get(request.studentId) }));
  const studentGroups = grouping === "advisor"
    ? groupRows(students, student => idOf(student.advisor), student => student.advisor?.fullName || "Unassigned")
    : groupRows(students, student => student.studentType, student => pretty(student.studentType));
  const requestGroups = requestGrouping === "advisor"
    ? groupRows(requests, request => idOf(request.student?.advisor), request => request.student?.advisor?.fullName || "Unassigned")
    : requestGrouping === "studentType"
      ? groupRows(requests, request => pretty(request.student?.studentType))
      : groupRows(requests, request => request.type);

  if (ctx.demo) return <Notice>Sign in as a coordinator to view pending work.</Notice>;
  return <>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <Select label="Academic term" value={selectedTerm} onChange={setTermId} empty="Select a term"
            options={terms.terms.map(term => ({ value: idOf(term), label: `${term.season} ${term.academicYear}` }))} />
          <Select label={tab === "students" ? "Group students by" : "Group requests by"}
            value={tab === "students" ? grouping : requestGrouping}
            onChange={tab === "students" ? setGrouping : setRequestGrouping} empty={null}
            options={[...(tab === "requests" ? [{ value: "type", label: "Request type" }] : []),
              { value: "studentType", label: "Student type" }, { value: "advisor", label: "Advisor" }]} />
        </div>
      </div>
      <ErrorBox error={terms.error} />
      <ErrorBox error={dashboard.error} />
      {!selectedTerm && !terms.loading && !terms.error && <Notice>Select an academic term to view pending work.</Notice>}
    {(terms.loading || (selectedTerm && dashboard.loading)) && <Loading />}
    {dashboard.data && <>
      <div className="tabs" role="tablist" aria-label="Pending work views">
        {[["students", "Student workflows"], ["requests", "Requests by type"]].map(([key, label]) =>
          <button key={key} type="button" role="tab" id={`pending-tab-${key}`} aria-controls={`pending-view-${key}`}
            aria-selected={tab === key} tabIndex={tab === key ? 0 : -1} className={tab === key ? "active" : ""}
            onClick={() => setTab(key)} onKeyDown={event => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === "Home" ? "students" : event.key === "End" ? "requests" : key === "students" ? "requests" : "students";
              setTab(next);
              document.getElementById(`pending-tab-${next}`).focus();
            }}>{label}</button>)}
      </div>
      <section role="tabpanel" id="pending-view-students" aria-labelledby="pending-tab-students" hidden={tab !== "students"}>
        {studentGroups.length ? studentGroups.map(group => <details key={group.key} className="pending-work-group">
          <summary>{group.label} ({group.rows.length})</summary>
          <Table label={`${group.label} student workflows`} rows={group.rows} columns={studentColumns} />
        </details>) : <Notice>No students found.</Notice>}
      </section>
      <section role="tabpanel" id="pending-view-requests" aria-labelledby="pending-tab-requests" hidden={tab !== "requests"}>
        {requestGroups.length ? requestGroups.map(group => <details key={`${requestGrouping}-${group.key}`} className="pending-work-group">
          <summary>{group.label} ({group.rows.filter(request => request.nextAction).length} awaiting action)</summary>
          <Table label={`${group.label} requests`} rows={group.rows} columns={requestColumns} />
        </details>) : <Notice>No requests for this term.</Notice>}
      </section>
    </>}
  </>;
}
