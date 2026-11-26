import { Button } from "@mui/material";
import React, { useEffect, useState } from "react";
import {
  FilterBar, Badge, Confirm, DetailScreen, Empty, ErrorBox, Field, Loading, Notice, Pagination, Panel, Select, Table,
  date, useDetailSelection, useResource,
} from "./components.jsx";

const root = "/graduation-plans";
const reviewTabs = ["Graduation plan", "Planned terms", "Exit exam", "Coordinator decisions"];
const SEASONS = { Winter: 0, Spring: 1, Summer: 2 };
const termIndex = ({ academicYear, season }) => {
  const match = /^(\d{4})\/(\d{4})$/.exec(academicYear || "");
  return match && season in SEASONS ? Number(match[1]) * 3 + SEASONS[season] : null;
};
const fitsWithinOneYear = terms => {
  const indexes = (terms || []).map(termIndex);
  return indexes.length > 0 && !indexes.includes(null) && Math.max(...indexes) - Math.min(...indexes) <= 2;
};
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const statusLabel = status => ({
  Submitted: "Submitted · awaiting decision",
  Accepted: "Accepted",
  Rejected: "Rejected · returned to draft",
}[status] || status);

function PlanSummary({ plan, showStudent = true }) {
  return (
    <div className="detail-grid">
      {showStudent && <div>
        <small>Student</small>
        <b>{plan.student?.studentId || "Unavailable"} · {plan.student?.user?.fullName || "Unnamed"}</b>
      </div>}
      {showStudent && <div>
        <small>Student email</small>
        <b>{plan.student?.user?.email || "—"}</b>
      </div>}
      <div>
        <small>Advisor</small>
        <b>{plan.advisor?.fullName || "Unavailable"}</b>
      </div>
      <div>
        <small>Advisor email</small>
        <b>{plan.advisor?.email || "—"}</b>
      </div>
      <div>
        <small>Status</small>
        <b><Badge>{statusLabel(plan.displayStatus)}</Badge></b>
      </div>
      <div>
        <small>Submitted</small>
        <b>{date(plan.submittedAt)}</b>
      </div>
      {plan.acceptedAt && <div>
        <small>Accepted</small>
        <b>{date(plan.acceptedAt)}</b>
      </div>}
      <div>
        <small>Planned courses</small>
        <b>{plural(plan.courseCount, "course")} · {plural(plan.totalCreditHours, "credit hour")}</b>
      </div>
    </div>
  );
}

function PlanTerms({ plan }) {
  if (!plan.plannedTerms?.length) return <Empty title="No planned terms" />;
  return plan.plannedTerms.map(term => (
    <section key={term._id || `${term.academicYear}-${term.season}`} className="graduation-term">
      <h3>{term.season} {term.academicYear} <small>· {plural(term.courses?.length || 0, "course")} · {plural(term.creditHours, "credit hour")}</small></h3>
      <Table label={`${term.season} ${term.academicYear} courses`} rows={term.courses || []} columns={[
        { label: "Code", render: c => c?.code || "Unavailable course" },
        { label: "Course", render: c => c?.name || "—" },
        { label: "Credit hours", render: c => c?.creditHours ?? "—" },
      ]} empty="No courses in this term." />
    </section>
  ));
}

function ExitExam({ plan, showHeading = true }) {
  const exam = plan.exitExamRequest;
  if (!exam) return null;
  return (
    <Panel title={showHeading ? "Exit exam" : undefined}>
      <div className="detail-grid">
        <div><small>Course</small><b>{exam.course?.code} · {exam.course?.name}</b></div>
        <div><small>Status</small><b><Badge>{exam.status}</Badge></b></div>
        <div><small>Reason</small><b>{exam.reason}</b></div>
        {exam.responseNote && <div><small>Coordinator note</small><b>{exam.responseNote}</b></div>}
      </div>
    </Panel>
  );
}

function DecisionHistory({ plan }) {
  if (!plan.decisionHistory?.length) return null;
  return (
      <Table label="Coordinator decisions" rows={[...plan.decisionHistory].reverse()} columns={[
        { label: "Decision", render: d => <Badge>{d.decision}</Badge> },
        { label: "Response note", render: d => d.responseNote || "—" },
        { label: "Coordinator", render: d => d.coordinator?.fullName || "—" },
        { label: "Decided", render: d => date(d.decidedAt) },
      ]} />
  );
}

