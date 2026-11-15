// Requirements 108, 109 and 115: exit-exam requests.
//   ExitExams     - Advisor: request an exit exam (108) and follow own requests
//                   Coordinator: review requests, approve or reject with a note (109)
//   MyExitExams   - Advising student: status and coordinator response (115)
import { Button } from "@mui/material";
import React, { useState } from "react";
import {
  Badge, Confirm, DetailScreen, ErrorBox, Field, Loading, Notice, Panel, Select, Table,
  date, idOf, useDetailSelection, useResource,
} from "./components.jsx";

const root = "/exit-exams";
const STATUSES = ["Pending", "Approved", "Rejected"];

const courseText = (course) => (course ? `${course.code} · ${course.name}` : "Unavailable");

function RequestDetails({ request, showAdvisor = true }) {
  return (
    <div className="detail-grid">
      <div><small>Student</small><b>{request.student?.studentId} · {request.student?.user?.fullName || "Unnamed"}</b></div>
      <div><small>Course</small><b>{courseText(request.course)}</b></div>
      {showAdvisor && <div><small>Advisor</small><b>{request.advisor?.fullName || "Unavailable"}</b></div>}
      <div><small>Status</small><b><Badge>{request.status}</Badge></b></div>
      <div><small>Reason</small><b>{request.reason}</b></div>
      <div><small>Submitted</small><b>{date(request.submittedAt)}</b></div>
      {request.responseNote && <div><small>Coordinator response</small><b>{request.responseNote}</b></div>}
      {request.decidedAt && <div><small>Decided</small><b>{date(request.decidedAt)}</b></div>}
    </div>
  );
}

export function ExitExams({ ctx }) {
  return ctx.role === "coordinator" ? <CoordinatorView ctx={ctx} /> : <AdvisorView ctx={ctx} />;
}

