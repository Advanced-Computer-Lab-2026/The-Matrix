// Student jobs: Junior TA positions and event ushers.
//   Administrators and coordinators post, edit, close and reopen jobs, edit the application
//   questions and review applicants. Students browse open jobs, apply and follow their applications.
import { Button } from "@mui/material";
import React, { useEffect, useState } from "react";
import {
  ActionIconButton, Badge, Confirm, DetailScreen, ErrorBox, Field, FilterBar, Loading, Notice, Panel, Select, Table, Tabs,
  date, idOf, useDetailSelection, useResource,
} from "./components.jsx";
import { PageTitle } from "./App.jsx";
import { Editor } from "./management.jsx";
import { AnswerField, JOB_TYPES, QuestionSetEditor, typeLabel } from "./jobQuestions.jsx";
import { JobApplicants } from "./jobApplicants.jsx";
import "./jobDetails.css";

const root = "/jobs";
const STATUSES = ["Open", "Closed"];
const staffRoles = new Set(["administrator", "coordinator"]);
const ACTIVE_APPLICATION = new Set(["Pending", "Interview scheduled"]);

// Deadlines and event dates are whole days, stored at midnight UTC.
const day = (value) => value
  ? new Date(value).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: "UTC" })
  : "—";
const dateInput = (value) => (value ? String(value).slice(0, 10) : "");
const courseText = (course) => (course ? `${course.code} · ${course.name}` : "Unavailable");
const jobSummary = (job) => job?.type === "junior_ta"
  ? courseText(job.course)
  : <>{job?.eventName}<small>{day(job?.eventDate)} · {job?.eventLocation}</small></>;

function query(filters) {
  const text = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  return text ? `?${text}` : "";
}

export function Jobs({ ctx, initialJobId = "" }) {
  return staffRoles.has(ctx.role)
    ? <ManageJobs ctx={ctx} initialJobId={initialJobId} />
    : <StudentJobs ctx={ctx} initialJobId={initialJobId} />;
}

function JobOverview({ job, onEdit }) {
  const ta = job.type === "junior_ta";
  return <>
    <PageTitle title={job.title} description={typeLabel(job.type)} status={onEdit ? job.status : undefined}
      action={onEdit && <Button variant="outlined" aria-haspopup="dialog" onClick={onEdit}>Edit job</Button>} />
    <Panel title="Job details" className="job-card job-summary-panel">
      <dl className="job-facts job-summary-facts">
        {ta ? <div><dt>Course</dt><dd>{courseText(job.course)}</dd></div> : <>
          <div><dt>Event</dt><dd>{job.eventName}</dd></div>
          <div><dt>Event date</dt><dd>{day(job.eventDate)}</dd></div>
          <div><dt>Location</dt><dd>{job.eventLocation}</dd></div>
        </>}
        <div><dt>Apply by</dt><dd>{day(job.deadline)}</dd></div>
        {onEdit && <div><dt>Posted by</dt><dd>{job.createdBy?.fullName || "Unavailable"}</dd></div>}
      </dl>
      <div className="job-description">
        <h3>Description</h3>
        <p>{job.description}</p>
      </div>
    </Panel>
  </>;
}

// ---- Staff --------------------------------------------------------------------------------

