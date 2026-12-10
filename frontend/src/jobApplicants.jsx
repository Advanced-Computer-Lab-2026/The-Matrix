import { Button } from "@mui/material";
import React, { useId, useState } from "react";
import {
  Badge, DetailScreen, Empty, ErrorBox, Field, Loading, Notice, Panel, Table, date, useDetailSelection, useResource,
} from "./components.jsx";
import { PageTitle } from "./App.jsx";
import { formatAnswer } from "./jobQuestions.jsx";
import { jobLocalInput, jobTime } from "./jobTime.js";

const OPEN_STATUSES = new Set(["Pending", "Under review", "Interview scheduled"]);
const interviewText = (a) => (a.interview?.at ? `${jobTime(a.interview.at)} (Cairo) · ${a.interview.location}` : "—");
const answerOf = (a, questionId) => a.answers?.find((x) => x.questionId === questionId);
const grade = (value) => (value === null || value === undefined ? "Not on record" : Number(value).toFixed(2));

export function JobApplicants({ ctx, job, onBack, children }) {
  const list = useResource((signal) => ctx.api(`/jobs/${job._id}/applications`, { signal }), [ctx.api, job._id]);
  const [reviewing, setReviewing] = useDetailSelection(null);
  const applications = list.data?.applications || [];
  const ta = job.type === "junior_ta";

  return <>
    <div hidden={Boolean(reviewing)}>
      <DetailScreen title={job.title} backLabel="Back to jobs" onBack={onBack}>
        {children}
        <Panel title="Applicants">
          <ErrorBox error={list.error} />
          {list.loading ? <Loading /> : !list.error && <Table label="Applicants" rows={applications} onOpenRow={setReviewing}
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
                <Button variant="outlined" size="small" onClick={() => setReviewing(a)}>
                  {OPEN_STATUSES.has(a.status) ? "Review" : "View"}
                </Button>
              ) },
            ]} />}
        </Panel>
      </DetailScreen>
    </div>
    {reviewing && <ReviewApplication ctx={ctx} job={job} application={reviewing}
      onBack={() => setReviewing(null)} onDecided={() => { setReviewing(null); list.reload(); }} />}
  </>;
}