function DecisionForm({ ctx, plan, onDecided }) {
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState("");
  useEffect(() => { setNote(""); setConfirmed(false); }, [plan._id]);
  const exam = plan.exitExamRequest;
  const blockers = [
    !fitsWithinOneYear(plan.plannedTerms) && "The plan spans more than one year (the next Winter, Spring and Summer terms), so it cannot be accepted.",
    exam && exam.status !== "Approved" && `The exit-exam request for ${exam.course?.code || "this course"} is ${exam.status.toLowerCase()}, so the plan cannot be accepted yet.`,
  ].filter(Boolean);
  async function decide(decision) {
    const result = await ctx.api(`${root}/${plan._id}/decision`, {
      method: "PATCH",
      body: { decision, responseNote: note, ...(decision === "Accepted" ? { confirmOneYear: confirmed } : {}) },
    });
    ctx.notify(result.message);
    onDecided();
  }
  return (
    <>
      {blockers.map(text => <Notice key={text} kind="warning">{text}</Notice>)}
      <Field label="Response note (required)" hint="Sent to the advisor with your decision.">
        <textarea required rows={3} maxLength={2000} value={note} onChange={e => setNote(e.target.value)} />
      </Field>
      <label className="checkbox">
        <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
        {" "}I confirm the student can complete the remaining graduation requirements within one year (required to accept).
      </label>
      <div className="form-actions">
        <Button variant="contained" disabled={!note.trim() || !confirmed || blockers.length > 0}
          onClick={() => setPending("Accepted")}>Accept plan</Button>
        <Button variant="outlined" color="error" disabled={!note.trim()} onClick={() => setPending("Rejected")}>Reject plan</Button>
      </div>
      {pending && <Confirm
        title={pending === "Accepted" ? "Accept graduation plan?" : "Reject graduation plan?"}
        confirmLabel={pending === "Accepted" ? "Accept plan" : "Reject plan"}
        color={pending === "Accepted" ? "primary" : "error"}
        text={pending === "Accepted"
          ? `The plan for ${plan.student?.studentId} becomes final and visible to the student.`
          : `The plan for ${plan.student?.studentId} returns to ${plan.advisor?.fullName || "its advisor"} as a private draft to be corrected and resubmitted.`}
        onConfirm={() => decide(pending)}
        onClose={() => setPending("")} />}
    </>
  );
}

