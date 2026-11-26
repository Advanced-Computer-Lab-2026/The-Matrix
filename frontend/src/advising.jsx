import { Button } from "@mui/material";
import React, { useEffect, useRef, useState } from "react";
import { DraftTimetable } from "./DraftTimetable.jsx";
import { DetailScreen, useDetailSelection, Badge, ErrorBox, Field, FilterBar, Loading, Modal, Notice, Pagination, Panel, Select, Table, date, idOf, pretty, useResource } from "./components.jsx";

const caseOptions = [
  { value: "first_makeup", label: "First makeup eligibility" },
  { value: "second_makeup", label: "Second makeup eligibility" },
  { value: "deferral_hours", label: "Deferral: more than 157 completed hours" },
  { value: "restricted_pair", label: "Deferral: restricted course pair in this term" },
];
const termOptions = terms => terms.map(t => ({ value: t._id, label: `${t.season} ${t.academicYear}` }));

// Eligibility and approved extra hours come from the draft API.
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
  return <Notice>Save your draft to continue later. Resolve outstanding items before sending it for student review.</Notice>;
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

export function MandatoryRemovalForm({ course, onSubmit, busy, error, onCancel, secondMakeupCount = 0 }) {
  const [removalCase, setRemovalCase] = useState("");
  const [reason, setReason] = useState("");
  const [pairedCourse, setPairedCourse] = useState(course.restrictedPairs?.[0]?._id || "");
  const eligibilityAvailable = Array.isArray(course.removalCases);
  const restrictedPairs = Array.isArray(course.restrictedPairs) ? course.restrictedPairs.filter(pair => pair?._id && pair.code) : [];
  const availableCases = caseOptions.filter(option => eligibilityAvailable && course.removalCases.includes(option.value) &&
    (option.value !== "second_makeup" || secondMakeupCount < 2) &&
    (option.value !== "restricted_pair" || restrictedPairs.length > 0));
  const validCase = availableCases.some(option => option.value === removalCase);
  const validPair = restrictedPairs.some(pair => pair._id === pairedCourse);
  return <form onSubmit={e => { e.preventDefault(); if (!validCase || busy || !reason.trim() || (removalCase === "restricted_pair" && !validPair)) return; onSubmit({ course: course._id, removalCase, reason: reason.trim(), ...(removalCase === "restricted_pair" ? { pairedCourse } : {}) }); }}>
    <p className="draft-removal-course"><strong>{course.code}</strong><span>{course.name}</span></p>
    <p>Choose a reason for removal. The Coordinator must approve the request before the course can be removed.</p>
    {removalCase === "second_makeup" && <p role="status">You can request up to {Math.max(0, 2 - secondMakeupCount)} more second-makeup subjects.</p>}
    {!eligibilityAvailable && <Notice kind="error">Removal eligibility is unavailable. Close this form and reopen the Draft tab.</Notice>}
    {eligibilityAvailable && !availableCases.length && <Notice>No removal reason currently applies to this course.</Notice>}
    <Select required label="Reason category" value={validCase ? removalCase : ""} onChange={setRemovalCase} options={availableCases} disabled={busy || !availableCases.length} />
    {restrictedPairs.length > 0 && <p>Restricted with: {restrictedPairs.map(pair => `${pair.code} (${pair.name})`).join(", ")}. You can request postponing this course instead of taking the pair together.</p>}
    {validCase && removalCase === "restricted_pair" && <>
      <Select required label="Other course in the pair" value={pairedCourse} onChange={setPairedCourse}
        options={restrictedPairs.map(pair => ({ value: pair._id, label: `${pair.code} — ${pair.name}` }))} disabled={busy} />
      <p>This reason does not require more than 157 completed hours. Physics III theory and practical are allowed together.</p>
    </>}
    <Field label="Explain the request" hint="Include the academic reason the Coordinator should consider.">
      <textarea required rows={4} maxLength={5000} value={reason} onChange={e => setReason(e.target.value)} disabled={busy} />
    </Field>
    <ErrorBox error={error} />
    <div className="form-actions">
      <Button type="button" disabled={busy} onClick={onCancel}>Cancel</Button>
      <Button variant="contained" type="submit" disabled={busy || !reason.trim() || !validCase || (removalCase === "restricted_pair" && !validPair)}>{busy ? "Submitting…" : "Submit removal request"}</Button>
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

export function eligibleDraftOfferings(offerings, courses) {
  return offerings.filter(o => !o.eligibilityIssues?.length && !courses.some(c => idOf(c.offering) === idOf(o)))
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
    </details>}
  </>;
}

