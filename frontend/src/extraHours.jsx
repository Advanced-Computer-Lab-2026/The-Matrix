import React, { useEffect, useState } from "react";
import { Button } from "@mui/material";
import { PageTitle } from "./App.jsx";
import { ActionIconButton, DetailScreen, useDetailSelection, Badge, ErrorBox, Field, FilterBar, Loading, Notice, Pagination, Panel, Select, Table, date, idOf, pretty, useResource } from "./components.jsx";
import { SettlementPanel } from "./payments.jsx";
import { extraHoursPaymentState, paymentPlanLabel } from "./extraHoursPresentation.js";
import { ExtraHoursForm } from "./ExtraHoursForm.jsx";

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

export function ExtraHoursPaymentStatus({ request, role }) {
  const payment = extraHoursPaymentState(request, role);
  return <><Badge>{payment.label}</Badge>{payment.caption && <small>{payment.caption}</small>}</>;
}

export function ExtraHoursRequestOverview({ request, role, standalone, children }) {
  const payment = extraHoursPaymentState(request, role);
  const checks = request.eligibilityChecks || {};
  const yesNo = value => value == null ? "Unavailable" : value ? "Yes" : "No";
  const Heading = standalone ? "h1" : "h2";
  const statusHistory = request.statusHistory || [];
  const decisionInHistory = statusHistory.some(event =>
    (event.status === "Approved" || event.status === "Rejected") && event.changedBy?.fullName && event.changedAt
  );
  const showDecisionDetails = !decisionInHistory && (request.decidedBy?.fullName || request.decidedAt);
  const eligibility = <details className="extra-hours-disclosure">
    <summary>Eligibility at submission</summary>
    <dl className="removal-detail-facts">
      <div><dt>On probation</dt><dd>{yesNo(checks.isOnProbation)}</dd></div>
      <div><dt>Graduating within one year</dt><dd>{yesNo(checks.graduatingWithinOneYear)}</dd></div>
      <div><dt>Standard credit-hour allowance</dt><dd>{checks.standardAllowance ?? "Unavailable"}</dd></div>
      <div><dt>Maximum allowed hours</dt><dd>{checks.maximumAllowedHours ?? "Unavailable"}</dd></div>
      <div><dt>Selected hours when checked</dt><dd>{checks.currentSelectedHours ?? "Unavailable"}</dd></div>
      <div><dt>Eligible for extra hours</dt><dd>{yesNo(checks.eligible)}</dd></div>
    </dl>
  </details>;
  return <Panel className="removal-request-detail extra-hours-detail">
    <header className="removal-detail-heading">
      <Heading>Extra-hours request</Heading>
      <span aria-label="Coordinator decision"><Badge>{request.requestStatus}</Badge></span>
    </header>
    <div className="detail-grid">
      <div><small>Student</small><b>{[request.student?.studentId, request.student?.user?.fullName].filter(Boolean).join(" \u00b7 ") || "Unavailable"}</b></div>
      <div><small>Requesting advisor</small><b>{request.advisor?.fullName || "Unavailable"}</b></div>
      <div><small>Term</small><b>{request.term ? `${request.term.season} ${request.term.academicYear}` : "Unavailable"}</b></div>
      <div><small>Submitted at</small><b>{date(request.submittedAt)}</b></div>
      <div><small>Payment status</small><b>{payment.label}</b></div>
      {request.decidedBy?.fullName && <div><small>Decided by</small><b>{request.decidedBy.fullName}{request.decidedAt && <> &middot; {date(request.decidedAt)}</>}</b></div>}
    </div>
        {role === "advising_student" && request.requestStatus === "Approved" && payment.needsAction && (
          <Button component="a" href="#settlement" variant="contained" className="extra-hours-payment-link">Go to payment options</Button>
        )}
        <section className="extra-hours-costs" aria-label="Courses and cost">
          <Table label="Extra-hours course costs" rows={request.courses || []} columns={itemColumns} />
          <p className="extra-hours-bill-total">Total cost <strong>{egp(request.totalCost)}</strong></p>
        </section>
        {eligibility}
        {request.responseNote && <section className="removal-detail-reason"><h3>Coordinator response</h3><p>{request.responseNote}</p></section>}
        {children}
        <details className="extra-hours-disclosure"><summary>Status and decision history</summary>
          {showDecisionDetails && <p>
            <strong>Decision recorded</strong>
            {request.decidedBy?.fullName && <> by {request.decidedBy.fullName}</>}
            {request.decidedAt && <> · {date(request.decidedAt)}</>}
          </p>}
          <Table label="Status and decision history" rows={statusHistory} columns={[
            { label: "Status", key: "status" }, { label: "Changed by", render: h => h.changedBy?.fullName || "Unavailable" },
            { label: "Note", key: "note" }, { label: "Date", render: h => date(h.changedAt) },
          ]} empty="No recorded history for this request." />
        </details>
  </Panel>;
}

