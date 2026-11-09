import { Autocomplete, Button, TextField } from "@mui/material";
import React, { useEffect, useState } from "react";
import { DetailScreen, useDetailSelection, Badge, ErrorBox, Field, Loading, Modal, Notice, Panel, Select, Table, date, idOf, pretty, useResource } from "./components.jsx";

const caseOptions = [
  { value: "first_makeup", label: "First makeup eligibility" },
  { value: "second_makeup", label: "Second makeup eligibility (one or two failed courses)" },
  { value: "deferral_hours", label: "Deferral: more than 157 completed hours" },
];
const termOptions = terms => terms.map(t => ({ value: t._id, label: `${t.season} ${t.academicYear}` }));

// Display arithmetic only. Eligibility and settled approvals come from the draft API.
export function draftCreditBudget(selected, allowance, project = false) {
  if (selected.some(o => o.course?.creditHours == null || !Number.isFinite(Number(o.course.creditHours)) || Number(o.course.creditHours) < 0)) {
    return { selectedHours: null, allowedHours: null, extraHours: null, approvedExtraHours: null,
      remainingHours: null, uncoveredHours: null, canSave: false,
      issue: "Credit hours cannot be calculated because a selected course has missing or invalid catalogue information." };
  }
  const selectedHours = selected.reduce((sum, o) => sum + Number(o.course.creditHours), 0);
  const settledExtra = selected.reduce((sum, o) => {
    const approved = Number(o.approvedExtraHours || 0), hours = Number(o.course.creditHours);
    return sum + (project && approved < hours ? 0 : Math.min(hours, approved));
  }, 0);
  const maximum = Number(allowance.maximumApprovedTotal ?? allowance.allowed);
  const allowedHours = Math.min(project ? settledExtra : Number(allowance.allowed) + settledExtra, maximum, 34);
  const draftLimit = project ? Math.min(34, Math.max(Number(allowance.allowed), maximum)) : allowedHours;
  return { selectedHours, allowedHours,
    extraHours: project ? selectedHours : Math.max(0, selectedHours - Number(allowance.allowed)),
    approvedExtraHours: project ? allowedHours : Math.max(0, allowedHours - Number(allowance.allowed)),
    remainingHours: Math.max(0, allowedHours - selectedHours), uncoveredHours: Math.max(0, selectedHours - allowedHours),
    canSave: selectedHours <= draftLimit && !(project && allowance.probation && selected.length) };
}

export function selectedDraftOfferings(courses, data) {
  return courses.map(item => (data?.offerings || []).find(o => idOf(o) === idOf(item.offering)) ||
    (data?.savedCourseDetails || []).find(o => idOf(o) === idOf(item.offering)) || { _id: idOf(item.offering), course: null });
}

export function restoredDraftSelections(data, studentId, term) {
  if (!data || data.studentId !== studentId || idOf(data.term) !== term) return null;
  return (data.schedule?.courses || []).map(item => ({ offering: idOf(item.offering),
    selectedSlots: (item.selectedSlots || []).map(idOf) }));
}

export function DraftSaveHelp() {
  return <Notice>You can save an incomplete draft and continue editing it later. Saved courses and teaching-group selections are restored when you return to this student and academic term. Complete outstanding items before sending the schedule for student review.</Notice>;
}

export function DraftCreditHours({ budget, allowance, project }) {
  const hours = value => value == null ? "Unavailable" : `${value} hours`;
  return <Panel title="Credit hours">
    <div aria-live="polite" aria-atomic="true">
      <dl className="draft-credit-grid">
        {[["Selected credit hours", budget.selectedHours], ["Allowed credit hours", budget.allowedHours],
          ["Extra credit hours", budget.extraHours], ["Remaining credit hours", budget.remainingHours]].map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd>{hours(value)}</dd></div>)}
      </dl>
      {budget.issue ? <Notice>{budget.issue}</Notice> : <>
        <p>Base allowance: {hours(allowance.allowed)}. Approved and settled extra hours applied: {hours(budget.approvedExtraHours)}.</p>
        {budget.uncoveredHours > 0 && <Notice>{budget.uncoveredHours} selected hours are not covered by the current allowance and settled approvals.</Notice>}
      </>}
    </div>
    <details className="draft-explanation"><summary>How credit hours are calculated</summary><p>{project ? "All bachelor-project companion hours count as extra hours." : "Extra credit hours are selected hours above the base allowance."} Allowed hours include only matching approved extra hours with completed payment or an accepted payment deferral. Pending requests and approval alone do not increase the allowance.</p></details>
  </Panel>;
}