function ManageJobs({ ctx, initialJobId }) {
  const [tab, setTab] = useState("jobs");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState(null);
  const [changing, setChanging] = useState(null);
  const [selected, setSelected] = useDetailSelection(initialJobId);
  const list = useResource(
    (signal) => ctx.api(root + query({ type, status }), { signal }),
    [ctx.api, type, status],
  );
  const jobs = list.data?.jobs || [];
  const job = jobs.find((j) => j._id === selected);

  async function save(body) {
    const result = await ctx.api(root + (editing._id ? `/${editing._id}` : ""), {
      method: editing._id ? "PUT" : "POST",
      body,
    });
    ctx.notify(result.message);
    list.reload();
  }
  async function changeStatus() {
    const next = changing.status === "Open" ? "Closed" : "Open";
    const result = await ctx.api(`${root}/${changing._id}/status`, { method: "PATCH", body: { status: next } });
    ctx.notify(result.message);
    list.reload();
  }

  return <>
    <div hidden={Boolean(selected)}>
      <PageTitle
        title="Jobs"
        description="Post Junior TA and event usher jobs, choose the questions students answer, and review applicants."
        action={tab === "jobs" && <Button variant="contained" onClick={() => setEditing({})}>Post job</Button>}
      />
      <Tabs label="Jobs sections" value={tab} onChange={setTab}
        tabs={[["jobs", "Posted jobs"], ["questions", "Application questions"]]} />
      {tab === "questions" ? <QuestionSetEditor ctx={ctx} /> : <Panel title="Posted jobs">
        <FilterBar label="Job filters" activeCount={[type, status].filter(Boolean).length}
          moreCount={Number(Boolean(status))} onClear={() => { setType(""); setStatus(""); }}
          more={<Select label="Status" empty="All statuses" value={status} onChange={setStatus} options={STATUSES} />}>
          <Select label="Job type" empty="All job types" value={type} onChange={setType} options={JOB_TYPES} />
        </FilterBar>
        <ErrorBox error={list.error} />
        {list.loading ? <Loading /> : <Table label="Posted jobs" rows={jobs} onOpenRow={(row) => setSelected(row._id)}
          empty={type || status ? "No jobs match these filters." : "No jobs have been posted yet."}
          columns={[
            { label: "Job", render: (j) => <><b>{j.title}</b><small>{typeLabel(j.type)}</small></> },
            { label: "Course or event", hideOnMobile: true, render: jobSummary },
            { label: "Applicants", render: (j) => <>
              {j.applicants?.total ?? 0}
              {j.applicants?.pending > 0 && <small>{j.applicants.pending} to review</small>}
            </> },
            { label: "Apply by", hideOnMobile: true, render: (j) => day(j.deadline) },
            { label: "Status", render: (j) => <Badge>{j.status}</Badge> },
            { label: "Actions", render: (j) => (
              <div className="inline-actions">
                <ActionIconButton icon="edit" label={`Edit job ${j.title}`} aria-haspopup="dialog" onClick={() => setEditing(j)} />
                <Button variant="outlined" size="small" color={j.status === "Open" ? "error" : "primary"}
                  aria-haspopup="dialog" onClick={() => setChanging(j)}>
                  {j.status === "Open" ? "Close" : "Reopen"}
                </Button>
              </div>
            ) },
          ]} />}
      </Panel>}
    </div>
    {selected && (list.loading || list.error || !job
      ? <DetailScreen title="Job" backLabel="Back to jobs" onBack={() => setSelected("")}>
          {list.loading ? <Loading /> : list.error ? <ErrorBox error={list.error} /> :
            <Notice>This job is no longer available.</Notice>}
        </DetailScreen>
      : <JobApplicants ctx={ctx} job={job} onBack={() => { setSelected(""); list.reload(); }}>
          <JobOverview job={job} onEdit={() => setEditing(job)} />
        </JobApplicants>)}
    {editing && <JobEditor ctx={ctx} record={editing} onClose={() => setEditing(null)} onSave={save} />}
    {changing && <Confirm
      title={changing.status === "Open" ? "Close this job?" : "Reopen this job?"}
      text={changing.status === "Open"
        ? `Students will no longer see "${changing.title}" or be able to apply. You can reopen it before its deadline.`
        : `Students will see "${changing.title}" again and can apply until ${day(changing.deadline)}.`}
      confirmLabel={changing.status === "Open" ? "Close job" : "Reopen job"}
      color={changing.status === "Open" ? "error" : "primary"}
      onConfirm={changeStatus}
      onClose={() => setChanging(null)} />}
  </>;
}

const emptyJob = {
  type: "junior_ta", title: "", description: "", course: "", eventName: "", eventDate: "", eventLocation: "",
  deadline: "",
};

