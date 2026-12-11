// Student jobs: Junior TA positions and event ushers.
//   Administrators and coordinators post, edit, close and reopen jobs, edit the application
//   questions and review applicants. Students browse open jobs, apply and follow their applications.
import { Button } from "@mui/material";
import React, { useEffect, useRef, useState } from "react";
import {
  ActionIconButton, Badge, Confirm, DetailScreen, Empty, ErrorBox, Field, FilterBar, Loading, Modal, Notice, Panel, Select, Table, Tabs,
  date, idOf, useDetailSelection, useResource,
} from "./components.jsx";
import { PageTitle } from "./App.jsx";
import { Editor } from "./management.jsx";
import { AnswerField, JOB_TYPES, QuestionSetEditor, typeLabel } from "./jobQuestions.jsx";
import { JobApplicants } from "./jobApplicants.jsx";
import { AddToCalendar } from "./personalCalendar.jsx";
import { EventPoster } from "./EventPoster.jsx";
import { jobLocalInput, jobTime, jobTimeRange } from "./jobTime.js";
import "./jobDetails.css";
import "./opportunities.css";

const root = "/jobs";
const STATUSES = ["Open", "Closed"];
const staffRoles = new Set(["administrator", "coordinator"]);
const ACTIVE_APPLICATION = new Set(["Pending", "Under review", "Interview scheduled"]);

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

export function Jobs({ ctx, initialJobId = "", onOpenEvent }) {
  return staffRoles.has(ctx.role)
    ? <ManageJobs ctx={ctx} initialJobId={initialJobId} />
    : <StudentJobs ctx={ctx} initialJobId={initialJobId} onOpenEvent={onOpenEvent} />;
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
        {job.session?.startsAt && <div><dt>Work session (Cairo)</dt><dd>{jobTimeRange(job.session.startsAt, job.session.endsAt)}<br />{job.session.location}</dd></div>}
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
        title="Campus Opportunities"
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
  const [criteria, setCriteria] = useState(record.eligibility || {});
  const [session, setSession] = useState({
    start: jobLocalInput(record.session?.startsAt), end: jobLocalInput(record.session?.endsAt), location: record.session?.location || "",
  });
  const set = (key, value) => setJob(previous => ({ ...previous, [key]: value }));
  const courses = useResource(
    (signal) => linkedEvent ? Promise.resolve(null) : ctx.api("/courses", { signal }),
    [ctx.api, linkedEvent],
  );
  const courseOptions = (courses.data?.data || [])
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((c) => ({ value: c._id, label: `${c.code} · ${c.name}` }));
  const ta = job.type === "junior_ta";
  const today = jobLocalInput(new Date()).slice(0, 10);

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
            ? { course: job.course, eligibility: criteria }
            : { eventName: job.eventName, eventDate: job.eventDate, eventLocation: job.eventLocation }),
          session: Object.values(session).some(Boolean) ? session : null,
        };
        return onSave(body);
      }}
    >
      {linkedEvent && <Notice>Saving posts the job in Campus Opportunities. The event’s audience can see the link once the event is published.</Notice>}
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
      {ta && <fieldset className="opportunity-form-set">
        <legend>Academic eligibility</legend>
        <p className="muted">Configured criteria are mandatory. Lower numeric grades and GPA are better on the GUC scale.</p>
        <label className="personal-calendar-option">
          <input type="checkbox" checked={Boolean(criteria.completedCourse || criteria.maxCourseGrade)} disabled={Boolean(criteria.maxCourseGrade)}
            onChange={event => setCriteria({ ...criteria, completedCourse: event.target.checked })} /> Require completion of the target course
        </label>
        <div className="form-grid">
          {[["maxCourseGrade", "Maximum course grade", 0.7, 4, 0.01], ["maxGpa", "Maximum GPA", 0.7, 5, 0.01],
            ["minSemester", "Minimum semester", 1, 30, 1]].map(([key, label, min, max, step]) => <Field key={key} label={label}>
              <input type="number" value={criteria[key] ?? ""} min={min} max={max} step={step}
                onChange={event => setCriteria({ ...criteria, [key]: event.target.value })} />
            </Field>)}
        </div>
      </fieldset>}
      <fieldset className="opportunity-form-set">
        <legend>Scheduled work session (optional)</legend>
        <p className="muted">Enter a specific campus session in Cairo time to enable timetable checks and calendar export.</p>
        <div className="form-grid">
          <Field label="Session starts"><input type="datetime-local" value={session.start} onChange={event => setSession({ ...session, start: event.target.value })} /></Field>
          <Field label="Session ends"><input type="datetime-local" value={session.end} onChange={event => setSession({ ...session, end: event.target.value })} /></Field>
          <Field label="Session location"><input maxLength={200} value={session.location} onChange={event => setSession({ ...session, location: event.target.value })} /></Field>
        </div>
      </fieldset>
      <Field label="Description" hint={ta ? "Duties, weekly hours and requirements, such as a minimum grade in the course." : "Duties, shift times and dress code."}>
        <textarea required rows={4} maxLength={2000} value={job.description} onChange={(e) => set("description", e.target.value)} />
      </Field>
      <p className="muted">Students apply in the system by answering the {typeLabel(job.type)} application questions.</p>
    </Editor>
  );
}

