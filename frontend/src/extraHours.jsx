import React, { useEffect, useState } from "react";
import { DetailScreen, useDetailSelection, Badge, ErrorBox, Field, Loading, Notice, Panel, Select, Table, date, idOf, pretty, useResource } from "./components.jsx";
import { SettlementPanel } from "./payments.jsx";

const root = "/workflow-requests/extra-hours";
const egp = value => new Intl.NumberFormat("en-EG", { style: "currency", currency: "EGP" }).format(value || 0);
const settlementStatuses = ["Pending", "Awaiting Payment Choice", "Paid", "Deferred to Next Installment", "Failed", "Cancelled", "Refunded"];
const itemColumns = [
  { label: "Course", render: c => `${c.course?.code || c.code || "Unavailable"} · ${c.course?.name || c.name || ""}` },
  { label: "Category", render: c => pretty(c.courseCategory) },
  { label: "Requested hours", key: "hours" },
  { label: "Price per hour", render: c => egp(c.pricePerHour) },
  { label: "Subtotal", render: c => egp(c.subtotal) },
];

export function ExtraHoursRequests({ ctx, student, initialTerm = "" }) {
  const [filters, setFilters] = useState({ studentId: "", requester: "", status: "", settlementOption: "", settlementStatus: "" });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useDetailSelection("");
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const query = new URLSearchParams(Object.entries({ ...filters, ...(student ? { studentId: student.studentId } : {}), page }).filter(([, v]) => v)).toString();
  const list = useResource(signal => ctx.demo ? Promise.resolve({ requests: [], total: 0, requesters: [] }) : ctx.api(`${root}?${query}`, { signal }), [ctx.api, ctx.demo, query]);
  const detail = useResource(signal => selected && !ctx.demo ? ctx.api(`${root}/request/${selected}`, { signal }) : Promise.resolve(null), [ctx.api, ctx.demo, selected]);
  const request = detail.data?.request?._id === selected ? detail.data.request : null;
  // Keep the settlement panel mounted while the details reload (Requirements 90-94).
  const [lastRequest, setLastRequest] = useState(null);
  useEffect(() => { if (request) setLastRequest(request); }, [request]);
  const settleTarget = ctx.role === "advising_student" && lastRequest?._id === selected && lastRequest.requestStatus === "Approved" ? lastRequest : null;
  const change = (key, value) => { setFilters(current => ({ ...current, [key]: value })); setPage(1); };
  useEffect(() => { setNote(""); setConfirmed(false); setError(null); }, [selected]);
  async function act(action, body = {}) {
    setBusy(true); setError(null);
    try {
      await ctx.api(`${root}/request/${selected}${action === "withdraw" ? "/withdraw" : ""}`, { method: "PATCH", body });
      list.reload(); detail.reload(); ctx.reloadStudents(); ctx.notify(action === "withdraw" ? "Request withdrawn." : `Request ${body.status.toLowerCase()}.`);
      setConfirmed(false); setNote("");
    } catch (e) { setError(e); } finally { setBusy(false); }
  }
  const canWithdraw = request && ctx.role === "advisor" && idOf(request.advisor) === idOf(ctx.user) && request.requestStatus === "Pending" && request.settlementStatus === "Pending";
  return <>
    <div hidden={Boolean(selected)}>
    {student && ctx.role === "advisor" && <ExtraHoursForm key={student._id} ctx={ctx} student={student} initialTerm={initialTerm} onCreated={request => { list.reload(); setSelected(request._id); }} />}
    {student && ctx.role === "coordinator" && <Notice>The assigned Advisor submits companion-course extra-hours requests. Use the existing request list to review and decide them.</Notice>}
    <Panel title="Extra-hours requests">
      {ctx.demo && <Notice>Sign in to use extra-hours requests.</Notice>}
      {!student && ctx.role === "advisor" && <Notice>To create a request, open an assigned advising student from the student directory and select the Extra-hours tab.</Notice>}
      <div className="form-grid">
        {!student && ctx.role !== "advising_student" && <Field label="Search student ID"><input maxLength={100} value={filters.studentId} onChange={e => change("studentId", e.target.value)} /></Field>}
        {ctx.role === "coordinator" && <Select label="Requesting advisor" empty="All advisors" value={filters.requester} onChange={v => change("requester", v)} options={(list.data?.requesters || []).map(a => ({ value: a._id, label: `${a.fullName} · ${a.email}` }))} />}
        <Select label="Coordinator decision" empty="All decisions" value={filters.status} onChange={v => change("status", v)} options={["Pending", "Approved", "Rejected", "Withdrawn"]} />
        <Select label="Settlement option" empty="All options" value={filters.settlementOption} onChange={v => change("settlementOption", v)} options={["None", "Pay Now", "Next Installment"]} />
        <Select label="Settlement status" empty="All settlement statuses" value={filters.settlementStatus} onChange={v => change("settlementStatus", v)} options={settlementStatuses} />
      </div>
      <ErrorBox error={list.error} retry={list.reload} />
      {list.loading ? <Loading /> : <Table rows={list.data?.requests || []} columns={[
        { label: "Student", render: r => <>{r.student?.studentId}<small>{r.student?.user?.fullName}</small></> },
        { label: "Advisor", render: r => r.advisor?.fullName || "Unavailable" },
        { label: "Requested hours", key: "requestedHours" },
        { label: "Total cost", render: r => egp(r.totalCost) },
        { label: "Decision", render: r => <Badge>{r.requestStatus}</Badge> },
        { label: "Settlement", render: r => <><Badge>{r.settlementStatus}</Badge><small>{r.settlementOption}</small></> },
        { label: "Submitted", render: r => date(r.submittedAt) },
        { label: "Details", render: r => <button disabled={busy} onClick={() => setSelected(r._id)}>Open request</button> },
      ]} />}
      <div className="form-actions"><button disabled={page === 1 || list.loading} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} · {list.data?.total || 0} requests</span><button disabled={list.loading || page * 50 >= (list.data?.total || 0)} onClick={() => setPage(page + 1)}>Next</button><button disabled={list.loading} onClick={list.reload}>Refresh</button></div>
    </Panel>
    </div>
    {selected && <DetailScreen title="Extra-hours request details" backLabel="Back to extra-hours requests"
      busy={busy} onBack={() => setSelected("")}>
    <Panel title="Extra-hours request details">
      <ErrorBox error={detail.error || error} retry={detail.reload} />
      {detail.loading ? <Loading /> : request && <>
        <p>Student: {request.student?.studentId} · {request.student?.user?.fullName}</p>
        <p>Requesting advisor: {request.advisor?.fullName} · {request.advisor?.email}</p>
        <p>Term: {request.term?.season} {request.term?.academicYear} · Submitted: {date(request.submittedAt)}</p>
        <p><Badge>{request.requestStatus}</Badge> · <Badge>{request.settlementStatus}</Badge> · Settlement option: {request.settlementOption}</p>
        <Table rows={request.courses || []} columns={itemColumns} />
        <p><strong>{request.requestedHours} requested hours · Total: {egp(request.totalCost)}</strong></p>
        <p>Probation: {request.eligibilityChecks?.isOnProbation ? "Yes" : "No"} · Graduating within one year (advisor declaration): {request.eligibilityChecks?.graduatingWithinOneYear ? "Yes" : "No"}</p>
        <p>Standard allowance: {request.eligibilityChecks?.standardAllowance} · Maximum allowed: {request.eligibilityChecks?.maximumAllowedHours} · Selected hours at eligibility check: {request.eligibilityChecks?.currentSelectedHours} · Eligible: {request.eligibilityChecks?.eligible ? "Yes" : "No"}</p>
        <p>Coordinator: {request.decidedBy?.fullName || "Pending decision"} · Decided: {date(request.decidedAt)}</p>
        {request.responseNote && <p>Response: {request.responseNote}</p>}
        {request.requestStatus === "Approved" && request.settlementStatus === "Awaiting Payment Choice" && <Notice>The coordinator has approved this request. It is awaiting {ctx.role === "advising_student" ? "your" : "the student's"} payment choice. Approval alone does not activate the hours or add courses to the usable schedule.</Notice>}
        {ctx.role === "advising_student" && request.requestStatus === "Approved" && <p><a href="#settlement">Go to settlement options ↓</a></p>}
        {ctx.role === "coordinator" && request.requestStatus === "Pending" && <>
          <Field label="Response note (required)"><textarea required maxLength={5000} value={note} onChange={e => setNote(e.target.value)} disabled={busy} /></Field>
          <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={busy} /> I confirm the eligibility rules, graduation proximity and itemized cost.</label>
          <div className="form-actions"><button className="primary" disabled={busy || !note.trim() || !confirmed} onClick={() => act("decide", { status: "Approved", responseNote: note })}>Approve</button><button disabled={busy || !note.trim()} onClick={() => act("decide", { status: "Rejected", responseNote: note })}>Reject</button></div>
        </>}
        {canWithdraw && <button disabled={busy} onClick={() => act("withdraw")}>Withdraw request</button>}
        <h3>Status and decision history</h3>
        <Table rows={request.statusHistory || []} columns={[
          { label: "Status", key: "status" }, { label: "Changed by", render: h => h.changedBy?.fullName || "Unavailable" },
          { label: "Note", key: "note" }, { label: "Date", render: h => date(h.changedAt) },
        ]} empty="No recorded history for this request." />
      </>}
    </Panel>
    {settleTarget && <SettlementPanel key={settleTarget._id} ctx={ctx} requestId={settleTarget._id}
      onChanged={() => { list.reload(); detail.reload(); ctx.reloadStudents(); }} />}
    </DetailScreen>}
  </>;
}