export function JobEditor({ ctx, record, onClose, onSave, linkedEvent = false }) {
  const [job, setJob] = useState({
    ...emptyJob,
    ...record,
    course: idOf(record.course),
    eventDate: dateInput(record.eventDate),
    deadline: dateInput(record.deadline),
  });
  const set = (key, value) => setJob({ ...job, [key]: value });
  const courses = useResource(
    (signal) => linkedEvent ? Promise.resolve(null) : ctx.api("/courses", { signal }),
    [ctx.api, linkedEvent],
  );
  const courseOptions = (courses.data?.data || [])
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((c) => ({ value: c._id, label: `${c.code} · ${c.name}` }));
  const ta = job.type === "junior_ta";
  const today = new Date().toISOString().slice(0, 10);

  return (
    <Editor
      title={linkedEvent ? "Post usher job" : record._id ? "Edit job" : "Post job"}
      onClose={onClose}
      onSave={() => {
        if (!ta && job.eventDate && job.deadline > job.eventDate) {
          throw new Error("The application deadline must be on or before the event date.");
        }
        const body = {
          type: job.type, title: job.title, description: job.description,
          deadline: job.deadline,
          ...(ta
            ? { course: job.course }
            : { eventName: job.eventName, eventDate: job.eventDate, eventLocation: job.eventLocation }),
        };
        return onSave(body);
      }}
    >
      {linkedEvent && <Notice>Saving posts the job in Jobs. The event’s audience can see the link once the event is published.</Notice>}
      <div className="form-grid">
        {!linkedEvent && <Select label="Job type" required value={job.type} onChange={(v) => set("type", v)}
          options={JOB_TYPES} empty="Select a job type" />}
        <Field label="Job title">
          <input required maxLength={120} value={job.title} onChange={(e) => set("title", e.target.value)}
            placeholder={ta ? "Junior TA – Introduction to Computer Science" : "Ushers for Open Day"} />
        </Field>
        {ta
          ? <Select label="Course" required value={job.course} onChange={(v) => set("course", v)}
              options={courseOptions} empty={courses.loading ? "Loading courses…" : "Select a course"} />
          : <>
              <Field label="Event name">
                <input required readOnly={linkedEvent} maxLength={120} value={job.eventName} onChange={(e) => set("eventName", e.target.value)} />
              </Field>
              <Field label="Event date">
                <input required readOnly={linkedEvent} type="date" min={today} value={job.eventDate} onChange={(e) => set("eventDate", e.target.value)} />
              </Field>
              <Field label="Event location">
                <input required maxLength={120} value={job.eventLocation} onChange={(e) => set("eventLocation", e.target.value)} />
              </Field>
            </>}
        <Field label="Apply by" hint="Students stop seeing the job after this day.">
          <input required type="date" min={record._id ? undefined : today} value={job.deadline}
            onChange={(e) => set("deadline", e.target.value)} />
        </Field>
      </div>
      <ErrorBox error={courses.error} />
      <Field label="Description" hint={ta ? "Duties, weekly hours and requirements, such as a minimum grade in the course." : "Duties, shift times and dress code."}>
        <textarea required rows={4} maxLength={2000} value={job.description} onChange={(e) => set("description", e.target.value)} />
      </Field>
      <p className="muted">Students apply in the system by answering the {typeLabel(job.type)} application questions.</p>
    </Editor>
  );
}

// ---- Students -----------------------------------------------------------------------------

function StudentJobs({ ctx, initialJobId }) {
  const fromNotification = ctx.notificationTarget?.relatedEntityType === "JobApplication";
  const [tab, setTab] = useState(fromNotification ? "applications" : "jobs");
  const [type, setType] = useState("");
  const [selected, setSelected] = useDetailSelection(initialJobId);
  useEffect(() => { if (fromNotification) { setTab("applications"); setSelected(""); } }, [ctx.notificationTarget]);
  const list = useResource(
    (signal) => ctx.api(root + query({ type }), { signal }),
    [ctx.api, type],
  );
  // The API already hides closed and expired jobs from students; the sample preview does not.
  const today = new Date().toISOString().slice(0, 10);
  const openJobs = list.data?.jobs || [];
  const jobs = ctx.demo ? openJobs.filter((j) => j.status === "Open" && dateInput(j.deadline) >= today) : openJobs;
  const job = jobs.find((j) => j._id === selected);

  return <>
    <div hidden={Boolean(selected)}>
      <PageTitle title="Jobs" description="Apply for Junior TA positions and event usher jobs, and follow your applications." />
      <Tabs label="Jobs sections" value={tab} onChange={setTab}
        tabs={[["jobs", "Open jobs"], ["applications", "My applications"]]} />
      {tab === "applications" ? <MyApplications ctx={ctx} onChanged={list.reload} /> : <Panel title="Open jobs">
        <FilterBar label="Job filters" activeCount={Number(Boolean(type))} onClear={() => setType("")}>
          <Select label="Job type" empty="All job types" value={type} onChange={setType} options={JOB_TYPES} />
        </FilterBar>
        <ErrorBox error={list.error} />
        {list.loading ? <Loading /> : <Table label="Open jobs" rows={jobs} onOpenRow={(row) => setSelected(row._id)}
          empty={type ? "No open jobs of this type right now." : "There are no open jobs right now. Check again later."}
          columns={[
            { label: "Job", render: (j) => <><b>{j.title}</b><small>{typeLabel(j.type)}</small></> },
            { label: "Course or event", hideOnMobile: true, render: jobSummary },
            { label: "Apply by", render: (j) => day(j.deadline) },
            { label: "Your application", render: (j) => ACTIVE_APPLICATION.has(j.myApplicationStatus)
              ? <Badge>{j.myApplicationStatus}</Badge>
              : j.myApplicationStatus === "Rejected" ? <Badge>Rejected</Badge> : "Not applied" },
          ]} />}
      </Panel>}
    </div>
    {selected && <DetailScreen title={job?.title || "Job"} backLabel="Back to jobs" onBack={() => setSelected("")}>
      {list.loading ? <Loading /> : list.error ? <ErrorBox error={list.error} /> : !job
        ? <Notice>This job is no longer available.</Notice> : <>
        <JobOverview job={job} />
        <ApplyPanel ctx={ctx} job={job} onApplied={() => { list.reload(); }} onShowApplications={() => { setSelected(""); setTab("applications"); }} />
      </>}
    </DetailScreen>}
  </>;
}