export function DraftPreferences({ preferences }) {
  const items = preferences?.preferences || [];
  const submitted = items.length > 0 || Boolean(preferences?.note?.trim()) || Boolean(preferences?.submittedAt);
  return <Panel title="Submitted scheduling preferences">
    {!submitted ? <Notice>No scheduling preferences submitted.</Notice> : <>
      <p>Preferences guide scheduling when feasible; academic rules and available teaching groups take priority.</p>
      <p>Last updated: {date(preferences.lastUpdatedAt || preferences.submittedAt)}</p>
      {preferences.note && <p>Student note: {preferences.note}</p>}
      {items.map((preference, index) => <div key={preference._id || index}><p>
        Priority {preference.priority}: {pretty(preference.type)} · {[
          preference.course?.code && `${preference.course.code}${preference.course.name ? ` — ${preference.course.name}` : ""}`,
          preference.day, preference.startTime && `${preference.startTime}–${preference.endTime}`,
          preference.groupNumber && `Group ${preference.groupNumber}`,
        ].filter(Boolean).join(" · ")}
      </p>{preference.note && <details className="preference-note"><summary>View note for preference {preference.priority}</summary><p>{preference.note}</p></details>}</div>)}
    </>}
  </Panel>;
}

export function draftCourseAdditionIssue(offering, courses, data, project) {
  if (!offering || !data) return "Course information is unavailable.";
  if (courses.some(item => idOf(item.offering) === idOf(offering))) return "";
  if (offering.eligibilityIssues?.length) return offering.eligibilityIssues.join("; ");
  const selected = selectedDraftOfferings(courses, data);
  const missingMandatory = (data.mandatoryCourses || []).some(course => !selected.some(o => idOf(o.course) === idOf(course)));
  const issue = draftAdditionIssue(offering, selected, missingMandatory, project);
  const budget = draftCreditBudget([...selected, offering], data.allowance, Boolean(project));
  if (!budget.canSave) return budget.issue || "Not enough available credit hours.";
  return issue;
}