export function CourseRemovalButton({ course, onRequest, pending = false, disabled = false }) {
  return <Button type="button" size="small" variant="outlined" disabled={disabled || pending}
    aria-label={pending ? `Removal requested for ${course.code}` : `Request removal of ${course.code}`}
    onClick={() => onRequest(course)}>{pending ? "Removal requested" : "Request removal"}</Button>;
}

export function MandatoryRemovalForm({ course, onSubmit, busy, error, onCancel }) {
  const [removalCase, setRemovalCase] = useState("");
  const [reason, setReason] = useState("");
  return <form onSubmit={e => { e.preventDefault(); onSubmit({ course: course._id, removalCase, reason: reason.trim() }); }}>
    <p className="draft-removal-course"><strong>{course.code}</strong><span>{course.name}</span></p>
    <p>The Coordinator must approve this request before the course is removed. Your current selections stay in place.</p>
    <Select required label="Reason category" value={removalCase} onChange={setRemovalCase} options={caseOptions} disabled={busy} />
    <Field label="Explain the request" hint="Include the academic reason the Coordinator should consider.">
      <textarea required rows={4} maxLength={5000} value={reason} onChange={e => setReason(e.target.value)} disabled={busy} />
    </Field>
    <ErrorBox error={error} />
    <div className="form-actions">
      <Button type="button" disabled={busy} onClick={onCancel}>Cancel</Button>
      <Button variant="contained" type="submit" disabled={busy || !reason.trim() || !removalCase}>{busy ? "Submitting…" : "Submit removal request"}</Button>
    </div>
  </form>;
}

export function MandatoryDraftCourses({ courses, selected, onRequestRemoval, pendingRemovals = new Set(), busy = false }) {
  const selectedIds = new Set(selected.map(o => idOf(o.course)));
  return <Panel title="1. Review mandatory courses">
    <p>Failed and unattended courses are selected first and count toward the allowance. Approved removals are excluded.</p>
    <Table rows={courses} empty="No mandatory courses remain for this term." columns={[
      { label: "Course", render: c => `${c.code} · ${c.name}` },
      { label: "Hours", render: c => c.creditHours ?? "Unavailable" },
      { label: "Academic record", render: c => (c.academicStatuses || []).map(pretty).join(", ") },
      { label: "Selection", render: c => selectedIds.has(c._id) ? "Selected" : "Not selected" },
      { label: "Review", render: c => c.eligibilityIssues?.length ? c.eligibilityIssues.join("; ") : "Select using the course offering selector below" },
      ...(onRequestRemoval ? [{ label: "Action", render: c => <CourseRemovalButton course={c} onRequest={onRequestRemoval} pending={pendingRemovals.has(c._id)} disabled={busy} /> }] : []),
    ]} />
  </Panel>;
}

// The server owns academic eligibility. These helpers only apply draft editing rules.
export function eligibleDraftOfferings(offerings, courses) {
  return offerings.filter(o => o.eligibilityIssues.length === 0 && !courses.some(c => idOf(c.offering) === idOf(o)))
    .sort((a, b) => Number(b.mandatory) - Number(a.mandatory) || a.course.code.localeCompare(b.course.code));
}

export function draftAdditionIssue(offering, selected, missingMandatory, project) {
  if (!offering) return "";
  if (missingMandatory && !offering.mandatory) return "Select all mandatory courses before adding this course.";
  if (project && (selected.length >= 4 || selected.filter(o => o.companionCategory === offering.companionCategory).length >= 2)) {
    return "The bachelor-project companion limit for this course category has been reached.";
  }
  return "";
}