function ApplyPanel({ ctx, job, onApplied, onShowApplications }) {
  const questionSets = useResource((signal) => ctx.api(`${root}/questions`, { signal }), [ctx.api]);
  const questions = questionSets.data?.questions?.[job.type] || [];
  const [answers, setAnswers] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(false);

  // Fill in what the system already knows about the student; they can still change it.
  useEffect(() => {
    if (!questionSets.data) return;
    const known = { fullName: ctx.user?.fullName, email: ctx.user?.email, studentId: ctx.own?.studentId };
    setAnswers(Object.fromEntries(questions.filter((q) => q.prefill && known[q.prefill]).map((q) => [q.id, known[q.prefill]])));
  }, [questionSets.data, job.type]);

  if (ACTIVE_APPLICATION.has(job.myApplicationStatus) || sent) {
    return <Panel title="Your application">
      <Notice kind="success" action={<Button color="inherit" size="small" onClick={onShowApplications}>My applications</Button>}>
        You applied to this job. Status: <b>{sent ? "Pending" : job.myApplicationStatus}</b>. You will get a notification when it is reviewed.
      </Notice>
    </Panel>;
  }
  if (job.myApplicationStatus === "Rejected") {
    return <Panel title="Your application">
      <Notice>Your application for this job was not selected.</Notice>
    </Panel>;
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await ctx.api(`${root}/${job._id}/apply`, { method: "POST", body: { answers } });
      ctx.notify(result.message);
      setSent(true);
      onApplied();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Apply for this job">
      <p className="muted">
        Answer the questions below. {job.type === "junior_ta"
          ? "Staff compare your GPA and course grade with your academic record."
          : "If you are selected, you will be invited to a short interview."}
      </p>
      <ErrorBox error={questionSets.error} />
      {!answers ? <Loading /> : <form onSubmit={submit} className="job-apply-form">
        {questions.map((q) => (
          <AnswerField key={q.id} question={q} value={answers[q.id]}
            onChange={(value) => setAnswers({ ...answers, [q.id]: value })} />
        ))}
        <ErrorBox error={error} />
        <div className="form-actions">
          <Button type="submit" variant="contained" loading={busy}>Send application</Button>
        </div>
      </form>}
    </Panel>
  );
}

function MyApplications({ ctx, onChanged }) {
  const list = useResource((signal) => ctx.api(`${root}/my-applications`, { signal }), [ctx.api]);
  const [withdrawing, setWithdrawing] = useState(null);
  return <>
    <Panel title="My applications">
      <p className="muted">When you are invited to an interview, its date, time and place appear here and in your notifications.</p>
      <ErrorBox error={list.error} />
      {list.loading ? <Loading /> : <Table label="My applications" rows={list.data?.applications || []}
        empty="You have not applied to any jobs yet."
        columns={[
          { label: "Job", render: (a) => <><b>{a.job?.title || "Job no longer available"}</b><small>{typeLabel(a.job?.type)}</small></> },
          { label: "Status", render: (a) => <Badge>{a.status}</Badge> },
          { label: "Interview", render: (a) => a.interview?.at
            ? <><b>{date(a.interview.at)}</b><small>{a.interview.location}</small></>
            : "—" },
          { label: "Note from staff", hideOnMobile: true, render: (a) => a.decisionNote || "—" },
          { label: "Applied", hideOnMobile: true, render: (a) => date(a.submittedAt) },
          { label: "Actions", render: (a) => ACTIVE_APPLICATION.has(a.status)
            ? <Button variant="outlined" size="small" color="error" aria-haspopup="dialog" onClick={() => setWithdrawing(a)}>Withdraw</Button>
            : "—" },
        ]} />}
    </Panel>
    {withdrawing && <Confirm title="Withdraw this application?"
      text={`Your application for "${withdrawing.job?.title}" will be withdrawn${withdrawing.status === "Interview scheduled" ? " and your interview cancelled" : ""}. You can apply again before the deadline.`}
      confirmLabel="Withdraw application"
      onClose={() => setWithdrawing(null)}
      onConfirm={async () => {
        const result = await ctx.api(`${root}/applications/${withdrawing._id}/withdraw`, { method: "PATCH" });
        ctx.notify(result.message);
        list.reload();
        onChanged();
      }} />}
  </>;
}