// ---------------------------------------------------------------- Advisor (108)
function AdvisorView({ ctx }) {
  const myId = idOf(ctx.user);
  const myStudents = ctx.students.filter(
    (s) => s.studentType === "advising" && idOf(s.assignedAdvisor) === myId,
  );
  const [studentId, setStudentId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const requests = useResource(
    (signal) => ctx.demo ? Promise.resolve({ requests: [] }) : ctx.api(root, { signal }),
    [ctx.api, ctx.demo],
  );
  // Same planning data as the plan builder: it says whether an exit exam applies.
  const context = useResource(
    (signal) => studentId && !ctx.demo
      ? ctx.api(`/graduation-plans/context/${encodeURIComponent(studentId)}`, { signal })
      : Promise.resolve(null),
    [ctx.api, ctx.demo, studentId],
  );
  const exitExam = context.data?.exitExam;
  const existing = exitExam?.request;

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await ctx.api(`${root}/student/${encodeURIComponent(studentId)}`, {
        method: "POST",
        body: { course: exitExam.course._id, reason },
      });
      ctx.notify(result.message);
      setReason("");
      context.reload();
      requests.reload();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Panel title="Request an exit exam">
      <p className="muted">
        An exit exam is possible only when the student has exactly one remaining failed course that cannot be
        repeated in the next Winter, Spring or Summer term. The coordinator approves or rejects the request.
      </p>
      {ctx.demo && <Notice>Sign in to send live exit-exam requests.</Notice>}
      <Select label="Advising student" empty="Select one of your students" value={studentId}
        onChange={(value) => { setStudentId(value); setError(null); }}
        options={myStudents.map((s) => ({ value: s.studentId, label: `${s.studentId} · ${s.user?.fullName || "Unnamed"}` }))} />
      <ErrorBox error={context.error} retry={context.reload} />
      {studentId && context.loading && <Loading />}
      {exitExam && (existing
        ? <Notice kind={existing.status === "Approved" ? "success" : "info"}>
            An exit-exam request for {exitExam.course?.code || "this course"} is already <b>{existing.status}</b>.
            {existing.responseNote && <> Coordinator: “{existing.responseNote}”</>}
          </Notice>
        : !exitExam.eligible
          ? <Notice>{exitExam.reason}</Notice>
          : <form onSubmit={send}>
              <div className="detail-grid">
                <div><small>Failed course</small><b>{courseText(exitExam.course)}</b></div>
              </div>
              <Field label="Why can't this course be placed in the next Winter, Spring or Summer term? (required)"
                hint="For example, the course is not offered, or no valid placement remains.">
                <textarea required rows={4} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <ErrorBox error={error} />
              <div className="form-actions">
                <Button type="submit" variant="contained" disabled={busy || !reason.trim()}>
                  {busy ? "Sending…" : "Send request to coordinator"}
                </Button>
              </div>
            </form>)}
    </Panel>

    <Panel title="My exit-exam requests">
      <ErrorBox error={requests.error} retry={requests.reload} />
      {requests.loading ? <Loading /> : <Table label="My exit-exam requests" rows={requests.data?.requests || []}
        empty="You have not requested any exit exams."
        columns={[
          { label: "Student", render: (r) => <>{r.student?.studentId}<small>{r.student?.user?.fullName}</small></> },
          { label: "Course", render: (r) => courseText(r.course) },
          { label: "Status", render: (r) => <Badge>{r.status}</Badge> },
          { label: "Coordinator response", hideOnMobile: true, render: (r) => r.responseNote || "—" },
          { label: "Submitted", render: (r) => date(r.submittedAt) },
        ]} />}
    </Panel>
  </>;
}

// ------------------------------------------------------------- Coordinator (109)
function DecisionForm({ ctx, request, onDecided }) {
  const [note, setNote] = useState("");
  const [pending, setPending] = useState("");
  async function decide(decision) {
    const result = await ctx.api(`${root}/${request._id}/decision`, {
      method: "PATCH",
      body: { decision, responseNote: note },
    });
    ctx.notify(result.message);
    onDecided();
  }
  return (
    <Panel title="Approve or reject this request">
      <Field label="Response note (required)" hint="Sent to the advisor and the student with your decision.">
        <textarea required rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="form-actions">
        <Button variant="contained" disabled={!note.trim()} onClick={() => setPending("Approved")}>Approve</Button>
        <Button variant="outlined" color="error" disabled={!note.trim()} onClick={() => setPending("Rejected")}>Reject</Button>
      </div>
      {pending && <Confirm
        title={pending === "Approved" ? "Approve exit-exam request?" : "Reject exit-exam request?"}
        text={pending === "Approved"
          ? `The advisor can replace ${request.course?.code} with an exit exam in the graduation plan.`
          : `The advisor must place ${request.course?.code} in a valid term before submitting the plan.`}
        onConfirm={() => decide(pending)}
        onClose={() => setPending("")} />}
    </Panel>
  );
}

function CoordinatorView({ ctx }) {
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useDetailSelection("");
  const query = new URLSearchParams(Object.entries({ status, search }).filter(([, v]) => v)).toString();
  const list = useResource(
    (signal) => ctx.demo ? Promise.resolve({ requests: [] }) : ctx.api(`${root}?${query}`, { signal }),
    [ctx.api, ctx.demo, query],
  );
  const request = (list.data?.requests || []).find((r) => r._id === selected);

  return <>
    <div hidden={Boolean(selected)}>
      <Panel title="Exit-exam requests">
        <p className="muted">Requests sent by advisors for students with one remaining failed course.</p>
        {ctx.demo && <Notice>Sign in to review live exit-exam requests.</Notice>}
        <div className="form-grid">
          <Field label="Search student ID">
            <input value={search} maxLength={100} onChange={(e) => setSearch(e.target.value)} />
          </Field>
          <Select label="Status" empty="All statuses" value={status} onChange={setStatus} options={STATUSES} />
        </div>
        {(status || search) && <div className="form-actions">
          <button type="button" onClick={() => { setStatus(""); setSearch(""); }}>Clear filters</button>
        </div>}
        <ErrorBox error={list.error} retry={list.reload} />
        {list.loading ? <Loading /> : <Table label="Exit-exam requests" rows={list.data?.requests || []}
          empty={status || search ? "No requests match these filters." : "No exit-exam requests yet."}
          columns={[
            { label: "Student", render: (r) => <>{r.student?.studentId}<small>{r.student?.user?.fullName}</small></> },
            { label: "Course", render: (r) => courseText(r.course) },
            { label: "Advisor", hideOnMobile: true, render: (r) => r.advisor?.fullName || "Unavailable" },
            { label: "Status", render: (r) => <Badge>{r.status}</Badge> },
            { label: "Submitted", render: (r) => date(r.submittedAt) },
            { label: "Details", render: (r) => <button type="button" onClick={() => setSelected(r._id)}>
              {r.status === "Pending" ? "Review" : "Open"}</button> },
          ]} />}
      </Panel>
    </div>
    {selected && <DetailScreen title="Exit-exam request" backLabel="Back to exit-exam requests" onBack={() => setSelected("")}>
      {!request ? <Loading /> : <>
        <Panel title="Request"><RequestDetails request={request} /></Panel>
        {request.status === "Pending"
          ? <DecisionForm ctx={ctx} request={request} onDecided={() => list.reload()} />
          : <Notice kind="info">This request was already decided and cannot be changed.</Notice>}
      </>}
    </DetailScreen>}
  </>;
}

// ------------------------------------------------------------------- Student (115)
export function MyExitExams({ ctx }) {
  const resource = useResource(
    (signal) => ctx.demo ? Promise.resolve({ requests: [] }) : ctx.api(`${root}/my`, { signal }),
    [ctx.api, ctx.demo],
  );
  return (
    <Panel title="My exit-exam requests">
      <p className="muted">
        Your advisor can request an exit exam when one failed course cannot be repeated before graduation.
        The coordinator's decision and response appear here.
      </p>
      <ErrorBox error={resource.error} retry={resource.reload} />
      {resource.loading ? <Loading /> : <Table label="My exit-exam requests" rows={resource.data?.requests || []}
        empty="No exit-exam request has been submitted for you."
        columns={[
          { label: "Course", render: (r) => courseText(r.course) },
          { label: "Status", render: (r) => <Badge>{r.status}</Badge> },
          { label: "Advisor's reason", hideOnMobile: true, render: (r) => r.reason },
          { label: "Coordinator response", render: (r) => r.responseNote
            ? <>{r.responseNote}<small>{r.coordinator?.fullName}</small></>
            : "Awaiting decision" },
          { label: "Submitted", render: (r) => date(r.submittedAt) },
          { label: "Decided", hideOnMobile: true, render: (r) => date(r.decidedAt) },
        ]} />}
    </Panel>
  );
}