function ExtraHoursForm({ ctx, student, onCreated, initialTerm = "" }) {
  const [term, setTerm] = useState(initialTerm);
  const [selected, setSelected] = useState([]);
  const [course, setCourse] = useState("");
  const [graduating, setGraduating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const canRequest = idOf(student.assignedAdvisor) === idOf(ctx.user);
  const terms = useResource(signal => ctx.demo || !canRequest ? Promise.resolve({ terms: [] }) : ctx.api("/terms", { signal }), [ctx.api, ctx.demo, canRequest]);
  useEffect(() => { if (!term) setTerm((terms.data?.terms || []).find(t => t.isActive)?._id || ""); }, [terms.data, term]);
  useEffect(() => { setSelected([]); setCourse(""); setError(null); }, [term]);
  const context = useResource(signal => term && !ctx.demo && canRequest ? ctx.api(`${root}/${encodeURIComponent(student.studentId)}/context?term=${encodeURIComponent(term)}`, { signal }) : Promise.resolve(null), [ctx.api, ctx.demo, canRequest, term, student.studentId]);
  const data = idOf(context.data?.term) === term ? context.data : null;
  const items = selected.map(item => {
    const c = data?.courses.find(c => c._id === item.course);
    return c ? { ...c, hours: item.hours, subtotal: item.hours * c.pricePerHour } : null;
  }).filter(Boolean);
  if (!canRequest) return <Notice>Only this student's assigned advisor can submit extra-hours requests.</Notice>;
  return <Panel title="Request extra credit hours">
    <Notice>New courses cost EGP 800 per hour; repeated courses cost EGP 1,000 per hour. Probation students cannot receive extra hours. The limit is three hours above the standard allowance, capped at 34; students graduating within one year may request up to 34 total hours.</Notice>
    <Select label="Academic term" value={term} onChange={setTerm} disabled={busy} options={(terms.data?.terms || []).map(t => ({ value: t._id, label: `${t.season} ${t.academicYear}` }))} />
    <ErrorBox error={terms.error || context.error || error} retry={context.reload} />
    {context.loading && <Loading />}
    {data && <form onSubmit={async e => {
      e.preventDefault(); setBusy(true); setError(null);
      try {
        const result = await ctx.api(`${root}/${encodeURIComponent(student.studentId)}`, { method: "POST", body: { term, graduatingWithinOneYear: graduating, courses: items.map(c => ({ course: c._id, hours: c.hours })) } });
        setSelected([]); onCreated(result.request); context.reload(); ctx.reloadStudents(); ctx.notify("Extra-hours request submitted for coordinator review.");
      } catch (err) { setError(err); } finally { setBusy(false); }
    }}>
      <p>Selected schedule hours: {data.selectedHours} · Standard allowance: {data.allowance.allowed} · Maximum: {graduating ? 34 : Math.min(34, data.allowance.allowed + 3)}</p>
      {data.bachelorProject && <Notice>Bachelor project · {data.bachelorProject.season}. Request all credit hours of each companion course, including courses below the standard allowance. At most two core courses and two permitted humanities may accompany the project.</Notice>}
      {data.allowance.probation && <Notice kind="error">Probation students cannot receive extra hours.</Notice>}
      <label><input type="checkbox" checked={graduating} onChange={e => setGraduating(e.target.checked)} disabled={busy} /> I confirm this student is graduating within one year (subject to coordinator confirmation).</label>
      <Select label="Requested course" value={course} onChange={setCourse} disabled={busy || data.allowance.probation} options={data.courses.filter(c => !selected.some(item => item.course === c._id)).map(c => ({ value: c._id, label: `${c.code} · ${c.name} · ${c.creditHours} course hours · ${egp(c.pricePerHour)}/hour` }))} />
      <button type="button" disabled={busy || !course || data.allowance.probation} onClick={() => { const hours = data.courses.find(c => c._id === course).creditHours; setSelected([...selected, { course, hours: data.bachelorProject ? hours : Math.min(3, hours) }]); setCourse(""); }}>Add course</button>
      <Table rows={items} columns={[
        ...itemColumns.map(column => column.key === "hours" ? { label: "Requested extra hours", render: c => <input aria-label={`Requested extra hours for ${c.code}`} type="number" min={data.bachelorProject ? c.creditHours : 1} max={c.creditHours} step="1" required disabled={busy} readOnly={Boolean(data.bachelorProject)} value={c.hours} onChange={e => setSelected(selected.map(item => item.course === c._id ? { ...item, hours: e.target.value === "" ? "" : Number(e.target.value) } : item))} /> } : column),
        { label: "Action", render: c => <button type="button" disabled={busy} onClick={() => setSelected(selected.filter(item => item.course !== c._id))}>Remove</button> },
      ]} />
      <p>Requested hours: {items.reduce((sum, c) => sum + Number(c.hours), 0)} · Total: {egp(items.reduce((sum, c) => sum + c.subtotal, 0))}</p>
      <button className="primary" disabled={busy || !items.length || data.allowance.probation}>{busy ? "Submitting…" : "Submit for coordinator approval"}</button>
    </form>}
  </Panel>;
}