export function ExtraHoursRequests({ ctx, student, initialTerm = "", standalone = false }) {
  const [filters, setFilters] = useState({ studentId: "", requester: "", status: "", settlementOption: "", settlementStatus: "" });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useDetailSelection("");
  const creating = selected === "new";
  const canCreate = student && ctx.role === "advisor" && Boolean(idOf(ctx.user)) && idOf(student.assignedAdvisor) === idOf(ctx.user);
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const query = new URLSearchParams(Object.entries({ ...filters, ...(student ? { studentId: student.studentId } : {}), page }).filter(([, v]) => v)).toString();
  const list = useResource(signal => ctx.demo ? Promise.resolve({ requests: [], total: 0, requesters: [] }) : ctx.api(`${root}?${query}`, { signal }), [ctx.api, ctx.demo, query]);
  const detail = useResource(signal => selected && !creating && !ctx.demo ? ctx.api(`${root}/request/${selected}`, { signal }) : Promise.resolve(null), [ctx.api, ctx.demo, selected, creating]);
  const request = detail.data?.request?._id === selected ? detail.data.request : null;
  // Preserve settlement state while the request details reload.
  const [lastRequest, setLastRequest] = useState(null);
  useEffect(() => { if (request) setLastRequest(request); }, [request]);
  const visibleRequest = request || (lastRequest?._id === selected ? lastRequest : null);
  const showSettlement = ctx.role === "advising_student" && visibleRequest?.requestStatus === "Approved";
  const change = (key, value) => { setFilters(current => ({ ...current, [key]: value })); setPage(1); };
  useEffect(() => { setNote(""); setConfirmed(false); setError(null); }, [selected]);
  async function act(action, body = {}, requestId = selected) {
    setBusy(true); setError(null);
    try {
      await ctx.api(`${root}/request/${requestId}${action === "withdraw" ? "/withdraw" : ""}`, { method: "PATCH", body });
      list.reload(); detail.reload(); ctx.reloadStudents(); ctx.notify(action === "withdraw" ? "Request withdrawn." : `Request ${body.status.toLowerCase()}.`);
      setConfirmed(false); setNote("");
    } catch (e) { setError(e); } finally { setBusy(false); }
  }
  const canWithdraw = row => ctx.role === "advisor" && idOf(row.advisor) === idOf(ctx.user) && row.requestStatus === "Pending" && row.settlementStatus === "Pending";
  return <>
    <div hidden={Boolean(selected)}>
    {standalone && <PageTitle title="Extra-hours requests" description="Track extra credit hours, decisions, and payment arrangements." />}
    {student && ctx.role === "coordinator" && <Notice>The student's assigned advisor submits extra-hours requests.</Notice>}
    <Panel title={standalone ? undefined : "Extra-hours requests"} className="request-list-panel"
      action={canCreate && <Button variant="contained" onClick={() => setSelected("new")}>Request extra credit hours</Button>}>
      {ctx.demo && <Notice>Sign in to use extra-hours requests.</Notice>}
      <FilterBar label="Extra-hours request filters" activeCount={Object.values(filters).filter(Boolean).length}
        moreCount={[filters.requester, filters.settlementOption, filters.settlementStatus].filter(Boolean).length}
        onClear={() => { setFilters({ studentId: "", requester: "", status: "", settlementOption: "", settlementStatus: "" }); setPage(1); }}
        more={<>
        {ctx.role === "coordinator" && <Select label="Requesting advisor" empty="All advisors" value={filters.requester} onChange={v => change("requester", v)} options={(list.data?.requesters || []).map(a => ({ value: a._id, label: `${a.fullName} · ${a.email}` }))} />}
        <Select label="Payment arrangement" empty="All arrangements" value={filters.settlementOption} onChange={v => change("settlementOption", v)} options={["None", "Pay Now", "Next Installment"].map(value => ({ value, label: paymentPlanLabel(value) }))} />
        <Select label="Payment status" empty="All payment statuses" value={filters.settlementStatus} onChange={v => change("settlementStatus", v)} options={settlementStatuses.map(value => ({ value, label: value === "Pending" ? "Not due yet" : value === "Deferred to Next Installment" ? "Deferred to next installment" : value }))} />
        </>}>
        {!student && ctx.role !== "advising_student" && <Field label="Search student ID"><input placeholder="e.g. 61-10004" maxLength={100} value={filters.studentId} onChange={e => change("studentId", e.target.value)} /></Field>}
        <Select label="Coordinator decision" empty="All decisions" value={filters.status} onChange={v => change("status", v)} options={["Pending", "Approved", "Rejected", "Withdrawn", "Cancelled"]} />
      </FilterBar>
      <ErrorBox error={list.error || error} retry={list.reload} />
      {list.loading ? <Loading /> : !list.error && <Table onOpenRow={busy ? undefined : row => setSelected(row._id)} paginate={false} rows={list.data?.requests || []} columns={[
        { label: "Student", render: r => <>{r.student?.studentId}<small>{r.student?.user?.fullName}</small></> },
        { label: "Advisor", render: r => r.advisor?.fullName || "Unavailable" },
        { label: "Requested hours", key: "requestedHours" },
        { label: "Total cost", render: r => egp(r.totalCost) },
        { label: "Decision", render: r => <Badge>{r.requestStatus}</Badge> },
        { label: "Payment status", render: r => <ExtraHoursPaymentStatus request={r} role={ctx.role} /> },
        { label: "Submitted", render: r => date(r.submittedAt) },
        ...(ctx.role === "advisor" ? [{ label: "Actions", render: r => canWithdraw(r) && <ActionIconButton icon="delete" label={`Withdraw extra-hours request for ${r.student?.studentId || "student"}`} disabled={busy} onClick={event => { event.stopPropagation(); act("withdraw", {}, r._id); }} /> }] : []),
      ]} />}
      {!list.error && <Pagination page={page} total={list.data?.total || 0} pageSize={list.data?.pageSize || 10} onPageChange={setPage} loading={list.loading} />}
    </Panel>
    </div>
    {creating && canCreate && <DetailScreen title="Request extra credit hours" backLabel="Back to extra-hours requests" busy={busy} onBack={() => setSelected("")}>
      <ExtraHoursForm key={student._id} ctx={ctx} student={student} initialTerm={initialTerm} onBusyChange={setBusy}
        onCreated={request => { list.reload(); setSelected(request._id); }} />
    </DetailScreen>}
    {selected && !creating && <DetailScreen title="Extra-hours request details" backLabel="Back to extra-hours requests"
      busy={busy} onBack={() => setSelected("")}>
      <ErrorBox error={detail.error || error} retry={detail.reload} />
      {!visibleRequest && detail.loading && <Loading />}
      {visibleRequest && <ExtraHoursRequestOverview request={visibleRequest} role={ctx.role} standalone={standalone}>
        {ctx.role === "coordinator" && request?.requestStatus === "Pending" && <section className="extra-hours-review" aria-label="Review request">
          <Field label="Response note"><textarea required rows={2} placeholder="Tell the student which hours you approved or why the request was rejected." maxLength={5000} value={note} onChange={e => setNote(e.target.value)} disabled={busy} /></Field>
          <label className="checkbox"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={busy} /> I confirm the eligibility rules, graduation proximity and itemized cost.</label>
          <div className="form-actions removal-detail-actions">
            <Button variant="outlined" color="error" disabled={busy || !note.trim()} onClick={() => act("decide", { status: "Rejected", responseNote: note })}>Reject</Button>
            <Button variant="contained" color="success" disabled={busy || !note.trim() || !confirmed} onClick={() => act("decide", { status: "Approved", responseNote: note })}>Approve</Button>
          </div>
        </section>}
        {showSettlement && <SettlementPanel key={visibleRequest._id} ctx={ctx} requestId={visibleRequest._id}
          onChanged={() => { list.reload(); detail.reload(); ctx.reloadStudents(); }} />}
      </ExtraHoursRequestOverview>}
    </DetailScreen>}
  </>;
}
