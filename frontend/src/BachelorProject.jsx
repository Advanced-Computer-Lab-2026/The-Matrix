import React, { useState } from "react";
import { Button } from "@mui/material";
import { ErrorBox, Loading, Notice, Panel, Select, Table, pretty, useResource } from "./components.jsx";
import "./BachelorProject.css";

function ProjectStatus({ children, tone = "neutral" }) {
  return <span className={`bp-status bp-status--${tone}`}><span aria-hidden="true" />{children}</span>;
}

function CourseReadiness({ course }) {
  if (course.activated) return <ProjectStatus tone="success">Ready to schedule</ProjectStatus>;
  let nextStep = "Request extra hours";
  if (course.requestStatus === "Pending") nextStep = "Awaiting approval";
  else if (course.requestStatus === "Approved") nextStep = ["Paid", "Deferred to Next Installment"].includes(course.settlementStatus)
    ? "Review extra-hours request" : "Awaiting settlement";
  else if (course.requestStatus === "Rejected") nextStep = "Request rejected";
  else if (course.requestStatus !== "Not requested") nextStep = "Review extra-hours request";
  return <ProjectStatus tone="warning">{nextStep}</ProjectStatus>;
}

function RequirementList({ items }) {
  return <ul>{items.map(item => {
    const missing = /^Academic results are missing for: (.+)\.$/.exec(item);
    if (!missing) return <li key={item}>{item}</li>;
    const codes = missing[1].split(", ");
    return <li key={item}><details className="bp-missing"><summary>Missing results for {codes.length} {codes.length === 1 ? "course" : "courses"}</summary>
      <ul aria-label="Courses missing results">{codes.map((code, index) => <li key={index}>{code}</li>)}</ul>
    </details></li>;
  })}</ul>;
}