export function EligibleCoursesInfo({ offerings, summary, missingMandatory }) {
  const otherCount = offerings.filter(o => !o.mandatory).length;
  return <>
    <p>Other eligible courses available to select: {otherCount}. Mandatory courses available to select: {offerings.length - otherCount}.</p>
    {missingMandatory && otherCount > 0 && <Notice>You can view other eligible courses in the selector. Select all mandatory courses before adding them.</Notice>}
    {!offerings.length && <Notice>{!summary?.publishedOfferings
      ? "No published course offerings are available in the selected term."
      : summary.eligibleOfferings > 0 ? "All eligible offerings are already selected in this draft."
        : "No eligible offerings were found for this student in the selected term. Review the exclusions below."}</Notice>}
    {summary && <details>
      <summary>Course eligibility review</summary>
      <p>{summary.catalogueCourses} courses in the catalogue; {summary.publishedOfferings} published offerings in this term; {summary.eligibleOfferings} academically eligible offerings before draft selections.</p>
      <ul>{summary.exclusionReasons.map(({ reason, count }) => <li key={reason}>{reason}: {count}</li>)}</ul>
      <p>A course may have more than one exclusion reason. Course availability is based on the selected term, curriculum and recorded results.</p>
    </details>}
  </>;
}

export function DraftPreferences({ preferences }) {
  const items = preferences?.preferences || [];
  const submitted = items.length > 0 || Boolean(preferences?.note?.trim()) || Boolean(preferences?.submittedAt);
  return <Panel title="Submitted scheduling preferences">
    {!submitted ? <Notice>No scheduling preferences submitted. You can create and edit this draft without them.</Notice> : <>
      <p>Preferences guide scheduling when feasible; academic rules and available teaching groups take priority.</p>
      <p>Last updated: {date(preferences.lastUpdatedAt || preferences.submittedAt)}</p>
      {preferences.note && <p>Student note: {preferences.note}</p>}
      {items.map((preference, index) => <p key={preference._id || index}>
        Priority {preference.priority}: {pretty(preference.type)} · {[
          preference.course?.code && `${preference.course.code}${preference.course.name ? ` — ${preference.course.name}` : ""}`,
          preference.day, preference.startTime && `${preference.startTime}–${preference.endTime}`,
          preference.groupNumber && `Group ${preference.groupNumber}`,
        ].filter(Boolean).join(" · ")}
      </p>)}
    </>}
  </Panel>;
}