function ReviewApplication({ ctx, job, application: a, onBack, onDecided }) {
  const formId = useId();
  const [mode, setMode] = useState("");
  const [interviewAt, setInterviewAt] = useState(jobLocalInput(a.interview?.at));
  const [duration, setDuration] = useState(a.interview?.endsAt ? (Date.parse(a.interview.endsAt) - Date.parse(a.interview.at)) / 60_000 : 30);
  const [location, setLocation] = useState(a.interview?.location || "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const open = OPEN_STATUSES.has(a.status);
  const rescheduling = a.status === "Interview scheduled";
  const interviewLabel = rescheduling ? "Reschedule interview" : "Invite to interview";
  const isInterview = mode === "interview";
  const decisionLabel = { interview: interviewLabel, reject: "Reject application", accept: "Accept application", review: "Move to review" }[mode];
  const applicant = a.user?.fullName || "Applicant";
  const ta = job.type === "junior_ta";
  const answers = a.answers || [];

  async function decide(event) {
    event.preventDefault();
    if (busy || !mode) return;
    setBusy(true);
    setError(null);
    try {
      const body = isInterview
        ? { decision: "interview", interviewLocal: interviewAt, duration: Number(duration), location, note }
        : { decision: mode, note };
      const result = await ctx.api(`/jobs/applications/${a._id}/decision`, { method: "PATCH", body });
      ctx.notify(result.message);
      onDecided();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  function cancelDecision() {
    setMode("");
    setError(null);
  }

  const gradeMismatch = mismatch(answerOf(a, "gpa"), a.record?.gpa)
    || mismatch(answerOf(a, "course_grade"), a.record?.courseGrade);

  return (
    <DetailScreen title={applicant} backLabel="Back to applicants" onBack={onBack} busy={busy}>
      <PageTitle title={applicant} description={job.title} status={a.status} />
      <div className="job-overview">
        <div className="job-card-stack">
          <Panel title="Application answers" className="job-card">
            {answers.length > 0 ? <dl className="job-facts">
              {answers.map((answer) => (
                <div key={answer.questionId}><dt>{answer.label}</dt><dd>{formatAnswer(answer)}</dd></div>
              ))}
            </dl> : <Empty title="No answers were submitted." />}
          </Panel>
          {ta && <Panel title="Academic record" className="job-card">
            <dl className="job-facts">
              <div><dt>GPA on record</dt><dd>{grade(a.record?.gpa)}</dd></div>
              <div><dt>Best grade in {job.course?.code || "the course"}</dt><dd>{grade(a.record?.courseGrade)}</dd></div>
              <div><dt>Semester · major</dt><dd>{a.student?.currentSemester ?? "—"} · {a.student?.major || "—"}</dd></div>
            </dl>
            {gradeMismatch && <Notice kind="warning">The GPA or course grade the student entered differs from the academic record.</Notice>}
          </Panel>}
        </div>
        <div className="job-card-stack">
          <Panel title="Application details" className="job-card">
            <dl className="job-facts">
              <div><dt>Student ID</dt><dd>{a.student?.studentId || "—"}</dd></div>
              <div><dt>Applied</dt><dd>{date(a.submittedAt)}</dd></div>
              {a.interview?.at && <div><dt>Interview</dt><dd>{interviewText(a)}</dd></div>}
              {a.interview?.response === "confirmed" && <div><dt>Student response</dt><dd>Attendance confirmed</dd></div>}
              {a.interview?.response === "reschedule_requested" && <div><dt>Reschedule requested</dt><dd>{a.interview.responseNote}</dd></div>}
              {a.decidedBy?.fullName && <div><dt>Decided by</dt><dd>{a.decidedBy.fullName}</dd></div>}
              {a.decisionNote && <div><dt>Note to student</dt><dd>{a.decisionNote}</dd></div>}
            </dl>
          </Panel>
          {open && <Panel title={decisionLabel || "Review application"} className="job-card">
            {mode ? <>
              <form id={formId} onSubmit={decide} className="job-editor-text">
                {isInterview && <>
                  <Field label="Interview date and time (Cairo)">
                    <input required type="datetime-local" min={jobLocalInput(new Date())} value={interviewAt}
                      onChange={(e) => setInterviewAt(e.target.value)} />
                  </Field>
                  <Field label="Duration (minutes)">
                    <input required type="number" min={5} max={120} step={1} value={duration} onChange={event => setDuration(event.target.value)} />
                  </Field>
                  <Field label="Place on campus" hint="For example, Building C7, room 201.">
                    <input required maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} />
                  </Field>
                </>}
                {mode === "reject" && <p className="muted">The student will be notified that their application was not selected.</p>}
                <Field label="Note to the student (optional)">
                  <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
                </Field>
                <ErrorBox error={error} />
              </form>
              <div className="job-review-actions">
                <Button variant="outlined" type="button" disabled={busy} onClick={cancelDecision}>Cancel</Button>
                <Button type="submit" form={formId} variant="contained" color={mode === "reject" ? "error" : "primary"} loading={busy}>
                  {isInterview && !rescheduling ? "Send invitation" : decisionLabel}
                </Button>
              </div>
            </> : <div className="job-review-actions">
              <Button type="button" variant="outlined" color="error" onClick={() => setMode("reject")}>Reject</Button>
              {a.status === "Pending" && <Button type="button" variant="outlined" onClick={() => setMode("review")}>Move to review</Button>}
              <Button type="button" variant="outlined" onClick={() => setMode("accept")}>Accept</Button>
              <Button type="button" variant="contained" onClick={() => setMode("interview")}>{interviewLabel}</Button>
            </div>}
          </Panel>}
        </div>
      </div>
    </DetailScreen>
  );
}

function mismatch(answer, recorded) {
  if (!answer || recorded === null || recorded === undefined) return false;
  return Math.abs(Number(answer.value) - Number(recorded)) > 0.001;
}