export function DraftCourseList({ offerings, courses, selected, data, project, editable, busy, onAdd, onRemove, renderAction }) {
  const [search, setSearch] = useState("");
  const selectedIds = new Set(courses.map(item => idOf(item.offering)));
  const mandatoryIds = new Set((data.mandatoryCourses || []).map(idOf));
  const rows = [...offerings.filter(o => selectedIds.has(idOf(o)) || !o.eligibilityIssues?.length),
    ...selected.filter(o => !offerings.some(live => idOf(live) === idOf(o)))];
  rows.sort((a, b) => Number(selectedIds.has(idOf(b))) - Number(selectedIds.has(idOf(a))) || Number(Boolean(b.mandatory)) - Number(Boolean(a.mandatory)) || (a.course?.code || "").localeCompare(b.course?.code || ""));
  const filtered = rows.filter(o => `${o.course?.code || ""} ${o.course?.name || "Unavailable course"}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="draft-course-browser">
    <div className="draft-course-browser-heading"><h2>Courses</h2><span>{selectedIds.size} selected</span></div>
    <FilterBar label="Available course filters" activeCount={Number(Boolean(search.trim()))} onClear={() => setSearch("")}>
      <Field label="Search available courses"><input type="search" placeholder="Code or course name" value={search} onChange={event => setSearch(event.target.value)} /></Field>
    </FilterBar>
    <ul className="draft-course-list" aria-label="Available courses">
      {filtered.map(offering => {
        const key = idOf(offering), checked = selectedIds.has(key), item = courses.find(c => idOf(c.offering) === key);
        const storedCourse = data.schedule?.courses?.find(course => idOf(course.offering) === key)?.course;
        const mandatory = mandatoryIds.has(idOf(offering.course || storedCourse));
        const unavailable = !offerings.some(o => idOf(o) === key);
        const reason = checked ? unavailable ? "Offering unavailable; saved selections preserved." : "" : draftCourseAdditionIssue(offering, courses, data, project);
        const disabled = !editable || busy || (!checked && Boolean(reason));
        const index = courses.findIndex(c => idOf(c.offering) === key);
        return <li key={key} className={`draft-course-option draft-tone-${Math.max(0,index) % 6}${checked ? " is-selected" : ""}${!checked && disabled ? " is-disabled" : ""}`}>
          <label title={reason || offering.course?.name}>
            <input type="checkbox" checked={checked} disabled={disabled}
              aria-label={`${checked ? "Remove" : "Add"} ${offering.course?.code || "unavailable course"}${reason ? ": " + reason : ""}`}
              onChange={() => checked ? onRemove(item) : onAdd(offering)} />
            <span className="draft-course-option-copy"><span className="draft-course-option-title"><strong>{offering.course?.code || "Unavailable course"}</strong><span>{offering.course?.creditHours ?? "?"} hr</span></span>
              <span className="draft-course-option-name">{offering.course?.name || "Contact the coordinator to restore catalogue information"}</span>
              <small>{mandatory ? checked ? "Mandatory" : "Mandatory · select before saving" : checked ? "Selected" : "Available"}{checked ? ` · ${item.selectedSlots.length} sessions selected` : ""}</small>
              {reason && <small className="draft-course-blocker">{reason}</small>}
              {checked && !offering.slots?.length && !unavailable && <small>Teaching groups are not available yet.</small>}
            </span>
          </label>
          {mandatory && renderAction?.(item || { offering: key, selectedSlots: [] })}
        </li>;
      })}
    </ul>
    {!filtered.length && <p className="draft-course-list-empty">{search ? "No matching courses." : project ? "No optional courses match this term’s eligibility rules." : "No eligible courses available in this term."}</p>}
  </div>;
}

export function AdvisingDraft({ student, ctx, initialTerm = "" }) {
  const [term, setTerm] = useState(initialTerm);
  const [courses, setCourses] = useState([]);
  const [removalCourse, setRemovalCourse] = useState(null);
  const [removalError, setRemovalError] = useState(null);
  const [requestedRemovals, setRequestedRemovals] = useState(new Set());
  const [requestedSecondMakeups, setRequestedSecondMakeups] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const removedSelections = useRef(new Map());
  const terms = useResource(signal => ctx.demo ? Promise.resolve({ terms: [] }) : ctx.api("/terms", { signal }), [ctx.api, ctx.demo]);
  useEffect(() => {
    const active = (terms.data?.terms || []).filter(t => t.isActive);
    if (!term && active.length === 1) setTerm(active[0]._id);
  }, [terms.data, term]);
  const path = `/students/${encodeURIComponent(student.studentId)}/advising-draft`;
  const draft = useResource(signal => term && !ctx.demo ? ctx.api(`${path}?term=${encodeURIComponent(term)}`, { signal }) : Promise.resolve(null), [ctx.api, ctx.demo, path, term]);
  useEffect(() => {
    setCourses([]);
    removedSelections.current.clear();
    setRemovalCourse(null); setRemovalError(null); setError(null);
  }, [path, term]);
  useEffect(() => {
    const restored = restoredDraftSelections(draft.data, student.studentId, term);
    // A null result must not overwrite edits with an empty or stale draft.
    if (restored === null) return;
    setCourses(restored);
    setRequestedSecondMakeups(new Set());
    removedSelections.current.clear();
    setError(null);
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
  const pendingRemovals = new Set((data?.mandatoryCourses || []).filter(c => requestedRemovals.has(`${student.studentId}:${term}:${c._id}`)).map(c => c._id));
  const secondMakeupCount = new Set([...(data?.secondMakeupSelection?.courseIds || []),
    ...(data?.mandatoryCourses || []).filter(c => requestedSecondMakeups.has(`${student.studentId}:${term}:${c._id}`)).map(c => c._id)]).size;
  const dirty = data && JSON.stringify(courses) !== JSON.stringify(restoredDraftSelections(data, student.studentId, term));
  function addCourse(offering) {
    if (!editable || busy || draft.loading) return;
    const previous = removedSelections.current.get(idOf(offering));
    const availableSlots = new Set((offering.slots || []).map(idOf));
    setCourses(current => current.some(item => idOf(item.offering) === idOf(offering)) || draftCourseAdditionIssue(offering, current, data, project)
      ? current : [...current, { offering: idOf(offering), selectedSlots: (previous?.selectedSlots || []).filter(slotId => availableSlots.has(slotId)) }]);
  }
  function removeCourse(item) {
    if (!editable || busy || !item) return;
    removedSelections.current.set(idOf(item.offering), { ...item, selectedSlots: [...item.selectedSlots] });
    setCourses(current => current.filter(course => idOf(course.offering) !== idOf(item.offering)));
  }
  function openRemoval(course) {
    if (ctx.role !== "advisor" || !mandatoryIds.has(course._id)) return;
    setRemovalError(null); setRemovalCourse(course);
  }
  async function requestRemoval(body) {
    setBusy(true); setRemovalError(null);
    try {
      await ctx.api(`/workflow-requests/mandatory-removals/${encodeURIComponent(student.studentId)}`, { method: "POST", body: { term, ...body } });
      setRequestedRemovals(previous => new Set([...previous, `${student.studentId}:${term}:${body.course}`]));
      if (body.removalCase === "second_makeup") setRequestedSecondMakeups(previous => new Set([...previous, `${student.studentId}:${term}:${body.course}`]));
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
  return <>
    <section className="draft-editor" aria-labelledby="draft-editor-title">
      <header className="draft-editor-header">
        <div className="draft-editor-heading">
          <div><h2 id="draft-editor-title">Schedule draft</h2><span>{student.user?.fullName || student.studentId}</span></div>
        </div>
        <div className="draft-editor-term">
          <Select label="Academic term" value={term} onChange={setTerm} options={termOptions(terms.data?.terms || [])} disabled={busy} />
        </div>
        <div className="draft-editor-save">
          <span className="draft-editor-save-status" role="status">{dirty ? "Unsaved changes" : data?.schedule ? "All changes saved" : "Not saved yet"}</span>
          <Button variant="contained" type="button" disabled={!data || !editable || busy || draft.loading} onClick={save}>{busy ? "Saving…" : "Save draft"}</Button>
        </div>
      </header>
      <div className="draft-editor-body">
        <aside className="draft-editor-sidebar" aria-label="Course selection">
          {budget && <div className="draft-sidebar-budget" aria-live="polite">
            <div><span>Credit hours</span><Badge>{data.schedule?.status || "Draft"}</Badge></div>
            <strong>{budget.selectedHours ?? "?"}<small> / {budget.allowedHours ?? "?"} hours</small></strong>
            <progress aria-label="Selected credit hours" value={budget.selectedHours ?? 0} max={Math.max(1, budget.allowedHours ?? 0)} />
            <dl className="draft-sidebar-extra-hours">
              <div><dt>Extra credit hours</dt><dd>{budget.extraHours == null ? "Unavailable" : `${budget.extraHours} hours`}</dd></div>
            </dl>
            <span>{budget.remainingHours ?? "?"} hours available{budget.approvedExtraHours > 0 ? " · includes " + budget.approvedExtraHours + " approved extra hours" : ""}</span>
            {budget.issue && <p>{budget.issue}</p>}
          </div>}
          {draft.loading && <Loading />}
          {data && <DraftCourseList offerings={offerings} courses={courses} selected={selected} data={data}
            project={project} editable={editable} busy={busy || draft.loading} onAdd={addCourse} onRemove={removeCourse}
            renderAction={item => {
              const offering = selected.find(o => idOf(o) === idOf(item.offering)) || offerings.find(o => idOf(o) === idOf(item.offering));
              const mandatory = (data.mandatoryCourses || []).find(course => idOf(course) === idOf(offering?.course));
              return mandatory && ctx.role === "advisor" ? <CourseRemovalButton course={mandatory} onRequest={openRemoval} pending={pendingRemovals.has(mandatory._id)} disabled={busy} /> : null;
            }} />}
          {data && <div className="draft-sidebar-details">
            {project && selected.length > 0 && <p>Optional courses selected: {selected.length}/4 · Core: {coreCount}/2 · Humanities: {humanitiesCount}/2</p>}
            <details><summary>Scheduling preferences</summary><DraftPreferences preferences={data.preferences} /></details>
            <details><summary>Course eligibility</summary><EligibleCoursesInfo offerings={availableOfferings} summary={data.eligibilitySummary} missingMandatory={missingMandatory} /></details>
            {(data.mandatoryCourses || []).some(course => course.eligibilityIssues?.length) && <details><summary>Mandatory course requirements</summary>
              {(data.mandatoryCourses || []).filter(course => course.eligibilityIssues?.length).map(course => <p key={course._id}><strong>{course.code}</strong><br />{course.eligibilityIssues.join("; ")}</p>)}
            </details>}
          </div>}
          {!data && !draft.loading && <p className="draft-course-list-empty">{ctx.demo ? "Sign in to edit advising schedules." : "Select an academic term to load available courses."}</p>}
        </aside>
        <section className="draft-editor-main" aria-label="Schedule editor">
          <ErrorBox error={terms.error} retry={terms.reload} />
          <ErrorBox error={draft.error} retry={draft.reload} />
          <ErrorBox error={error} />
          {!editable && <Notice>This schedule must be reopened before editing.</Notice>}
          {!term && !terms.loading && !ctx.demo && !terms.data?.terms?.length && <Notice>No academic terms are configured. An Administrator must create a term.</Notice>}
          <DraftTimetable courses={courses} offerings={offerings} selected={selected} mandatoryIds={mandatoryIds}
            editable={Boolean(data) && editable} busy={busy || draft.loading} project={project} onChange={setCourses} />
        </section>
      </div>
    </section>
    {data && <Panel title="Registered courses" className="draft-registered-courses">
      <Table rows={courses} rowKey="offering" columns={[
        { label: "Course", render: item => {
          const offering = selected.find(o => idOf(o) === idOf(item.offering)) || offerings.find(o => idOf(o) === idOf(item.offering));
          return <><b>{offering?.course?.code || "Unavailable course"}</b><small>{offering?.course?.name || ""}</small></>;
        } },
        { label: "Credit hours", render: item => {
          const offering = selected.find(o => idOf(o) === idOf(item.offering)) || offerings.find(o => idOf(o) === idOf(item.offering));
          return offering?.course?.creditHours ?? "Unavailable";
        } },
        { label: "Assigned sessions", render: item => {
          const offering = offerings.find(o => idOf(o) === idOf(item.offering));
          const types = new Set((offering?.slots || []).filter(slot => item.selectedSlots.includes(idOf(slot))).map(slot => slot.type));
          return ["lecture", "tutorial", "lab"].filter(type => types.has(type)).map(pretty).join(" · ") || "No sessions assigned";
        } },
      ]} />
    </Panel>}
    {data && removalCourse && <Modal title="Request course removal" onClose={() => !busy && setRemovalCourse(null)}>
      <MandatoryRemovalForm key={term + ":" + removalCourse._id} course={removalCourse} busy={busy} error={removalError} secondMakeupCount={secondMakeupCount}
        onSubmit={requestRemoval} onCancel={() => setRemovalCourse(null)} />
    </Modal>}
  </>;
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
    <Panel title="Mandatory-course removal requests" className="request-list-panel">
      <FilterBar label="Mandatory-course removal filters" activeCount={Object.values(filters).filter(Boolean).length}
        moreCount={[filters.advisor, filters.from, filters.to].filter(Boolean).length}
        onClear={() => { setFilters({ search: "", advisor: "", status: "", from: "", to: "" }); setPage(1); }}
        more={<>
        <Select label="Advisor" empty="All advisors" value={filters.advisor} onChange={v => change("advisor", v)} options={(list.data?.advisors || []).map(a => ({ value: a._id, label: `${a.fullName} · ${a.email}` }))} />
        <Field label="Submitted from (UTC)"><input type="date" value={filters.from} onChange={e => change("from", e.target.value)} /></Field>
        <Field label="Submitted through (UTC)"><input type="date" value={filters.to} onChange={e => change("to", e.target.value)} /></Field>
        </>}>
        <Field label="Search student ID, course code, advisor name or GUC email"><input value={filters.search} maxLength={200} onChange={e => change("search", e.target.value)} /></Field>
        <Select label="Status" empty="All statuses" value={filters.status} onChange={v => change("status", v)} options={["Pending", "Approved", "Rejected"]} />
      </FilterBar>
      <ErrorBox error={list.error} retry={list.reload} />
      {list.loading ? <Loading /> : !list.error && <Table onOpenRow={busy ? undefined : row => setSelected(row._id)} paginate={false} rows={list.data?.requests || []} columns={[
        { label: "Student", render: r => r.student?.studentId || "Unavailable" },
        { label: "Course", render: r => r.course?.code || "Unavailable" },
        { label: "Advisor", render: r => <>{r.advisor?.fullName}<small>{r.advisor?.email}</small></> },
        { label: "Status", render: r => <Badge>{r.status}</Badge> },
        { label: "Submitted", render: r => date(r.submittedAt) },
      ]} />}
      {!list.error && <Pagination page={page} total={list.data?.total || 0} pageSize={list.data?.pageSize || 10} onPageChange={setPage} loading={list.loading} />}
    </Panel>
    </div>
    {selected && <DetailScreen title="Removal request details" backLabel="Back to removal requests"
      busy={busy} onBack={() => setSelected("")}>
    <Panel className="removal-request-detail">
      <ErrorBox error={detail.error || error || terms.error} retry={detail.reload} />
      {detail.loading ? <Loading /> : request && <>
        <header className="removal-detail-heading">
          <div><h2>{request.course?.code} · {request.course?.name}</h2><p>Student {request.student?.studentId}</p></div>
          <Badge>{request.status}</Badge>
        </header>
        <dl className="removal-detail-facts">
          <div><dt>Advisor</dt><dd>{request.advisor?.fullName}<small>{request.advisor?.email}</small></dd></div>
          <div><dt>Term</dt><dd>{request.term ? `${request.term.season} ${request.term.academicYear}` : "Select a term below"}</dd></div>
          <div><dt>Removal case</dt><dd>{caseOptions.find(c => c.value === request.removalCase)?.label || "Legacy request"}</dd></div>
          <div><dt>Submitted</dt><dd>{date(request.submittedAt)}</dd></div>
          {request.pairedCourse && <div><dt>Paired course</dt><dd>{request.pairedCourse.code} · {request.pairedCourse.name}</dd></div>}
        </dl>
        <section className="removal-detail-reason"><h3>Reason for removal</h3><p>{request.reason}</p></section>
        {request.status === "Pending" ? <>
          {!request.term && <Select required label="Applicable term" value={legacyTerm} onChange={setLegacyTerm} options={termOptions(terms.data?.terms || [])} />}
          <Field label="Response note"><textarea required rows={3} placeholder="Explain your decision" maxLength={5000} value={note} onChange={e => setNote(e.target.value)} /></Field>
          <div className="form-actions removal-detail-actions"><span>A response note is required.</span><Button variant="outlined" color="error" disabled={busy || !note.trim() || (!request.term && !legacyTerm)} onClick={() => decide("Rejected")}>Reject</Button><Button variant="contained" color="success" type="button" disabled={busy || !note.trim() || (!request.term && !legacyTerm)} onClick={() => decide("Approved")}>{busy ? "Saving…" : "Approve"}</Button></div>
        </> : <><p>Response: {request.responseNote}</p><p>Decided: {date(request.decidedAt)} · {request.coordinator?.fullName}</p></>}
      </>}
    </Panel>
    </DetailScreen>}
  </>;
}