export function AdvisingDraft({ student, ctx, initialTerm = "" }) {
  const [term, setTerm] = useState(initialTerm);
  const [courses, setCourses] = useState([]);
  const [offering, setOffering] = useState("");
  const [removalCourse, setRemovalCourse] = useState(null);
  const [removalError, setRemovalError] = useState(null);
  const [requestedRemovals, setRequestedRemovals] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const terms = useResource(signal => ctx.demo ? Promise.resolve({ terms: [] }) : ctx.api("/terms", { signal }), [ctx.api, ctx.demo]);
  useEffect(() => {
    const active = (terms.data?.terms || []).filter(t => t.isActive);
    if (!term && active.length === 1) setTerm(active[0]._id);
  }, [terms.data, term]);
  const path = `/students/${encodeURIComponent(student.studentId)}/advising-draft`;
  const draft = useResource(signal => term && !ctx.demo ? ctx.api(`${path}?term=${encodeURIComponent(term)}`, { signal }) : Promise.resolve(null), [ctx.api, ctx.demo, path, term]);
  useEffect(() => {
    setCourses([]);
    setOffering(""); setRemovalCourse(null); setRemovalError(null); setError(null);
  }, [path, term]);
  useEffect(() => {
    const restored = restoredDraftSelections(draft.data, student.studentId, term);
    // Loading, failures and stale student/term responses are not empty drafts.
    if (restored === null) return;
    setCourses(restored);
    setOffering(""); setError(null);
  }, [draft.data, student.studentId, term]);
  const data = draft.data?.studentId === student.studentId && idOf(draft.data?.term) === term ? draft.data : null;
  const offerings = data?.offerings || [];
  const selected = selectedDraftOfferings(courses, data);
  const mandatoryIds = new Set((data?.mandatoryCourses || []).map(c => c._id));
  const missingMandatory = [...mandatoryIds].some(id => !selected.some(o => idOf(o.course) === id));
  const project = data?.schedule?.bachelorProject;
  const coreCount = selected.filter(o => o.companionCategory === "core").length;
  const humanitiesCount = selected.filter(o => o.companionCategory === "humanities").length;
  const availableOfferings = eligibleDraftOfferings(offerings, courses);
  const editable = !data?.schedule || data.schedule.status === "Draft";
  const budget = data ? draftCreditBudget(selected, data.allowance, Boolean(project)) : null;
  const nextOffering = availableOfferings.find(o => o._id === offering);
  const additionIssue = draftAdditionIssue(nextOffering, selected, missingMandatory, project);
  const canAdd = nextOffering && !additionIssue && draftCreditBudget([...selected, nextOffering], data.allowance, Boolean(project)).canSave;
  const pendingRemovals = new Set((data?.mandatoryCourses || []).filter(c => requestedRemovals.has(`${student.studentId}:${term}:${c._id}`)).map(c => c._id));
  const dirty = data && JSON.stringify(courses) !== JSON.stringify(restoredDraftSelections(data, student.studentId, term));
  function openRemoval(course) {
    if (ctx.role !== "advisor" || !mandatoryIds.has(course._id)) return;
    setRemovalError(null); setRemovalCourse(course);
  }
  async function requestRemoval(body) {
    setBusy(true); setRemovalError(null);
    try {
      await ctx.api(`/workflow-requests/mandatory-removals/${encodeURIComponent(student.studentId)}`, { method: "POST", body: { term, ...body } });
      setRequestedRemovals(previous => new Set([...previous, `${student.studentId}:${term}:${body.course}`]));
      setRemovalCourse(null); ctx.notify("Removal request submitted. The Coordinator will review it before the mandatory requirement changes.");
    } catch (failure) { setRemovalError(failure); } finally { setBusy(false); }
  }
  async function save() {
    if (!data || !editable || busy) return;
    setBusy(true); setError(null);
    try {
      const response = await ctx.api(path, { method: "PUT", body: { term, courses, version: data.schedule?.version || 0, policyVersion: data.policyVersion } });
      ctx.notify(response.created ? "Open draft created. You can continue editing it later." : "Draft saved. Your selections are preserved so you can continue later."); draft.reload(); ctx.reloadStudents();
    } catch (e) { setError(e); } finally { setBusy(false); }
  }
  return <div className="draft-workspace">
    <Panel title="Build a draft schedule">
      <p className="draft-intro">Choose courses, assign teaching groups, and save your progress. You can finish the schedule later.</p>
      {ctx.demo && <Notice>Sign in to use the live advising workflow.</Notice>}
      <div className="draft-term-row">
        <Select label="Academic term" value={term} onChange={setTerm} options={termOptions(terms.data?.terms || [])} disabled={busy} />
        {data && <div className="draft-status"><Badge>{data.schedule?.status || "Not saved yet"}</Badge><span>{dirty ? "Unsaved changes" : data.schedule ? "All changes saved" : "Create your first draft below"}</span></div>}
      </div>
      {!ctx.demo && !terms.loading && !term && <Notice>{terms.data?.terms?.length
        ? "Select an academic term to create an open draft or continue a saved draft."
        : "No academic terms are configured. An Administrator must create a term before a draft can be created."}</Notice>}
      <ErrorBox error={terms.error || draft.error || error} retry={draft.reload} />
      {draft.loading && <Loading />}
    </Panel>
      {data && <>
        <DraftCreditHours budget={budget} allowance={data.allowance} project={project} />
        {data.schedule?.bachelorProject && <Notice>Bachelor project · {data.schedule.bachelorProject.season}. Select at most two core courses and two permitted humanities. All companion hours require approval and settlement before assigning teaching groups or sending for review.</Notice>}
        {project && <p>Companion courses: {selected.length}/4 · Core: {coreCount}/2 · Humanities: {humanitiesCount}/2</p>}
        {!editable && <Notice>This schedule must be reopened before editing.</Notice>}
        <details className="draft-disclosure"><summary>Student scheduling preferences <span>Optional guidance</span></summary><DraftPreferences preferences={data.preferences} /></details>
        <MandatoryDraftCourses courses={data.mandatoryCourses || []} selected={selected}
          onRequestRemoval={ctx.role === "advisor" ? openRemoval : undefined} pendingRemovals={pendingRemovals} busy={busy} />
        <Panel title="2. Add courses to the draft">
        <p>Search by course code or name. Add the mandatory courses first, then choose any other eligible courses.</p>
        <div className="draft-course-picker">
          <Autocomplete options={availableOfferings} value={nextOffering || null} onChange={(_event, value) => setOffering(value?._id || "")}
            getOptionLabel={o => `${o.course.code} · ${o.course.name}${o.mandatory ? " (mandatory)" : ""}`}
            isOptionEqualToValue={(a, b) => a._id === b._id} disabled={busy || draft.loading || !availableOfferings.length}
            noOptionsText="No matching eligible courses" renderInput={params => <TextField {...params} label="Find an eligible course" placeholder="Type a course code or name" />} />
          <Button variant="outlined" type="button" disabled={!editable || busy || !canAdd} onClick={() => { if (canAdd) { setCourses([...courses, { offering, selectedSlots: [] }]); setOffering(""); } }}>Add to draft</Button>
        </div>
        {nextOffering && <p>{nextOffering.course.code}: {nextOffering.course.creditHours} credit hours{nextOffering.mandatory ? " · Mandatory" : " · Other eligible course"}</p>}
        {missingMandatory && <p className="draft-inline-hint">Next: select the mandatory courses listed above before adding other courses.</p>}
        {!project && budget.remainingHours === 0 && <Notice>The selected courses consume all allowed hours. Another course requires approved extra hours and completed payment or an accepted payment deferral.</Notice>}
        {additionIssue && <Notice>{additionIssue}</Notice>}
        {nextOffering && !additionIssue && !canAdd && <Notice>This course exceeds the available credit hours. Use the existing extra-hours request and settlement workflow before adding it.</Notice>}
        <EligibleCoursesInfo offerings={availableOfferings} summary={data.eligibilitySummary} missingMandatory={missingMandatory} />
        </Panel>
        <Panel title="3. Assign teaching groups" action={<Badge>{`${courses.length} selected courses`}</Badge>}>
          <p>Choose the lecture, tutorial and lab sessions for each course. You can save with groups left unselected.</p>
          <Table rows={courses} rowKey="offering" label="Selected draft courses" empty="No courses selected yet. Search for a course above and choose Add to draft." columns={[
            { label: "Course", render: item => { const o = selected.find(o => o._id === item.offering); const published = offerings.some(o => o._id === item.offering); return o?.course ? <><strong>{o.course.code}</strong><small>{o.course.name}</small>{mandatoryIds.has(idOf(o.course)) && <Badge>Mandatory</Badge>}{!published && <small>Offering unavailable · hours still counted</small>}</> : "Unavailable course — contact the coordinator to restore catalogue information"; } },
            { label: "Hours", render: item => selected.find(o => o._id === item.offering)?.course?.creditHours ?? "Unavailable" },
            { label: "Teaching groups", render: item => { const o = offerings.find(o => o._id === item.offering); return o?.slots.length ? <div className="draft-sessions">{[...new Set(o.slots.map(slot => slot.type))].map(type => <fieldset key={type}><legend>{pretty(type)}</legend>{o.slots.filter(slot => slot.type === type).map(slot => <label key={slot._id} className="draft-session"><input type="checkbox" disabled={!editable || busy || (!item.selectedSlots.includes(slot._id) && (slot.remainingCapacity <= 0 || (project && !o.companionSettlement?.activated)))} checked={item.selectedSlots.includes(slot._id)} onChange={e => setCourses(courses.map(c => c === item ? { ...c, selectedSlots: e.target.checked ? [...c.selectedSlots, slot._id] : c.selectedSlots.filter(s => s !== slot._id) } : c))} /><span><strong>Group {slot.groupNumber}</strong> · {slot.day} {slot.startTime}–{slot.endTime}<small>{slot.room} · {slot.remainingCapacity} seats available</small></span></label>)}</fieldset>)}</div> : <small>Teaching groups are not available yet. You can save this course and continue later.</small>; } },
            { label: "Action", render: item => { const o = selected.find(o => o._id === item.offering); const stored = data.schedule?.courses.find(c => idOf(c.offering) === item.offering); const mandatory = (data.mandatoryCourses || []).find(c => c._id === idOf(o?.course || stored?.course)); return mandatory ? ctx.role === "advisor" ? <CourseRemovalButton course={mandatory} onRequest={openRemoval} pending={pendingRemovals.has(mandatory._id)} disabled={busy} /> : <small>An Advisor can request removal.</small> : <Button size="small" type="button" disabled={busy || !editable} onClick={() => setCourses(courses.filter(c => c !== item))}>Remove from draft</Button>; } },
          ]} />
        </Panel>
        {(data.validationIssues || []).length > 0 && <details className="draft-disclosure"><summary>Items to finish before student review <span>{data.validationIssues.length} reminders</span></summary><p>{dirty ? "These checks are from the saved draft. Save your latest changes to refresh them." : "You can save an incomplete draft while you work through these items."}</p><ul>{data.validationIssues.map((issue, i) => <li key={i}>{issue}</li>)}</ul></details>}
        <div className="draft-save-bar">
          <div><strong>{dirty ? "Save your progress" : data.schedule ? "Continue whenever you’re ready" : "Create your draft"}</strong><span>{dirty ? "Your latest changes have not been saved." : "Courses and group selections can be left incomplete."}</span></div>
          <Button type="button" disabled={busy} onClick={draft.reload}>Reload saved draft</Button>
          <Button variant="contained" type="button" disabled={!editable || busy || draft.loading} onClick={save}>{busy ? "Saving…" : data.schedule ? "Save draft" : "Create open draft"}</Button>
        </div>
        {editable && <details className="draft-explanation"><summary>How saving a draft works</summary><DraftSaveHelp /></details>}
      </>}
    {data && removalCourse && <Modal title="Request course removal" onClose={() => !busy && setRemovalCourse(null)}>
      <MandatoryRemovalForm key={`${term}:${removalCourse._id}`} course={removalCourse} busy={busy} error={removalError}
        onSubmit={requestRemoval} onCancel={() => setRemovalCourse(null)} />
    </Modal>}
  </div>;
}

