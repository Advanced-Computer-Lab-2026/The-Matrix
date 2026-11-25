import React, { useState } from "react";
import { Button, Drawer } from "@mui/material";
import { ErrorBox, Loading, Notice, Panel, Select, pretty, useResource } from "./components.jsx";
import "./BachelorProject.css";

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

function blockerLabels(data) {
  const labels = new Set();
  for (const issue of data?.issues || []) {
    if (/academic results are missing/i.test(issue)) labels.add("Missing academic results");
    else if (/^Cannot determine eligibility/.test(issue)) labels.add("Incomplete academic records");
    else if (/^Complete all English/.test(issue)) labels.add("English or RPW incomplete");
    else if (/^Complete semesters/.test(issue)) labels.add("Semester 1–6 requirements unmet");
    else if (/at most four companion courses/.test(issue)) {
      for (const [key, name, max] of [["total", "companion courses", 4], ["core", "core courses", 2], ["humanities", "humanities courses", 2]]) {
        if (data.companions[key] > max) labels.add(`${data.companions[key]} ${name} (maximum ${max})`);
      }
    } else if (/only core courses, German courses/.test(issue)) labels.add("Course selection includes prohibited courses");
    else if (/^Settle all companion-course hours/.test(issue)) labels.add("Settle companion hours or clear assigned groups");
    else if (/^Reopen the schedule/.test(issue)) labels.add("Reopen the schedule as a draft");
    else labels.add(issue);
  }
  return [...labels];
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
  const added = Boolean(data?.bachelorProject);
  const issues = [...new Set(data?.issues || [])];
  const academicIssues = [...new Set([...(data?.eligibility.missingInformation || []), ...(data?.eligibility.issues || [])])];
  const scheduleIssues = issues.filter(issue => !academicIssues.includes(issue.replace(/^Cannot determine eligibility: /, "")));

  const eligibility = data?.eligibility;
  const eligibilityLabel = eligibility?.eligible == null ? "Undetermined" : eligibility.eligible ? "Eligible" : "Not eligible";
  const missing = eligibility?.missingRecords || [];
  const academicNotes = academicIssues.filter(note => !missing.length || !note.startsWith("Academic results are missing for:"));
  const blockers = blockerLabels(data);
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
      <section className="bp-decision" aria-label="Project registration">
        <div>
          <h2>{added ? "Project added" : "Project not added"}</h2>
          <p>Academic eligibility <strong className={eligibility.eligible === true ? "bp-positive" : ""}>{eligibilityLabel}</strong></p>
        </div>
        <div className="bp-controls">
        {added ? <Button variant="contained" onClick={() => onOpenDraft(selectedTermId)}>Open draft schedule</Button>
          : <Button variant="contained" disabled={busy || !data.canAdd} aria-describedby={!data.canAdd ? "bp-reason" : undefined}
              onClick={addProject}>{busy ? "Adding project..." : "Add Bachelor Project"}</Button>}
          <Button variant="outlined" className="bp-eligibility-button" aria-haspopup="dialog" onClick={() => setDrawer("eligibility")}>View eligibility details</Button>
        </div>
      {!added && !data.canAdd && <div className="bp-reason" id="bp-reason"><b>Action required</b><ul>
        {(blockers.length ? blockers : ["Review eligibility details for this term."]).map(reason => <li key={reason}>{reason}</li>)}
      </ul></div>}
      <ErrorBox error={error} />
      </section>
      <section className="bp-courses" aria-label="Companion courses">
        <div className="bp-row"><h3>Companion courses</h3></div>
        <dl className="bp-metrics">
          {[
            ["Selected courses", data.companions.total, 4],
            ["Core courses", data.companions.core, 2],
            ["Humanities", data.companions.humanities, 2],
            ["Companion credit hours", data.companions.hours, null],
          ].map(([label, value, limit]) => <div key={label}><dt>{label}</dt>
            <dd>{value}{limit && <small> / {limit} max</small>}</dd>
            {limit && value > limit && <span className="bp-excess">Over limit by {value - limit}</span>}
          </div>)}
        </dl>
        <Button aria-haspopup="dialog" onClick={() => setDrawer("courses")}>Manage companion courses</Button>
      </section>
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