// ---- Students -----------------------------------------------------------------------------

function OpportunityIcon({ kind }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === 'junior_ta' ? <><path d="m2 9 10-5 10 5-10 5L2 9Zm4 2v6c4 3 8 3 12 0v-6M22 9v7"/></>
      : kind === 'location' ? <><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/></>
      : kind === 'date' ? <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18"/></>
      : kind === 'time' ? <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>
      : <><circle cx="9" cy="7" r="3"/><circle cx="18" cy="8" r="2"/><path d="M2 21v-3a7 7 0 0 1 14 0v3m1-8a5 5 0 0 1 5 5v3"/></>}
  </svg>;
}
const opportunityTitle = job => job.type === 'junior_ta' && job.course?.name ? job.course.name : job.title;
function JobBookmark({ saved, disabled, onClick, label }) {
  return <button type="button" className="opportunity-bookmark" aria-pressed={saved} aria-label={label} disabled={disabled} onClick={onClick}>
    <svg width="18" height="20" viewBox="0 0 24 24" fill={saved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4V3Z"/></svg>
  </button>;
}

function StudentJobs({ ctx, initialJobId, onOpenEvent }) {
  const fromNotification = ctx.notificationTarget?.relatedEntityType === "JobApplication";
  const [tab, setTab] = useState(fromNotification ? "applications" : "jobs");
  const [type, setType] = useState("");
  const [selected, setSelected] = useState(initialJobId);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState("deadline");
  const [saving, setSaving] = useState(false);
  const [savedOverride, setSavedOverride] = useState({});
  const [saveError, setSaveError] = useState(null);
  const detailHeading = useRef(null);
  const choices = useRef(null);
  const list = useResource(signal => ctx.api(root, { signal }), [ctx.api]);
  const saved = useResource(signal => ctx.demo ? Promise.resolve({ jobs: [] }) : ctx.api(`${root}/saved`, { signal }), [ctx.api, ctx.demo]);
  const activeList = tab === "saved" ? saved : list;
  useEffect(() => { if (fromNotification) setTab("applications"); }, [fromNotification, ctx.notificationTarget]);
  useEffect(() => {
    if (selected && window.matchMedia("(max-width: 720px)").matches) detailHeading.current?.focus();
  }, [selected, tab, activeList.loading]);

  const today = jobLocalInput(new Date()).slice(0, 10);
  const isSaved = id => savedOverride[id] ?? Boolean(saved.data?.jobs?.some(item => item._id === id));
  const source = (activeList.data?.jobs || []).filter(item => tab !== "saved" || isSaved(item._id));
  const term = search.trim().toLocaleLowerCase();
  const jobs = source.filter(item =>
    (!ctx.demo || (item.status === "Open" && dateInput(item.deadline) >= today))
    && (!type || item.type === type)
    && (!filter || (item.eligibilityResult?.status || "eligible") === filter)
    && (!term || [item.title, item.course?.code, item.course?.name, item.eventName, item.eventLocation]
      .some(value => value?.toLocaleLowerCase().includes(term)))
  ).sort((a, b) => {
    if (sort === "newest") return (b.createdAt || "").localeCompare(a.createdAt || "");
    if (sort === "matches") {
      const difference = Number(Boolean(matchReason(b))) - Number(Boolean(matchReason(a)));
      if (difference) return difference;
    }
    return String(a.deadline).localeCompare(String(b.deadline));
  });
  const job = jobs.find(item => item._id === selected) || jobs[0];
  const hasSelection = Boolean(selected && selected === job?._id);
  const unavailableLink = Boolean(selected === initialJobId && initialJobId && !activeList.loading && !source.some(item => item._id === initialJobId));

  function chooseTab(value) {
    setTab(value);
    setSelected("");
    setSaveError(null);
  }

  function backToResults() {
    const previous = selected;
    setSelected("");
    requestAnimationFrame(() => {
      [...(choices.current?.querySelectorAll(".opportunity-choice") || [])]
        .find(button => button.dataset.opportunityId === previous)?.focus();
    });
  }

  async function toggleSaved(item) {
    const before = isSaved(item._id);
    setSaveError(null);
    setSaving(true);
    setSavedOverride(previous => ({ ...previous, [item._id]: !before }));
    try {
      await ctx.api(`${root}/${item._id}/saved`, { method: before ? "DELETE" : "PUT" });
      if (tab === "saved" && before && selected === item._id) setSelected("");
      if (!before) saved.reload();
    } catch (failure) {
      setSavedOverride(previous => ({ ...previous, [item._id]: before }));
      setSaveError(failure);
    } finally { setSaving(false); }
  }

  return <>
    <PageTitle title="Campus Opportunities" description="Explore Junior TA positions and event usher jobs." />
    <div className="opportunity-tabs"><Tabs label="Campus Opportunities sections" value={tab} onChange={chooseTab}
      tabs={[["jobs", "Explore opportunities"], ["saved", "Saved jobs"], ["applications", "My applications"]]} /></div>
    {tab === "applications" ? <MyApplications ctx={ctx} onChanged={() => { list.reload(); saved.reload(); }}
      onExplore={() => chooseTab("jobs")} /> : <div className={`opportunity-browser${hasSelection ? " has-selection" : ""}`}>
      <div className="opportunity-filters">
        <Field label="Search opportunities"><input type="search" value={search} placeholder="Title, course or event"
          onChange={event => { setSearch(event.target.value); setSelected(""); }} /></Field>
        <Select label="Job type" empty="All types" value={type} onChange={setType} options={JOB_TYPES} />
        <Select label="Eligibility" empty="All eligibility" value={filter} onChange={setFilter} options={[
          { value: "eligible", label: "Eligible" }, { value: "ineligible", label: "Requirements unmet" },
          { value: "unknown", label: "Record incomplete" },
        ]} />
        <Select label="Sort by" empty={null} value={sort} onChange={setSort} options={[
          { value: "deadline", label: "Soonest deadline" }, { value: "newest", label: "Newest first" },
          { value: "matches", label: "Academic matches first" },
        ]} />
      </div>
      <ErrorBox error={activeList.error || (tab === "jobs" && saved.error) || saveError} />
      {(activeList.error || (tab === "jobs" && saved.error)) && <Button onClick={() => {
        if (activeList.error) activeList.reload();
        if (tab === "jobs" && saved.error) saved.reload();
      }}>Retry loading opportunities</Button>}
      {unavailableLink && <Notice>This opportunity is no longer open.</Notice>}
      {activeList.loading ? <Loading /> : !activeList.error && (job
        ? <div className="opportunity-workspace">
          <ul ref={choices} className="opportunity-results" aria-label={tab === "saved" ? "Saved jobs" : "Open opportunities"}>
            {jobs.map(item => <li key={item._id}>
              <button className="opportunity-choice" type="button" data-opportunity-id={item._id} aria-pressed={job._id === item._id}
                onClick={() => setSelected(item._id)}>
                <span className={`opportunity-type ${item.type}`}><OpportunityIcon kind={item.type}/>{typeLabel(item.type)}</span>
                <strong>{opportunityTitle(item)}</strong>
                {item.type === 'junior_ta' && item.course?.code && <span className="opportunity-course-code">{item.course.code}</span>}
                <small className={item.openForApplications !== false && dateInput(item.deadline) === today ? "opportunity-deadline-today" : undefined}>
                  {item.openForApplications === false ? "Applications closed"
                  : dateInput(item.deadline) === today ? "Closes today" : `Apply by ${day(item.deadline)}`}</small>
                {item.myApplicationStatus && item.myApplicationStatus !== "Withdrawn" && <small className="opportunity-applied">Applied</small>}
                {item.eligibilityResult && <small>{{ eligible: "✓ Eligible to apply", ineligible: "Eligibility requirements not met", unknown: "Eligibility record incomplete" }[item.eligibilityResult.status]}</small>}
              </button>
              {!ctx.demo && <JobBookmark saved={isSaved(item._id)}
                label={`${isSaved(item._id) ? "Remove saved job" : "Save job"}: ${item.title}`}
                disabled={saving || saved.loading || Boolean(saved.error) || (!isSaved(item._id) && item.openForApplications === false)}
                onClick={() => toggleSaved(item)} />}

            </li>)}
          </ul>
          <OpportunityDetails key={job._id} ctx={ctx} job={job} headingRef={detailHeading} onOpenEvent={onOpenEvent}
            saved={isSaved(job._id)} saving={saving || saved.loading || Boolean(saved.error)}
            onBookmark={() => toggleSaved(job)}
            onBack={backToResults}
            onApplied={() => { list.reload(); saved.reload(); chooseTab("applications"); }}
            onApplications={() => chooseTab("applications")} />
        </div>
        : <Empty title={term || type || filter ? "No opportunities match these filters."
          : tab === "saved" ? "No saved jobs yet." : "No open opportunities right now."} />)}
    </div>}
  </>;
}

function OpportunityDetails({ ctx, job, headingRef, onOpenEvent, onBack, onApplied, onApplications, saved, saving, onBookmark }) {
  const [applying, setApplying] = useState(false);
  const applyButton = useRef(null);
  const formHeading = useRef(null);
  useEffect(() => { if (applying) formHeading.current?.focus(); }, [applying]);
  const link = useResource(signal => job.type === "event_usher" && !ctx.demo
    ? ctx.api(`${root}/${job._id}/event`, { signal }) : Promise.resolve(null), [ctx.api, job._id]);
  const result = job.eligibilityResult;
  const applied = Boolean(job.myApplicationStatus && job.myApplicationStatus !== "Withdrawn");
  const canApply = job.openForApplications !== false && (!result || result.status === "eligible");
  return <article className={`opportunity-detail job-summary-panel${applied ? " is-submitted" : ""}`}>
    <Button className="opportunity-mobile-back" onClick={onBack}>Back to opportunities</Button>
    <div className="submitted-opportunity">
    <div className="opportunity-title-row">
      <span className="submitted-icon" aria-hidden="true"><OpportunityIcon kind={job.type}/></span>
      <div className="opportunity-heading"><span className={`opportunity-type ${job.type}`}>{typeLabel(job.type)}</span>
        <h2 tabIndex={-1} ref={headingRef}>{opportunityTitle(job)}</h2>
        {link.data?.event?.organizer && <small>{link.data.event.organizer}</small>}</div>
      {!ctx.demo && <JobBookmark saved={saved} label={saved ? "Remove bookmark" : "Bookmark opportunity"}
        disabled={saving || (!saved && job.openForApplications === false)} onClick={onBookmark}/>}
    </div>
    <dl className="opportunity-facts">
      {job.type === "junior_ta" && job.course?.code && <div><dt><OpportunityIcon kind="junior_ta"/><span className="opportunity-sr-only">Course code</span></dt><dd>{job.course.code}</dd></div>}
      {job.type === "event_usher" && <>
        <div><dt><OpportunityIcon kind="date"/><span className="opportunity-sr-only">Event date</span></dt><dd>{day(job.eventDate)}</dd></div>
        <div><dt><OpportunityIcon kind="location"/><span className="opportunity-sr-only">Location</span></dt><dd>{job.eventLocation || 'To be announced'}</dd></div>
      </>}
      <div className="opportunity-closing"><dt><OpportunityIcon kind="time"/><span className="opportunity-sr-only">Application deadline</span></dt><dd>Apply by {day(job.deadline)}</dd></div>
      {job.session?.startsAt && <div><dt><OpportunityIcon kind="time"/><span className="opportunity-sr-only">Work session (Cairo)</span></dt><dd>{jobTimeRange(job.session.startsAt, job.session.endsAt)}{job.session.location && ` \u00b7 ${job.session.location}`}</dd></div>}
    </dl>
    <div className="opportunity-apply-actions">
      {applied ? <section className="submission-notice" aria-label="Your application status"><div>
        <strong>{({ Pending: 'Pending review', 'Under review': 'Under review', 'Interview scheduled': 'Interview scheduled', Accepted: 'Application accepted', Rejected: 'Application declined' })[job.myApplicationStatus] || job.myApplicationStatus}</strong>
        <p>{({ Pending: "We'll notify you when your application is reviewed.", 'Under review': 'The team is reviewing your application.', 'Interview scheduled': 'View your interview details and respond.', Accepted: 'View your next steps in My applications.', Rejected: 'View the decision in My applications.' })[job.myApplicationStatus]}</p>
        </div><Button size="small" variant="text" onClick={onApplications}>Track application <span aria-hidden="true">&#8594;</span></Button></section>
        : <Button ref={applyButton} variant="contained" disabled={!canApply} aria-expanded={applying}
            aria-controls={applying ? "opportunity-application" : undefined} onClick={() => {
              setApplying(true);
              if (applying) formHeading.current?.focus();
            }}>Apply now</Button>}
      {job.openForApplications === false && <span className="muted">Applications are closed.</span>}
    </div>
    </div>
    <h3>About the opportunity</h3><p className="opportunity-description">{job.description}</p>
    {!result?.checks?.length && <><h3>Eligibility</h3><p>No academic requirements listed.</p></>}
    {result?.checks.length > 0 && <div className="opportunity-eligibility">
      <h3>Academic eligibility</h3>
      {matchReason(job) && <p>{matchReason(job)}</p>}
      <ul>{result.checks.map(check => <li key={check.key}>
        <span><b>{check.label}{check.required !== true ? ` ${check.required}` : ""}</b>
          <small>Your record: {check.actual == null ? "Not on record" : typeof check.actual === "boolean" ? (check.actual ? "Completed" : "Not completed") : check.actual}</small></span>
        <span className="opportunity-result" data-status={check.status}>
          {{ met: "Met", unmet: "Not met", unknown: "Unavailable" }[check.status]}
        </span>
      </li>)}</ul>
      {result.status !== "eligible" && <p className="muted">All required criteria must be met before you can apply.</p>}
    </div>}
    {link.data?.event && onOpenEvent && <section className="opportunity-related-event" aria-label="Related event">
      <EventPoster event={link.data.event} api={ctx.api}/>
      <div><small>Related event</small><strong>{link.data.event.title}</strong><span>{day(job.eventDate)}{job.eventLocation && ` \u00b7 ${job.eventLocation}`}</span></div>
      <Button size="small" className="opportunity-event-link" onClick={() => onOpenEvent(link.data.event._id)}>View event <span aria-hidden="true">&#8594;</span></Button>
    </section>}
    <ScheduleNotice check={job.scheduleCheck} />
    {applying && canApply && !applied && <section id="opportunity-application" aria-labelledby="application-heading">
      <h3 ref={formHeading} tabIndex={-1} id="application-heading">Submit application</h3>
      <ApplyPanel ctx={ctx} job={job} onApplied={onApplied} onCancel={() => {
        setApplying(false);
        applyButton.current?.focus();
      }} />
    </section>}
  </article>;
}

function matchReason(job) {
  if (job.eligibilityResult?.status !== "eligible" || job.scheduleCheck?.status === "conflict") return "";
  return job.scheduleCheck?.status === "clear"
    ? "Your academic record meets the requirements, and the work session fits your processed timetable."
    : "Your academic record meets all the configured requirements.";
}

function ScheduleNotice({ check }) {
  if (!check || check.status === "clear") return null;
  return <Notice kind={check.status === "conflict" ? "warning" : undefined}>
    {check.status === "conflict" ? `This time overlaps your timetable for ${check.courses.join(", ")}.`
      : "Timetable compatibility could not be checked for this time."}
  </Notice>;
}

function ApplyPanel({ ctx, job, onApplied, onCancel }) {
  const questionSets = useResource((signal) => ctx.api(`${root}/questions`, { signal }), [ctx.api]);
  const questions = questionSets.data?.questions?.[job.type] || [];
  const [answers, setAnswers] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // Fill in what the system already knows about the student; they can still change it.
  useEffect(() => {
    if (!questionSets.data) return;
    const known = { fullName: ctx.user?.fullName, email: ctx.user?.email, studentId: ctx.own?.studentId };
    setAnswers(Object.fromEntries(questions.filter((q) => q.prefill && known[q.prefill]).map((q) => [q.id, known[q.prefill]])));
  }, [questionSets.data, job.type]);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await ctx.api(`${root}/${job._id}/apply`, { method: "POST", body: { answers } });
      ctx.notify(result.message);
      onApplied();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="muted">
        Answer the questions below. {job.type === "junior_ta"
          ? "Staff compare your GPA and course grade with your academic record."
          : "If you are selected, you will be invited to a short interview."}
      </p>
      <ErrorBox error={questionSets.error} />
      {questionSets.error && <Button onClick={questionSets.reload}>Retry loading questions</Button>}
      {questionSets.loading ? <Loading /> : answers && !questionSets.error && <form id="student-job-application" onSubmit={submit} className="job-apply-form">
        {questions.map((q) => (
          <AnswerField key={q.id} question={q} value={answers[q.id]}
            onChange={(value) => setAnswers({ ...answers, [q.id]: value })} />
        ))}
        <ErrorBox error={error} />
      </form>}
      <div className="form-actions application-submit-actions">
        <Button disabled={busy} onClick={onCancel}>Cancel</Button>
        {answers && !questionSets.error && <Button form="student-job-application" type="submit" variant="contained" loading={busy}>{ctx.demo ? "Submit sample application" : "Submit application"}</Button>}
      </div>
    </>
  );
}