export function MandatoryRemovalRequests({ ctx }) {
  const [filters, setFilters] = useState({ search: "", advisor: "", status: "", from: "", to: "" });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useDetailSelection("");
  const [note, setNote] = useState("");
  const [legacyTerm, setLegacyTerm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const query = new URLSearchParams(Object.entries({ ...filters, page }).filter(([, value]) => value)).toString();
  const list = useResource(signal => ctx.demo ? Promise.resolve({ requests: [], advisors: [], total: 0 }) : ctx.api(`/workflow-requests/mandatory-removals?${query}`, { signal }), [ctx.api, ctx.demo, query]);
  const detail = useResource(signal => selected ? ctx.api(`/workflow-requests/mandatory-removals/request/${selected}`, { signal }) : Promise.resolve(null), [ctx.api, selected]);
  const terms = useResource(signal => ctx.demo ? Promise.resolve({ terms: [] }) : ctx.api("/terms", { signal }), [ctx.api, ctx.demo]);
  const request = detail.data?.request?._id === selected ? detail.data.request : null;
  const change = (key, value) => { setFilters({ ...filters, [key]: value }); setPage(1); };
  useEffect(() => { setNote(""); setLegacyTerm(""); setError(null); }, [selected]);
  async function decide(status) {
    setBusy(true); setError(null);
    try {
      await ctx.api(`/workflow-requests/mandatory-removals/request/${selected}`, { method: "PATCH", body: { status, responseNote: note, ...(request.term ? {} : { term: legacyTerm }) } });
      detail.reload(); list.reload(); ctx.reloadStudents(); ctx.notify(`Request ${status.toLowerCase()}.`);
    } catch (e) { setError(e); } finally { setBusy(false); }
  }
  return <>
    <div hidden={Boolean(selected)}>
    <Panel title="Mandatory-course removal requests">
      <div className="form-grid">
        <Field label="Search student ID, course code, advisor name or GUC email"><input value={filters.search} maxLength={200} onChange={e => change("search", e.target.value)} /></Field>
        <Select label="Advisor" empty="All advisors" value={filters.advisor} onChange={v => change("advisor", v)} options={(list.data?.advisors || []).map(a => ({ value: a._id, label: `${a.fullName} · ${a.email}` }))} />
        <Select label="Status" empty="All statuses" value={filters.status} onChange={v => change("status", v)} options={["Pending", "Approved", "Rejected"]} />
        <Field label="Submitted from (UTC)"><input type="date" value={filters.from} onChange={e => change("from", e.target.value)} /></Field>
        <Field label="Submitted through (UTC)"><input type="date" value={filters.to} onChange={e => change("to", e.target.value)} /></Field>
      </div>
      <ErrorBox error={list.error} retry={list.reload} />
      {list.loading ? <Loading /> : <Table rows={list.data?.requests || []} columns={[
        { label: "Student", render: r => r.student?.studentId || "Unavailable" },
        { label: "Course", render: r => r.course?.code || "Unavailable" },
        { label: "Advisor", render: r => <>{r.advisor?.fullName}<small>{r.advisor?.email}</small></> },
        { label: "Status", render: r => <Badge>{r.status}</Badge> },
        { label: "Submitted", render: r => date(r.submittedAt) },
        { label: "Details", render: r => <button disabled={busy} onClick={() => setSelected(r._id)}>Open request</button> },
      ]} />}
      <div className="form-actions"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} · {list.data?.total || 0} requests</span><button disabled={page * 50 >= (list.data?.total || 0)} onClick={() => setPage(page + 1)}>Next</button></div>
    </Panel>
    </div>
    {selected && <DetailScreen title="Removal request details" backLabel="Back to removal requests"
      busy={busy} onBack={() => setSelected("")}>
    <Panel title="Removal request details">
      <ErrorBox error={detail.error || error || terms.error} retry={detail.reload} />
      {detail.loading ? <Loading /> : request && <>
        <p>{request.student?.studentId} · {request.course?.code} · {request.course?.name}</p>
        <p>Advisor: {request.advisor?.fullName} · {request.advisor?.email}</p>
        <p>Term: {request.term ? `${request.term.season} ${request.term.academicYear}` : "Legacy request: term must be selected"}</p>
        <p>Case: {caseOptions.find(c => c.value === request.removalCase)?.label || "Legacy request"}</p>
        <p>Reason: {request.reason}</p><p>Submitted: {date(request.submittedAt)} · <Badge>{request.status}</Badge></p>
        {request.status === "Pending" ? <>
          {!request.term && <Select required label="Applicable term" value={legacyTerm} onChange={setLegacyTerm} options={termOptions(terms.data?.terms || [])} />}
          <Field label="Response note (required)"><textarea required maxLength={5000} value={note} onChange={e => setNote(e.target.value)} /></Field>
          <div className="form-actions"><Button variant="contained" type="submit" disabled={busy || !note.trim() || (!request.term && !legacyTerm)} onClick={() => decide("Approved")}>Approve</Button><button disabled={busy || !note.trim() || (!request.term && !legacyTerm)} onClick={() => decide("Rejected")}>Reject</button></div>
        </> : <><p>Response: {request.responseNote}</p><p>Decided: {date(request.decidedAt)} · {request.coordinator?.fullName}</p></>}
      </>}
    </Panel>
    </DetailScreen>}
  </>;
}
