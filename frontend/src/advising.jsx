import { Button } from "@mui/material";
import React, { useEffect, useState } from "react";
import { DetailScreen, useDetailSelection, Badge, ErrorBox, Field, Loading, Notice, Panel, Select, Table, date, idOf, pretty, useResource } from "./components.jsx";

const caseOptions = [
  { value: "first_makeup", label: "First makeup eligibility" },
  { value: "second_makeup", label: "Second makeup eligibility (one or two failed courses)" },
  { value: "deferral_hours", label: "Deferral: more than 157 completed hours" },
];
const termOptions = terms => terms.map(t => ({ value: t._id, label: `${t.season} ${t.academicYear}` }));

export function AdvisingDraft({ student, ctx }) {
  const [term, setTerm] = useState("");
  const [courses, setCourses] = useState([]);
  const [offering, setOffering] = useState("");
  const [course, setCourse] = useState("");
  const [removalCase, setRemovalCase] = useState("");
  const [reason, setReason] = useState("");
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
    setCourses((draft.data?.schedule?.courses || []).map(item => ({ offering: idOf(item.offering), selectedSlots: item.selectedSlots.map(idOf) })));
    setOffering(""); setCourse(""); setError(null);
  }, [draft.data, term]);
  const data = idOf(draft.data?.term) === term ? draft.data : null;
  const offerings = data?.offerings || [];
  const selected = courses.map(item => offerings.find(o => o._id === item.offering)).filter(Boolean);
  const mandatoryIds = new Set((data?.mandatoryCourses || []).map(c => c._id));
  const missingMandatory = [...mandatoryIds].some(id => !selected.some(o => idOf(o.course) === id));
  const availableOfferings = offerings.filter(o =>
    !o.eligibilityIssues.length && !courses.some(c => c.offering === o._id) &&
    (!missingMandatory || o.mandatory),
  );
  const editable = !data?.schedule || data.schedule.status === "Draft";
  const selectedHours = selected.reduce((sum, o) => sum + Number(o.course.creditHours), 0);
  async function save() {
    setBusy(true); setError(null);
    try {
      await ctx.api(path, { method: "PUT", body: { term, courses, version: data.schedule?.version || 0, policyVersion: data.policyVersion } });
      ctx.notify("Draft saved."); draft.reload(); ctx.reloadStudents();
    } catch (e) { setError(e); } finally { setBusy(false); }
  }
  return <>
    <Panel title="Advising draft">
      {ctx.demo && <Notice>Sign in to use the live advising workflow.</Notice>}
      <Select label="Academic term" value={term} onChange={setTerm} options={termOptions(terms.data?.terms || [])} disabled={busy} />
      <ErrorBox error={terms.error || draft.error || error} retry={draft.reload} />
      {draft.loading && <Loading />}
      {data && <>
        <p><Badge>{data.schedule?.status || "New draft"}</Badge> · Selected: {selectedHours} hours · Standard allowance: {data.allowance.allowed} hours</p>
        {!editable && <Notice>This schedule must be reopened before editing.</Notice>}
        {(data.validationIssues || []).length > 0 && <Notice><ul>{data.validationIssues.map((issue, i) => <li key={i}>{issue}</li>)}</ul></Notice>}
        <p>Scheduling preferences: {data.preferences.note || "No note submitted."}</p>
        {(data.preferences.preferences || []).map((p, i) => <p key={i}>Priority {p.priority}: {pretty(p.type)} · {[p.day, p.startTime && `${p.startTime}–${p.endTime}`, p.groupNumber && `Group ${p.groupNumber}`].filter(Boolean).join(" · ")}</p>)}
        <Table rows={courses} rowKey="offering" columns={[
          { label: "Course", render: item => { const o = offerings.find(o => o._id === item.offering); return o ? `${o.course.code} · ${o.course.name}${mandatoryIds.has(idOf(o.course)) ? " (mandatory)" : ""}` : "Unavailable offering — reload or contact the coordinator"; } },
          { label: "Sessions", render: item => { const o = offerings.find(o => o._id === item.offering); return <div>{(o?.slots || []).map(slot => <label key={slot._id} style={{ display: "block" }}><input type="checkbox" disabled={!editable || busy || (!item.selectedSlots.includes(slot._id) && slot.remainingCapacity <= 0)} checked={item.selectedSlots.includes(slot._id)} onChange={e => setCourses(courses.map(c => c === item ? { ...c, selectedSlots: e.target.checked ? [...c.selectedSlots, slot._id] : c.selectedSlots.filter(s => s !== slot._id) } : c))} /> {slot.type} G{slot.groupNumber} · {slot.day} {slot.startTime}–{slot.endTime} · {slot.remainingCapacity} seats</label>)}</div>; } },
          { label: "Action", render: item => { const o = offerings.find(o => o._id === item.offering); const stored = data.schedule?.courses.find(c => idOf(c.offering) === item.offering); return <button disabled={busy || !editable || mandatoryIds.has(idOf(o?.course || stored?.course))} onClick={() => setCourses(courses.filter(c => c !== item))}>Remove course</button>; } },
        ]} />
        {missingMandatory && <Notice>Select all mandatory courses before adding other courses.</Notice>}
        {editable && !availableOfferings.length && <Notice>{missingMandatory
          ? "No eligible mandatory offerings remain for this term. Check the term and the student’s mandatory courses."
          : "There are no additional eligible offerings for this term."}</Notice>}
        <Select label="Eligible course offering" value={offering} onChange={setOffering} disabled={!editable || busy || !availableOfferings.length} options={availableOfferings.map(o => ({ value: o._id, label: `${o.course.code} · ${o.course.name}${o.mandatory ? " (mandatory)" : ""}` }))} />
        <div className="form-actions">
          <button disabled={!editable || busy || !offering} onClick={() => { setCourses([...courses, { offering, selectedSlots: [] }]); setOffering(""); }}>Add course</button>
          <Button variant="contained" type="submit" disabled={!editable || busy || draft.loading} onClick={save}>{busy ? "Saving…" : "Save draft"}</Button>
          <button disabled={busy} onClick={draft.reload}>Reload draft</button>
        </div>
      </>}
    </Panel>
    {data && ctx.role === "advisor" && <Panel title="Request mandatory-course removal">
      <Notice>Makeup eligibility and completed hours are checked against the academic record. Pair-based deferral awaits policy clarification.</Notice>
      <form onSubmit={async e => {
        e.preventDefault(); setBusy(true); setError(null);
        try {
          await ctx.api(`/workflow-requests/mandatory-removals/${encodeURIComponent(student.studentId)}`, { method: "POST", body: { term, course, removalCase, reason } });
          setReason(""); setCourse(""); ctx.notify("Removal request submitted for coordinator review.");
        } catch (err) { setError(err); } finally { setBusy(false); }
      }}>
        <Select required label="Mandatory course" value={course} onChange={setCourse} options={(data.mandatoryCourses || []).map(c => ({ value: c._id, label: `${c.code} · ${c.name}` }))} />
        <Select required label="Removal case" value={removalCase} onChange={setRemovalCase} options={caseOptions} />
        <Field label="Reason"><textarea required maxLength={5000} value={reason} onChange={e => setReason(e.target.value)} /></Field>
        <ErrorBox error={error} />
        <Button variant="contained" type="submit" disabled={busy || !reason.trim() || !course || !removalCase}>Submit request</Button>
      </form>
    </Panel>}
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
