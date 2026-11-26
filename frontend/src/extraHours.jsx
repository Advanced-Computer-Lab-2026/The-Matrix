import React, { useEffect, useState } from "react";
import { Button } from "@mui/material";
import { PageTitle } from "./App.jsx";
import { DetailScreen, useDetailSelection, Badge, ErrorBox, Field, FilterBar, Loading, Notice, Pagination, Panel, Select, Table, date, idOf, pretty, useResource } from "./components.jsx";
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
  const pendingReview = role === "coordinator" && request.requestStatus === "Pending";
  const statusHistory = request.statusHistory || [];
  const decisionInHistory = statusHistory.some(event =>
    (event.status === "Approved" || event.status === "Rejected") && event.changedBy?.fullName && event.changedAt
  );
  const showDecisionDetails = !decisionInHistory && (request.decidedBy?.fullName || request.decidedAt);
  const eligibility = <details className="extra-hours-disclosure" open>
    <summary>Eligibility at submission</summary>
    <dl className="extra-hours-record-fields">
      <div><dt>On probation</dt><dd>{yesNo(checks.isOnProbation)}</dd></div>
      <div><dt>Graduating within one year</dt><dd>{yesNo(checks.graduatingWithinOneYear)}<small>Advisor declaration</small></dd></div>
      <div><dt>Standard credit-hour allowance</dt><dd>{checks.standardAllowance ?? "Unavailable"}</dd></div>
      <div><dt>Maximum allowed hours</dt><dd>{checks.maximumAllowedHours ?? "Unavailable"}</dd></div>
      <div><dt>Selected hours when checked</dt><dd>{checks.currentSelectedHours ?? "Unavailable"}</dd></div>
      <div><dt>Eligible for extra hours</dt><dd>{yesNo(checks.eligible)}</dd></div>
    </dl>
  </details>;
  return <div className="extra-hours-overview">
    <header className="extra-hours-summary">
      <div>
        <Heading>Extra-hours request details</Heading>
        <dl className="extra-hours-status-summary">
          <div><dt>Coordinator decision</dt><dd><Badge>{request.requestStatus}</Badge></dd></div>
          <div><dt>Payment status</dt><dd><Badge>{payment.label}</Badge></dd></div>
        </dl>
        {request.settlementStatus !== "Paid" && payment.message && <p>{payment.message}</p>}
        {role === "advising_student" && request.requestStatus === "Approved" && payment.needsAction && (
          <Button component="a" href="#settlement" variant="contained" className="extra-hours-payment-link">Go to payment options</Button>
        )}
      </div>
      <dl className="extra-hours-amount">
        <div><dt>Total cost</dt><dd>{egp(request.totalCost)}</dd></div>
        <div><dt>Extra credit hours</dt><dd>{request.requestedHours}</dd></div>
      </dl>
    </header>
    <div className="extra-hours-detail-grid">
      <div className="extra-hours-main">
        <Panel title="Courses and cost breakdown" className="extra-hours-costs">
          <Table label="Extra-hours course costs" rows={request.courses || []} columns={itemColumns} />
        </Panel>
        {pendingReview && eligibility}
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
      </div>
      <aside className="extra-hours-information" aria-label="Request information">
        <h2>Request information</h2>
        <dl className="extra-hours-record-fields">
          <div><dt>Student</dt><dd>{request.student?.user?.fullName || "Unavailable"}<small>{request.student?.studentId}</small></dd></div>
          <div><dt>Requesting advisor</dt><dd>{request.advisor?.fullName || "Unavailable"}</dd></div>
          <div><dt>Academic term</dt><dd>{request.term ? `${request.term.season} ${request.term.academicYear}` : "Unavailable"}</dd></div>
          <div><dt>Submitted</dt><dd>{date(request.submittedAt)}</dd></div>
        </dl>
        {request.responseNote && <div className="extra-hours-response"><h3>Coordinator response</h3><p>{request.responseNote}</p></div>}
        {!pendingReview && eligibility}
      </aside>
    </div>
  </div>;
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
    {standalone && <PageTitle title="Extra-hours requests" description="Track extra credit hours, decisions, and payment arrangements." />}
    {!student && ctx.role === "advisor" && <Notice>To request extra hours, open a student's profile and select Extra-Hours.</Notice>}
    {student && ctx.role === "coordinator" && <Notice>The student's assigned advisor submits extra-hours requests.</Notice>}
    <Panel title={standalone ? undefined : "Extra-hours requests"} className="request-list-panel"
      action={canCreate && <Button variant="contained" onClick={() => setSelected("new")}>Request extra credit hours</Button>}>
      {ctx.demo && <Notice>Sign in to use extra-hours requests.</Notice>}
      {!student && ctx.role === "advisor" && <Notice>To submit a request, open a student's profile and select Extra-hours.</Notice>}
      <FilterBar label="Extra-hours request filters" activeCount={Object.values(filters).filter(Boolean).length}
        moreCount={[filters.requester, filters.settlementOption, filters.settlementStatus].filter(Boolean).length}
        onClear={() => { setFilters({ studentId: "", requester: "", status: "", settlementOption: "", settlementStatus: "" }); setPage(1); }}
        more={<>
        {ctx.role === "coordinator" && <Select label="Requesting advisor" empty="All advisors" value={filters.requester} onChange={v => change("requester", v)} options={(list.data?.requesters || []).map(a => ({ value: a._id, label: `${a.fullName} · ${a.email}` }))} />}
        <Select label="Payment arrangement" empty="All arrangements" value={filters.settlementOption} onChange={v => change("settlementOption", v)} options={["None", "Pay Now", "Next Installment"].map(value => ({ value, label: paymentPlanLabel(value) }))} />
        <Select label="Payment status" empty="All payment statuses" value={filters.settlementStatus} onChange={v => change("settlementStatus", v)} options={settlementStatuses.map(value => ({ value, label: value === "Pending" ? "Not due yet" : value === "Deferred to Next Installment" ? "Deferred to next installment" : value }))} />
        </>}>
        {!student && ctx.role !== "advising_student" && <Field label="Search student ID"><input maxLength={100} value={filters.studentId} onChange={e => change("studentId", e.target.value)} /></Field>}
        <Select label="Coordinator decision" empty="All decisions" value={filters.status} onChange={v => change("status", v)} options={["Pending", "Approved", "Rejected", "Withdrawn", "Cancelled"]} />
      </FilterBar>
      <ErrorBox error={list.error} retry={list.reload} />
      {list.loading ? <Loading /> : !list.error && <Table onOpenRow={busy ? undefined : row => setSelected(row._id)} paginate={false} rows={list.data?.requests || []} columns={[
        { label: "Student", render: r => <>{r.student?.studentId}<small>{r.student?.user?.fullName}</small></> },
        { label: "Advisor", render: r => r.advisor?.fullName || "Unavailable" },
        { label: "Requested hours", key: "requestedHours" },
        { label: "Total cost", render: r => egp(r.totalCost) },
        { label: "Decision", render: r => <Badge>{r.requestStatus}</Badge> },
        { label: "Payment status", render: r => <ExtraHoursPaymentStatus request={r} role={ctx.role} /> },
        { label: "Submitted", render: r => date(r.submittedAt) },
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
        {ctx.role === "coordinator" && request?.requestStatus === "Pending" && <Panel title="Review request" className="extra-hours-review">
          <Field label="Response note (required)"><textarea required maxLength={5000} value={note} onChange={e => setNote(e.target.value)} disabled={busy} /></Field>
          <label className="checkbox"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={busy} /> I confirm the eligibility rules, graduation proximity and itemized cost.</label>
          <div className="form-actions"><button className="primary" disabled={busy || !note.trim() || !confirmed} onClick={() => act("decide", { status: "Approved", responseNote: note })}>Approve</button><button disabled={busy || !note.trim()} onClick={() => act("decide", { status: "Rejected", responseNote: note })}>Reject</button></div>
        </Panel>}
        {canWithdraw && <button disabled={busy} onClick={() => act("withdraw")}>Withdraw request</button>}
        {showSettlement && <SettlementPanel key={visibleRequest._id} ctx={ctx} requestId={visibleRequest._id}
          onChanged={() => { list.reload(); detail.reload(); ctx.reloadStudents(); }} />}
      </ExtraHoursRequestOverview>}
    </DetailScreen>}
  </>;
}