export function BachelorProject({ student, ctx, terms, onOpenDraft, onOpenExtraHours, onOpenHistory }) {
  if (ctx.demo) return <Notice>Sign in to manage bachelor projects.</Notice>;
  return <LiveBachelorProject student={student} ctx={ctx} terms={terms} onOpenDraft={onOpenDraft} onOpenExtraHours={onOpenExtraHours} onOpenHistory={onOpenHistory} />;
}
function LiveBachelorProject({ student, ctx, terms, onOpenDraft, onOpenExtraHours, onOpenHistory }) {
  const [selectedSeason, setSeason] = useState("");
  const [termId, setTermId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const season = selectedSeason || (terms.terms.find(t => t.isActive)?.season === "Spring" ? "Spring" : "Winter");
  const choices = terms.terms.filter(t => t.season === season);
  const selectedTermId = choices.find(t => t._id === termId)?._id || choices.find(t => t.isActive)?._id || choices[0]?._id || "";
  const resource = useResource(signal => selectedTermId
    ? ctx.api("/student-schedules/" + encodeURIComponent(student.studentId) + "/bachelor-project?termId=" + encodeURIComponent(selectedTermId), {signal})
    : Promise.resolve(null), [ctx.api, student.studentId, selectedTermId]);
  const data = resource.data?.term?._id === selectedTermId ? resource.data : null;
  const added = Boolean(data?.bachelorProject);
  const issues = [...new Set(data?.issues || [])];
  const academicIssues = [...new Set([...(data?.eligibility.missingInformation || []), ...(data?.eligibility.issues || [])])];
  const scheduleIssues = issues.filter(issue => !academicIssues.includes(issue.replace(/^Cannot determine eligibility: /, "")));

  async function addProject() {
    if (busy || !data?.canAdd) return;
    setBusy(true); setError(null);
    try {
      await ctx.api("/student-schedules/" + encodeURIComponent(student.studentId) + "/bachelor-project", {
        method: "POST", body: { termId: selectedTermId, season, version: data.version, policyVersion: data.policyVersion },
      });
      resource.reload(); ctx.reloadStudents(); ctx.notify("Bachelor project added to the draft schedule.");
    } catch (error) { setError(error); } finally { setBusy(false); }
  }

  return <Panel className="bachelor-project">
    <div className="bp-term-picker">
      <fieldset className="bp-season" disabled={busy || terms.loading}>
        <legend>Project season</legend>
        <div>{["Winter", "Spring"].map(value => <label key={value}>
          <input type="radio" name={`project-season-${student.studentId}`} value={value} checked={season === value}
            onChange={() => { setSeason(value); setTermId(""); setError(null); }} />
          <span>{value}</span>
        </label>)}</div>
      </fieldset>
      <Select label="Project academic term" value={selectedTermId} disabled={busy || terms.loading || !choices.length}
        empty="Choose an academic term" onChange={value => { setTermId(value); setError(null); }}
        options={choices.map(t => ({ value: t._id, label: `${t.season} ${t.academicYear}${t.isActive ? " (active)" : ""}` }))} />
    </div>
    <ErrorBox error={terms.error} retry={terms.reload} />
    <ErrorBox error={resource.error} retry={resource.reload} />
    {!terms.loading && !terms.error && !selectedTermId && <Notice>No {season} term is configured. Ask an administrator to create one, or choose another season.</Notice>}
    {resource.loading || terms.loading ? <Loading /> : data && <div className="bp-content" aria-busy={busy}>
      <section className={`bp-overview${added ? " bp-overview--added" : ""}`} aria-label="Project status">
        <div className="bp-overview-heading">
          <div className="bp-overview-copy">
            <h3>{added ? "Bachelor project added" : data.canAdd ? "Ready to add the project" : "Project not added"}</h3>
          </div>
          {data.canAdd && <ProjectStatus tone="success">Eligible</ProjectStatus>}
        </div>
        {!!issues.length && <details className="bp-guidance" key={selectedTermId}>
          <summary>View requirements</summary>
          <p>Academic eligibility: {data.eligibility.status || (data.eligibility.eligible == null ? "Unavailable" : data.eligibility.eligible ? "Eligible" : "Not eligible")}</p>
          <div className="bp-requirement-groups">
            {academicIssues.length > 0 && <section><h4>Academic record</h4>
              <RequirementList items={academicIssues} />
              {onOpenHistory && <Button onClick={onOpenHistory}>Open academic history</Button>}
            </section>}
            {scheduleIssues.length > 0 && <section><h4>{academicIssues.length ? "Term and schedule" : "Registration requirements"}</h4>
              <RequirementList items={scheduleIssues} />
              {onOpenDraft && <Button onClick={() => onOpenDraft(selectedTermId)}>Review draft schedule</Button>}
            </section>}
          </div>
        </details>}
        <ErrorBox error={error} />
        {(added || data.canAdd) && <div className="bp-actions">
          {added ? <>
            <Button type="button" variant="contained" disabled={busy || !onOpenDraft}
              onClick={() => onOpenDraft?.(selectedTermId)}>Edit companion courses</Button>
            <Button type="button" disabled={busy || !onOpenExtraHours}
              onClick={() => onOpenExtraHours?.(selectedTermId)}>Extra-hours requests</Button>
          </> : <>
            <Button type="button" variant="contained" disabled={busy || !data.canAdd}
              onClick={addProject}>{busy ? "Adding project…" : "Add bachelor project"}</Button>
            <span className="bp-action-hint">Saves to the draft for this term.</span>
          </>}
        </div>}
      </section>
      <section className="bp-companions" aria-labelledby="bp-companions-heading">
        <div className="bp-section-heading"><h3 id="bp-companions-heading">Companion courses</h3><span className="bp-total">{data.companions.total} selected</span></div>
        {data.companions.total > 0 && <dl className="bp-metrics">
          {[
            ["Courses selected", data.companions.total, "of 4 maximum", 4],
            ["Core courses", data.companions.core, "of 2 maximum", 2],
            ["Humanities", data.companions.humanities, "of 2 maximum", 2],
            ["Extra credit hours", data.companions.hours, "across selected courses", null],
          ].map(([label, value, caption, limit]) => <div key={label} className={limit && value > limit ? "bp-metric--over" : undefined}>
            <dt>{label}</dt><dd>{value}<span>{caption}</span></dd>
          </div>)}
        </dl>}
        {data.settlements.length ? <>
          <p className="bp-settlement-note">Each course needs extra-hours approval and payment, or a confirmed payment deferral, before it can be scheduled.</p>
          <Table label="Bachelor project companion courses" rows={data.settlements} rowKey="courseId" paginate={false} columns={[
            { label: "Course", render: c => <><b>{c.name || c.code}</b><small>{c.name && c.code + " · "}{c.category ? pretty(c.category) : "Not permitted"} · {c.creditHours} credit hours</small></> },
            { label: "Approval & payment", render: c => <div className="bp-course-settlement"><span><span>Approval:</span> {c.requestStatus}</span><span><span>Payment:</span> {c.settlementStatus}</span></div> },
            { label: "Next step", render: c => <CourseReadiness course={c} /> },
          ]} />
        </> : <p className="bp-empty">No companion courses selected. This student can take the project on its own.</p>}
        <details className="bp-guidance">
          <summary>Which courses can accompany the project?</summary>
          <ul>
            <li>Select up to four courses: at most two core courses and two permitted humanities.</li>
            <li>Permitted humanities: German courses, Seminar, Introduction to Management, and Project Management.</li>
            <li>All companion-course credit hours require extra-hours approval and payment or a confirmed payment deferral before scheduling.</li>
          </ul>
        </details>
      </section>
    </div>}
  </Panel>;
}