export function GraduationPlans({ ctx }) {
  const coordinator = ctx.role === "coordinator";
  const [filters, setFilters] = useState({ search: "", status: "", advisor: "", from: "", to: "" });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useDetailSelection("");
  const [activeTab, setActiveTab] = useState(0);
  const query = new URLSearchParams(Object.entries({ ...filters, page }).filter(([, v]) => v)).toString();
  const list = useResource(signal => ctx.demo
    ? Promise.resolve({ plans: [], total: 0, advisors: [] })
    : ctx.api(`${root}?${query}`, { signal }), [ctx.api, ctx.demo, query]);
  const detail = useResource(signal => selected && !ctx.demo
    ? ctx.api(`${root}/${selected}`, { signal })
    : Promise.resolve(null), [ctx.api, ctx.demo, selected]);
  const plan = detail.data?.graduationPlan?._id === selected ? detail.data.graduationPlan : null;
  const change = (key, value) => { setFilters(current => ({ ...current, [key]: value })); setPage(1); };
  const statusOptions = [
    { value: "Submitted", label: "Submitted · awaiting decision" },
    { value: "Accepted", label: "Accepted" },
    ...(coordinator ? [] : [{ value: "Rejected", label: "Rejected · returned to draft" }]),
  ];
  const total = list.data?.total || 0;
  const pageSize = list.data?.pageSize || 10;
  return <>
    <div hidden={Boolean(selected)}>
      <Panel className="request-list-panel graduation-plans-list">
        <div className="request-list-toolbar">
          <span>{list.loading ? "Loading plans…" : list.error ? "Submitted plans" : `${total} submitted ${total === 1 ? "plan" : "plans"}`}</span>
        </div>
        {ctx.demo && <Notice>Sign in to view graduation plans.</Notice>}
        <FilterBar label="Graduation plan filters" activeCount={Object.values(filters).filter(Boolean).length}
          moreCount={[filters.advisor, filters.from, filters.to].filter(Boolean).length}
          onClear={() => { setFilters({ search: "", status: "", advisor: "", from: "", to: "" }); setPage(1); }}
          more={<>
          {coordinator && <Select label="Advisor" empty="All advisors" value={filters.advisor} onChange={v => change("advisor", v)}
            options={(list.data?.advisors || []).map(a => ({ value: a._id, label: `${a.fullName} · ${a.email}` }))} />}
          <Field label="Submitted from (UTC)"><input type="date" value={filters.from} max={filters.to || undefined} onChange={e => change("from", e.target.value)} /></Field>
          <Field label="Submitted through (UTC)"><input type="date" value={filters.to} min={filters.from || undefined} onChange={e => change("to", e.target.value)} /></Field>
          </>}>
          <Field label="Search plans">
            <input type="search" placeholder="Student ID, advisor or GUC email" value={filters.search} maxLength={200} onChange={e => change("search", e.target.value)} />
          </Field>
          <Select label="Status" empty="All statuses" value={filters.status} onChange={v => change("status", v)} options={statusOptions} />
        </FilterBar>
        <ErrorBox error={list.error} />
        {list.loading ? <Loading /> : !list.error && (list.data?.plans?.length ? <Table onOpenRow={row => setSelected(row._id)} paginate={false} label="Graduation plans" rows={list.data.plans}
          empty={Object.values(filters).some(Boolean) ? "No graduation plans match these filters." : "No submitted graduation plans yet."}
          columns={[
            { label: "Student", render: p => <>{p.student?.studentId || "Unavailable"}<small>{p.student?.user?.fullName}</small></> },
            { label: "Advisor", render: p => <>{p.advisor?.fullName || "Unavailable"}<small>{p.advisor?.email}</small></> },
            { label: "Planned terms", hideOnMobile: true, render: p => p.plannedTerms.map(t => `${t.season} ${t.academicYear}`).join(", ") || "—" },
            { label: "Courses", hideOnMobile: true, render: p => `${p.courseCount} · ${p.totalCreditHours} h` },
            { label: "Status", render: p => <Badge>{statusLabel(p.displayStatus)}</Badge> },
            { label: "Submitted", render: p => date(p.submittedAt) },
          ]} /> : <Empty title={Object.values(filters).some(Boolean) ? "No matching plans" : "No submitted plans yet"}>
            {Object.values(filters).some(Boolean) ? "Try a different search or clear your filters." : "Submitted graduation plans will appear here for review."}
          </Empty>)}
        {!list.error && <Pagination page={page} total={total} pageSize={pageSize} onPageChange={setPage} loading={list.loading} noun="plans" />}
      </Panel>
    </div>
    {selected && <DetailScreen title="Graduation plan" backLabel="Back to graduation plans" onBack={() => { setActiveTab(0); setSelected(""); }}>
      <ErrorBox error={detail.error} />
      {detail.loading ? <Loading /> : plan && <>
        <div className="tabs" role="tablist" aria-label="Graduation plan sections">
          {reviewTabs.map((label, index) => <button type="button" key={label} role="tab" id={`plan-tab-${index}`}
            aria-controls={`plan-section-${index}`} aria-selected={activeTab === index}
            tabIndex={activeTab === index ? 0 : -1} className={activeTab === index ? "active" : ""}
            onClick={() => setActiveTab(index)} onKeyDown={event => {
              const last = reviewTabs.length - 1;
              const next = { Home: 0, End: last, ArrowRight: (index + 1) % reviewTabs.length,
                ArrowLeft: (index + last) % reviewTabs.length }[event.key];
              if (next === undefined) return;
              event.preventDefault();
              setActiveTab(next);
              event.currentTarget.parentElement.children[next].focus();
            }}>{label}</button>)}
        </div>
        <section role="tabpanel" id="plan-section-0" aria-labelledby="plan-tab-0" hidden={activeTab !== 0}>
        <PlanSummary plan={plan} />
        {!coordinator && plan.displayStatus === "Rejected" && <Notice kind="warning">
          The coordinator rejected this plan and returned it to your private drafts. Correct it and submit it again.
          {plan.lastDecision?.responseNote && <> Note: “{plan.lastDecision.responseNote}”</>}
        </Notice>}
        </section>
        <section role="tabpanel" id="plan-section-1" aria-labelledby="plan-tab-1" hidden={activeTab !== 1}>
        <PlanTerms plan={plan} />
        </section>
        <section role="tabpanel" id="plan-section-2" aria-labelledby="plan-tab-2" hidden={activeTab !== 2}>
          {plan.exitExamRequest ? <ExitExam plan={plan} showHeading={false} /> : <Notice>No exit exam requested.</Notice>}
        </section>
        <section role="tabpanel" id="plan-section-3" aria-labelledby="plan-tab-3" hidden={activeTab !== 3}>
        {coordinator && plan.status === "Submitted" &&
          <DecisionForm ctx={ctx} plan={plan} onDecided={() => { detail.reload(); list.reload(); }} />}
        <DecisionHistory plan={plan} />
        {!plan.decisionHistory?.length && !(coordinator && plan.status === "Submitted") &&
          <Notice>{plan.lastDecision?.responseNote || (plan.status === "Submitted" ? "Awaiting coordinator decision." : statusLabel(plan.displayStatus))}</Notice>}
        </section>
      </>}
    </DetailScreen>}
  </>;
}

export function MyGraduationPlan({ ctx }) {
  const resource = useResource(signal => ctx.demo
    ? Promise.resolve({ graduationPlan: null })
    : ctx.api(`${root}/my`, { signal }), [ctx.api, ctx.demo]);
  const plan = resource.data?.graduationPlan;
  if (resource.loading) return <Loading />;
  if (resource.error) return <ErrorBox error={resource.error} />;
  if (!plan) return (
    <Panel title="My graduation plan">
      <Empty title="No accepted graduation plan yet">
        Your graduation plan appears here once your advisor submits it and the coordinator accepts it.
      </Empty>
    </Panel>
  );
  return <>
    <Panel title="My graduation plan"><PlanSummary plan={plan} showStudent={false} />
      {plan.lastDecision?.responseNote && <Notice kind="success">Coordinator note: {plan.lastDecision.responseNote}</Notice>}
    </Panel>
    <Panel title="Planned terms"><PlanTerms plan={plan} /></Panel>
    <ExitExam plan={plan} />
  </>;
}
