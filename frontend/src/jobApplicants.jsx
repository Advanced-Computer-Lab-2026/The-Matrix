// Staff review of a job's applicants: answers, system record, interview invitation or rejection.
import { Button } from "@mui/material";
import React, { useState } from "react";
import {
  Badge, ErrorBox, Field, Loading, Modal, Notice, Panel, Table, date, useResource,
} from "./components.jsx";
import { formatAnswer } from "./jobQuestions.jsx";

const OPEN_STATUSES = new Set(["Pending", "Interview scheduled"]);
const interviewText = (a) => (a.interview?.at ? `${date(a.interview.at)} · ${a.interview.location}` : "—");
const answerOf = (a, questionId) => a.answers?.find((x) => x.questionId === questionId);
const grade = (value) => (value === null || value === undefined ? "Not on record" : Number(value).toFixed(2));

export function JobApplicants({ ctx, job }) {
  const list = useResource((signal) => ctx.api(`/jobs/${job._id}/applications`, { signal }), [ctx.api, job._id]);
  const [reviewing, setReviewing] = useState(null);
  const applications = list.data?.applications || [];
  const ta = job.type === "junior_ta";

  return <>
    <Panel title="Applicants">
      <ErrorBox error={list.error} />
      {list.loading ? <Loading /> : <Table label="Applicants" rows={applications} onOpenRow={setReviewing}
        empty="No one has applied to this job yet."
        columns={[
          { label: "Student", render: (a) => <><b>{a.user?.fullName || "Unnamed"}</b><small>{a.student?.studentId}</small></> },
          ...(ta ? [{ label: "GPA · course grade", hideOnMobile: true, render: (a) => <>
            {grade(a.record?.gpa)} · {grade(a.record?.courseGrade)}<small>From the academic record</small>
          </> }] : []),
          { label: "Status", render: (a) => <Badge>{a.status}</Badge> },
          { label: "Interview", hideOnMobile: true, render: interviewText },
          { label: "Applied", hideOnMobile: true, render: (a) => date(a.submittedAt) },
          { label: "Actions", render: (a) => (
            <Button variant="outlined" size="small" aria-haspopup="dialog" onClick={() => setReviewing(a)}>
              {OPEN_STATUSES.has(a.status) ? "Review" : "View"}
            </Button>
          ) },
        ]} />}
    </Panel>
    {reviewing && <ReviewApplication ctx={ctx} job={job} application={reviewing}
      onClose={() => setReviewing(null)} onDecided={() => { setReviewing(null); list.reload(); }} />}
  </>;
}

function ReviewApplication({ ctx, job, application: a, onClose, onDecided }) {
  const [mode, setMode] = useState("");
  const [interviewAt, setInterviewAt] = useState(a.interview?.at ? toLocalInput(a.interview.at) : "");
  const [location, setLocation] = useState(a.interview?.location || "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const open = OPEN_STATUSES.has(a.status);
  const ta = job.type === "junior_ta";

  async function decide(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = mode === "interview"
        ? { decision: "interview", interviewAt: new Date(interviewAt).toISOString(), location, note }
        : { decision: "reject", note };
      const result = await ctx.api(`/jobs/applications/${a._id}/decision`, { method: "PATCH", body });
      ctx.notify(result.message);
      onDecided();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const claimedGpa = answerOf(a, "gpa");
  const claimedGrade = answerOf(a, "course_grade");
  const actions = mode
    ? <>
        <Button type="button" disabled={busy} onClick={() => { setMode(""); setError(null); }}>Back</Button>
        <Button type="submit" form="job-decision" variant="contained" color={mode === "reject" ? "error" : "primary"} loading={busy}>
          {mode === "reject" ? "Reject application" : a.status === "Interview scheduled" ? "Reschedule interview" : "Send interview invitation"}
        </Button>
      </>
    : <>
        <Button type="button" onClick={onClose}>Close</Button>
        {open && <Button type="button" variant="outlined" color="error" onClick={() => setMode("reject")}>Reject</Button>}
        {open && <Button type="button" variant="contained" onClick={() => setMode("interview")}>
          {a.status === "Interview scheduled" ? "Reschedule interview" : "Invite to interview"}
        </Button>}
      </>;

  return (
    <Modal title={`${a.user?.fullName || "Applicant"} · ${job.title}`} onClose={onClose} busy={busy} actions={actions}>
      {!mode && <>
        <div className="detail-grid">
          <div><small>Status</small><b><Badge>{a.status}</Badge></b></div>
          <div><small>Applied</small><b>{date(a.submittedAt)}</b></div>
          <div><small>Student ID</small><b>{a.student?.studentId || "—"}</b></div>
          {a.interview?.at && <div><small>Interview</small><b>{interviewText(a)}</b></div>}
          {a.decisionNote && <div><small>Note to student</small><b>{a.decisionNote}</b></div>}
          {a.decidedBy && <div><small>Decided by</small><b>{a.decidedBy.fullName}</b></div>}
        </div>
        {ta && <>
          <h3 className="job-review-heading">Academic record</h3>
          <div className="detail-grid">
            <div><small>GPA on record</small><b>{grade(a.record?.gpa)}</b></div>
            <div><small>Best grade in {job.course?.code || "the course"}</small><b>{grade(a.record?.courseGrade)}</b></div>
            <div><small>Semester · major</small><b>{a.student?.currentSemester ?? "—"} · {a.student?.major || "—"}</b></div>
          </div>
          {mismatch(claimedGpa, a.record?.gpa) || mismatch(claimedGrade, a.record?.courseGrade)
            ? <Notice kind="warning">The GPA or course grade the student entered differs from the academic record.</Notice>
            : null}
        </>}
        <h3 className="job-review-heading">Answers</h3>
        <div className="detail-grid job-answers">
          {(a.answers || []).map((answer) => (
            <div key={answer.questionId}><small>{answer.label}</small><b className="job-text">{formatAnswer(answer)}</b></div>
          ))}
        </div>
      </>}
      {mode && <form id="job-decision" onSubmit={decide} className="job-editor-text">
        {mode === "interview"
          ? <>
              <p className="muted">The student is notified with the exact date, time and place.</p>
              <Field label="Interview date and time">
                <input required type="datetime-local" min={toLocalInput(new Date())} value={interviewAt}
                  onChange={(e) => setInterviewAt(e.target.value)} />
              </Field>
              <Field label="Place on campus" hint="For example, Building C7, room 201.">
                <input required maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} />
              </Field>
            </>
          : <p className="muted">The student is notified that their application was not selected.</p>}
        <Field label="Note to the student (optional)" hint={mode === "interview" ? "For example, what to bring." : undefined}>
          <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <ErrorBox error={error} />
      </form>}
    </Modal>
  );
}

function mismatch(answer, recorded) {
  if (!answer || recorded === null || recorded === undefined) return false;
  return Math.abs(Number(answer.value) - Number(recorded)) > 0.001;
}

// Value for a datetime-local input, in the browser's time zone.
function toLocalInput(value) {
  const d = new Date(value);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