function MyApplications({ ctx, onChanged, onExplore }) {
  const list = useResource((signal) => ctx.api(`${root}/my-applications`, { signal }), [ctx.api]);
  const [withdrawing, setWithdrawing] = useState(null);
  const [responding, setResponding] = useState(null);
  const [expanded, setExpanded] = useState(ctx.notificationTarget?.relatedEntityId || "");
  const fromNotification = ctx.notificationTarget?.relatedEntityType === "JobApplication"
    ? ctx.notificationTarget.relatedEntityId : "";
  useEffect(() => {
    if (fromNotification) setExpanded(fromNotification);
  }, [fromNotification]);
  useEffect(() => {
    if (fromNotification && list.data) document.getElementById(`application-${fromNotification}`)?.scrollIntoView({ block: "nearest" });
  }, [fromNotification, list.data]);
  const applications = list.data?.applications || [];
  async function respond(application, response, note) {
    const result = await ctx.api(`${root}/applications/${application._id}/interview-response`, {
      method: "PATCH", body: { response, note, interviewAt: application.interview.at },
    });
    ctx.notify(result.message);
    list.reload();
  }
  return <>
    <ErrorBox error={list.error} />
    {list.error && <Button onClick={list.reload}>Retry loading applications</Button>}
    {list.loading ? <Loading /> : !list.error && (applications.length ? <div className="application-list">
      <header className="opportunity-title-row"><h2>My applications</h2>
        <span>{applications.length} {applications.length === 1 ? "application" : "applications"}</span></header>
      {applications.map(application => {
        const { _id, job, status, interview, interviewConflict } = application;
        const futureInterview = status === "Interview scheduled" && interview?.at && new Date(interview.at) > new Date();
        const detailsOpen = expanded === _id;
        return <article className="application-card" id={`application-${_id}`} key={_id}>
          <div className="opportunity-title-row">
            <div><h2>{job?.title || "Job no longer available"}</h2>
              <p className="muted">{job?.type ? `${typeLabel(job.type)} · ` : ""}Applied {day(application.submittedAt)}</p></div>
            <Badge>{status}</Badge>
          </div>
          <ApplicationProgress application={application} />
          {status === "Interview scheduled" && interview?.at && <section className="application-interview">
            <h3>{futureInterview ? "Your upcoming interview" : "Interview"}</h3>
            <p>{jobTime(interview.at)} (Cairo) · {interview.location}</p>
            {interview.response === "confirmed" && <p>Attendance confirmed.</p>}
            {interview.response === "reschedule_requested" && <p>Reschedule requested. Your original interview stays scheduled until staff update it.</p>}
            <ScheduleNotice check={interviewConflict} />
            {futureInterview && <div className="opportunity-apply-actions">
              {interview.response !== "confirmed" && <Button size="small" variant="contained" onClick={() => setResponding({ application, response: "confirmed" })}>Confirm interview</Button>}
              {interview.response !== "reschedule_requested" && <Button size="small" onClick={() => setResponding({ application, response: "reschedule_requested" })}>Request reschedule</Button>}
              <AddToCalendar ctx={ctx} kind="interview" id={_id} />
            </div>}
          </section>}
          {status === "Accepted" && job?.session?.startsAt && <section className="application-interview">
            <h3>Work session</h3><p>{jobTimeRange(job.session.startsAt, job.session.endsAt)} (Cairo) · {job.session.location}</p>
            <ScheduleNotice check={application.sessionConflict} />
            <AddToCalendar ctx={ctx} kind="session" id={_id} />
          </section>}
          {application.decisionNote && <p className="application-note"><b>Staff message</b> {application.decisionNote}</p>}
          <div className="opportunity-apply-actions">
            {["Pending", "Under review"].includes(status) && <AddToCalendar ctx={ctx} kind="application" id={_id} />}
            <Button size="small" aria-expanded={detailsOpen} aria-controls={`application-history-${_id}`}
              onClick={() => setExpanded(detailsOpen ? "" : _id)}>{detailsOpen ? "Hide history" : "View history"}</Button>
            {ACTIVE_APPLICATION.has(status) && <Button size="small" color="error" onClick={() => setWithdrawing(application)}>Withdraw</Button>}
          </div>
          <div id={`application-history-${_id}`} hidden={!detailsOpen}>
            <ApplicationHistory application={application} />
          </div>
        </article>;
      })}
    </div> : <div className="application-empty">
      <Empty title="You have not applied to any jobs yet." />
      <Button onClick={onExplore}>Explore opportunities</Button>
    </div>)}
    {responding?.response === "confirmed" && <Confirm title="Confirm this interview?"
      text={`${jobTime(responding.application.interview.at)} (Cairo) · ${responding.application.interview.location}`}
      confirmLabel="Confirm attendance" color="primary" onClose={() => setResponding(null)}
      onConfirm={() => respond(responding.application, responding.response)} />}
    {responding?.response === "reschedule_requested" && <InterviewRequest
      close={() => setResponding(null)} send={note => respond(responding.application, responding.response, note)} />}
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

function ApplicationProgress({ application }) {
  const { status, history = [] } = application;
  const stage = { Pending: 0, "Under review": 1, "Interview scheduled": 2, Accepted: 3, Rejected: 3 }[status];
  if (stage == null) return null;
  const attempt = history.slice(Math.max(0, history.findLastIndex(item => item.label === "Application resubmitted")));
  const interviewed = attempt.some(item => item.label.startsWith("Interview"));
  return <ol className="application-progress" aria-label="Recruitment progress">
    {["Applied", "Reviewed", "Interview", "Decision"].map((label, index) => {
      const skipped = index === 2 && stage === 3 && !interviewed && !application.interview?.at;
      const completed = index < stage && !skipped;
      return <li key={label} data-reached={completed || stage === index} aria-current={stage === index ? "step" : undefined}>
        <span aria-hidden="true">{completed ? "✓" : skipped ? "–" : index + 1}</span>{label}
      </li>;
    })}
  </ol>;
}

function ApplicationHistory({ application }) {
  const history = application.history?.length ? application.history : [
    { label: "Application submitted", at: application.submittedAt },
    ...(application.status === "Pending" ? [] : [{
      label: application.status, at: application.decidedAt || application.updatedAt, note: application.decisionNote,
    }]),
  ];
  return <ol className="application-history" aria-label="Application history">{history.map((item, index) => <li key={index}>
    <b>{item.label}</b>{item.at && <time dateTime={item.at}>{jobTime(item.at)} (Cairo)</time>}
    {item.note && <p>{item.note}</p>}
  </li>)}</ol>;
}

function InterviewRequest({ close, send }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function submit(event) {
    event.preventDefault();
    if (busy || !note.trim()) return;
    setBusy(true);
    setError(null);
    try { await send(note.trim()); close(); }
    catch (failure) { setError(failure); }
    finally { setBusy(false); }
  }
  return <Modal title="Request a different interview time" onClose={close} busy={busy}>
    <form onSubmit={submit} className="job-apply-form">
      <Field label="Which times work for you?"><textarea required rows={3} maxLength={1000} value={note} onChange={event => setNote(event.target.value)} /></Field>
      <ErrorBox error={error} />
      <Button type="submit" variant="contained" loading={busy} disabled={!note.trim()}>Send request</Button>
    </form>
  </Modal>;
}
