import React, { useState } from "react";
import { Button } from "@mui/material";
import { Badge, ErrorBox, Loading, Notice, Panel, Select, Table, date, idOf, pretty, useResource } from "./components.jsx";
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
  const requestGroups = groupRows(requests, request => request.type);

  if (ctx.demo) return <Notice>Sign in as a coordinator to view pending work.</Notice>;
  return <>
    <Panel action={<Button variant="outlined" disabled={!selectedTerm || dashboard.loading} onClick={dashboard.reload}>Refresh</Button>}>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <Select label="Academic term" value={selectedTerm} onChange={setTermId} empty="Select a term"
            options={terms.terms.map(term => ({ value: idOf(term), label: `${term.season} ${term.academicYear}` }))} />
          <Select label="Group students by" value={grouping} onChange={setGrouping} empty={null}
            options={[{ value: "studentType", label: "Student type" }, { value: "advisor", label: "Advisor" }]} />
        </div>
      </div>
      <ErrorBox error={terms.error} retry={terms.reload} />
      <ErrorBox error={dashboard.error} retry={dashboard.reload} />
      {!selectedTerm && !terms.loading && !terms.error && <Notice>Select an academic term to view pending work.</Notice>}
    </Panel>
    {(terms.loading || (selectedTerm && dashboard.loading)) && <Loading />}
    {dashboard.data && <>
      <Panel title="Student workflows">
        {studentGroups.length ? studentGroups.map(group => <section key={group.key}>
          <h3>{group.label} ({group.rows.length})</h3>
          <Table label={`${group.label} student workflows`} rows={group.rows} columns={studentColumns} />
        </section>) : <Notice>No students found.</Notice>}
      </Panel>
      <Panel title="Requests by type">
        {requestGroups.length ? requestGroups.map(group => <section key={group.key}>
          <h3>{group.label} ({group.rows.filter(request => request.nextAction).length} awaiting action)</h3>
          <Table label={`${group.label} requests`} rows={group.rows} columns={requestColumns} />
        </section>) : <Notice>No requests for this term.</Notice>}
      </Panel>
    </>}
  </>;
}
