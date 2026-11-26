import React, { useState } from "react";
import { Button, Drawer, Tooltip } from "@mui/material";
import { Badge, ErrorBox, Loading, Notice, Panel, Select, pretty, useResource } from "./components.jsx";
import "./BachelorProject.css";

export function BachelorProjectStatus({ data, busy, onAdd, onOpenDraft, onOpenExtraHours, onOpenEligibility }) {
  const assigned = Boolean(data.bachelorProject);
  const termLabel = `${data.term.season} ${data.term.academicYear}`;
  return <>
    <section className={`bachelor-project-status${assigned ? " is-assigned" : ""}`} aria-label="Bachelor project assignment">
      <div className="bachelor-project-status-icon" aria-hidden="true">{assigned ? "✓" : "◇"}</div>
      <div className="bachelor-project-status-copy">
        <h3>{assigned ? "Bachelor project assigned" : "Bachelor project not assigned yet"}</h3>
        <p className="bachelor-project-term">{termLabel}</p>
        {assigned && <p>Added to this term’s schedule. Additional courses are optional.</p>}
      </div>
      {!assigned && <button type="button" className="portal-add-button primary" disabled={busy || !data.canAdd} onClick={onAdd}>{busy ? "Adding…" : "Add bachelor project"}</button>}
    </section>
    <ProjectEligibilityDetails data={data} />
    {assigned && <section className="bachelor-companions" aria-labelledby="bachelor-companions-title">
      <header className="bachelor-companions-heading">
        <div><span className="bachelor-project-eyebrow">Optional</span><h3 id="bachelor-companions-title">Courses alongside the project</h3></div>
        <button className={data.companions.total ? undefined : "portal-add-button"} type="button" disabled={busy} onClick={onOpenDraft}>{data.companions.total ? "Manage courses" : "Add optional courses"}</button>
      </header>
      {data.companions.total > 0 ? <>
        <div className="bachelor-companion-counts">
          <span><b>{data.companions.total}/4</b> courses</span><span><b>{data.companions.core}/2</b> core</span>
          <span><b>{data.companions.humanities}/2</b> humanities</span><span><b>{data.companions.hours}</b> extra hours</span>
        </div>
        <ul className="bp-companion-cards">{data.settlements.map(course => <li key={course.courseId}>
          <div className="bp-companion-title"><div><b>{course.code}</b><span>{course.name}</span></div><Badge>{course.activated ? "Activated" : "Awaiting approval or settlement"}</Badge></div>
          <dl>{[["Category", pretty(course.category)], ["Extra hours", course.creditHours], ["Approval", course.requestStatus], ["Settlement", course.settlementStatus]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </li>)}</ul>
        <div className="bachelor-companion-settlement"><p>Additional courses need extra-hours approval and payment or confirmed deferral.</p>
          <button type="button" disabled={busy} onClick={onOpenExtraHours}>Manage extra-hours requests</button></div>
      </> : null}
      <details className="bachelor-course-guidance"><summary>Rules for optional courses</summary>
        <p>You may add up to four courses: two core and two humanities. Each additional course requires extra-hours approval and payment or confirmed deferral.</p>
        <p>Humanities include German courses, Seminar, Introduction to Management and Project Management.</p>
      </details>
    </section>}
  </>;
}

function ProjectEligibilityDetails({ data }) {
  const eligibility = data.eligibility;
  const records = eligibility.missingRecords || [];
  const issues = [...new Set(data.issues || [])];
  const missingMessage = issues.find(issue => /Academic results are missing for:/.test(issue));
  const codes = records.length ? records : (missingMessage?.split("Academic results are missing for:")[1] || "").replace(/\.$/, "").split(",").map(code => ({ code: code.trim() })).filter(course => course.code);
  const otherIssues = issues.filter(issue => !/Academic results are missing for:/.test(issue)).map(issue => {
    if (issue.startsWith("Complete semesters")) return "Academic requirements are not met.";
    if (issue.startsWith("A bachelor project permits")) return "Too many additional courses selected.";
    if (issue.startsWith("Settle all companion")) return "Extra hours need approval and settlement.";
    return issue;
  });
  const status = eligibility.eligible == null ? "Needs academic results" : eligibility.eligible ? "Eligible" : "Not eligible yet";
  return <details className="bp-eligibility-overview">
    <summary>Eligibility details</summary>
    <p><strong>{status}</strong></p>
    {!!codes.length && <details className="bp-results-needed">
      <summary>Courses with missing results ({codes.length})</summary>
      <p>Update academic history</p>
      <ul>{codes.map((course, index) => <li key={course._id || course.code || index}><Tooltip title={course.name || course.code} arrow><span tabIndex={0}>{course.code}</span></Tooltip></li>)}</ul>
    </details>}
    {!!otherIssues.length && <section className="bp-next-steps"><ul>{otherIssues.map(issue => <li key={issue}>{issue}</li>)}</ul></section>}
    <details className="bp-project-rules">
      <summary>Project rules</summary>
      <ul>
        <li>Complete semesters 1–6 and English/RPW. Up to 2 failed semester courses may remain if English/RPW is complete.</li>
        <li>Up to 4 additional courses: 2 core and 2 humanities.</li>
        <li>Additional courses require extra-hours approval and payment or confirmed deferral.</li>
      </ul>
    </details>
  </details>;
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

function EligibilityChecklist({ eligibility }) {
  const remaining = eligibility.remainingCourses;
  const english = eligibility.incompleteEnglish;
  const unknown = courses => !courses || courses.some(course => !course.status || course.status === "unknown");
  const failed = remaining?.filter(course => course.status === "failed").length;
  const semesterGaps = !Array.isArray(eligibility.missingSemesters) || eligibility.missingSemesters.length > 0;
  const englishGaps = !Array.isArray(eligibility.missingEnglishCodes) || eligibility.missingEnglishCodes.length > 0;
  const outcome = (blocked, incomplete) => blocked ? "Not satisfied" : incomplete ? "Undetermined" : "Satisfied";
  const englishBlocked = english?.some(course => course.status && course.status !== "unknown");
  const semesterBlocked = failed > 2 || remaining?.some(course => course.status && !["unknown", "failed"].includes(course.status))
    || (failed > 0 && englishBlocked);
  const rows = [
    ["Semesters 1–6", outcome(semesterBlocked, semesterGaps || unknown(remaining) || (failed > 0 && !eligibility.failedCourseException))],
    ["At most two failed courses", outcome(failed > 2, semesterGaps || unknown(remaining))],
    ["English and RPW completed", outcome(englishBlocked, englishGaps || unknown(english))],
  ];
  return <dl className="bp-checklist">{rows.map(([label, status]) => <div key={label}>
    <dt>{label}</dt><dd data-state={status}>{status}</dd>
  </div>)}</dl>;
}

export function BachelorProject({ student, ctx, terms, onOpenDraft, onOpenExtraHours, onOpenHistory }) {
  if (ctx.demo) return <Notice>Sign in to manage bachelor projects.</Notice>;
  return <LiveBachelorProject student={student} ctx={ctx} terms={terms} onOpenDraft={onOpenDraft} onOpenExtraHours={onOpenExtraHours} onOpenHistory={onOpenHistory} />;
}
function LiveBachelorProject({ student, ctx, terms, onOpenDraft, onOpenExtraHours, onOpenHistory }) {
  const [selectedSeason, setSeason] = useState("");
  const [termId, setTermId] = useState("");
  const [drawer, setDrawer] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const season = selectedSeason || (terms.terms.find(t => t.isActive)?.season === "Spring" ? "Spring" : "Winter");
  const choices = terms.terms.filter(t => t.season === season);
  const selectedTermId = choices.find(t => t._id === termId)?._id || choices.find(t => t.isActive)?._id || choices[0]?._id || "";
  const resource = useResource(signal => selectedTermId
    ? ctx.api("/student-schedules/" + encodeURIComponent(student.studentId) + "/bachelor-project?termId=" + encodeURIComponent(selectedTermId), {signal})
    : Promise.resolve(null), [ctx.api, student.studentId, selectedTermId]);
  const data = resource.data?.term?._id === selectedTermId ? resource.data : null;
  const issues = [...new Set(data?.issues || [])];
  const academicIssues = [...new Set([...(data?.eligibility.missingInformation || []), ...(data?.eligibility.issues || [])])];
  const scheduleIssues = issues.filter(issue => !academicIssues.includes(issue.replace(/^Cannot determine eligibility: /, "")));

  const eligibility = data?.eligibility;
  const eligibilityLabel = eligibility?.eligible == null ? "Undetermined" : eligibility.eligible ? "Eligible" : "Not eligible";
  const missing = eligibility?.missingRecords || [];
  const academicNotes = academicIssues.filter(note => !missing.length || !note.startsWith("Academic results are missing for:"));
  const drawerTitle = drawer === "courses" ? "Manage companion courses" : "Eligibility details";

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
        <legend>Project term &amp; season</legend>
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
    {resource.loading || terms.loading ? <Loading /> : data && <div className="bp-layout" aria-busy={busy}>
      <BachelorProjectStatus data={data} busy={busy} onAdd={addProject}
        onOpenDraft={() => onOpenDraft?.(selectedTermId)}
        onOpenExtraHours={() => onOpenExtraHours?.(selectedTermId)}
        onOpenEligibility={() => setDrawer("eligibility")} />
      <ErrorBox error={error} />
      <Drawer anchor="right" open={Boolean(drawer)} onClose={() => setDrawer(null)}
        slotProps={{ paper: { className: "bp-drawer", role: "dialog", "aria-modal": true, "aria-labelledby": "bp-drawer-title" } }}>
        <div className="bp-drawer-head"><h2 id="bp-drawer-title">{drawerTitle}</h2>
          <Button autoFocus onClick={() => setDrawer(null)}>Close</Button></div>
        <div className="bp-drawer-body">
          <p className="bp-context">{data.term.season} {data.term.academicYear}</p>
          {drawer === "courses" ? <>
            <p>Up to four companion courses: two core and two humanities. Permitted humanities include German courses, Seminar, Introduction to Management, and Project Management.</p>
            <div className="bp-links"><Button onClick={() => onOpenDraft(selectedTermId)}>Edit courses in draft</Button>
              <Button onClick={() => onOpenExtraHours(selectedTermId)}>Extra-hours requests</Button></div>
            <p>All companion hours need approval and payment or a confirmed deferral before scheduling.</p>
            {data.settlements.length ? <ul className="bp-course-list">{data.settlements.map(course => <li key={course.courseId}>
              <h3>{course.name || course.code}</h3><span>{course.code}</span>
              <dl>{[["Category", course.category ? pretty(course.category) : "Not permitted"], ["Credit hours", course.creditHours],
                ["Approval", course.requestStatus], ["Payment", course.settlementStatus]].map(([label, value]) =>
                  <div key={label}><dt>{label}</dt><dd className={value === "Not permitted" ? "bp-excess" : undefined}>{value ?? "Unavailable"}</dd></div>)}</dl>
              {course.activated && <small className="bp-positive">Ready to schedule</small>}
            </li>)}</ul> : <p>No companion courses selected. The project can be taken on its own.</p>}
          </> : <>
            <div className="bp-row"><h3>Academic eligibility</h3><strong>{eligibilityLabel}</strong></div>
            <EligibilityChecklist eligibility={eligibility} />
            {!!missing.length && <details className="bp-disclosure"><summary>Missing academic results ({missing.length})</summary>
              <ul className="bp-records">{missing.map(course => <li key={course._id || course.code}><b>{course.code}</b><span>{course.name}</span></li>)}</ul></details>}
            <details className="bp-disclosure"><summary>Eligibility criteria</summary>
              <p>Complete semesters 1–6 and all English courses, including RPW. Up to two failed semester courses may remain if all English requirements are complete.</p>
              {!!academicNotes.length && <RequirementList items={academicNotes} />}
            </details>
            {!!scheduleIssues.length && <details className="bp-disclosure"><summary>Term and schedule requirements ({scheduleIssues.length})</summary><RequirementList items={scheduleIssues} /></details>}
          </>}
        </div>
        {drawer === "eligibility" && <div className="bp-drawer-footer"><Button variant="contained" onClick={onOpenHistory}>Open academic history</Button>
          <Button onClick={() => onOpenDraft(selectedTermId)}>Open draft schedule</Button></div>}
      </Drawer>
    </div>}
  </Panel>;
}
