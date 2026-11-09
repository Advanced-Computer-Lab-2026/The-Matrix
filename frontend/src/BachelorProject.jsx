import React, { useState } from "react";
import { Badge, ErrorBox, Loading, Notice, Panel, Select, Table, useResource } from "./components.jsx";

export function BachelorProject({ student, ctx, terms, onOpenDraft, onOpenExtraHours }) {
  if (ctx.demo) return <Notice>Bachelor projects are available after signing in to the live backend.</Notice>;
  return <LiveBachelorProject student={student} ctx={ctx} terms={terms} onOpenDraft={onOpenDraft} onOpenExtraHours={onOpenExtraHours} />;
}
function LiveBachelorProject({ student, ctx, terms, onOpenDraft, onOpenExtraHours }) {
  const [season, setSeason] = useState(() => terms.terms.find(t => t.isActive)?.season === "Spring" ? "Spring" : "Winter");
  const [termId, setTermId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const choices = terms.terms.filter(t => t.season === season);
  const selectedTermId = termId || choices.find(t => t.isActive)?._id || choices[0]?._id || "";
  const resource = useResource(signal => selectedTermId
    ? ctx.api("/student-schedules/" + encodeURIComponent(student.studentId) + "/bachelor-project?termId=" + encodeURIComponent(selectedTermId), {signal})
    : Promise.resolve(null), [ctx.api, student.studentId, selectedTermId]);
  const data = resource.data?.term?._id === selectedTermId ? resource.data : null;
  return <>
    <Panel title="Bachelor project">
      <p>Select Winter or Spring. Eligibility is checked from the student's academic record before the project is added.</p>
      <ErrorBox error={terms.error || resource.error || error} retry={resource.reload} />
      <div className="form-grid">
        <Select label="Project season" value={season} disabled={busy} options={["Winter", "Spring"]}
          onChange={value => { setSeason(value); setTermId(""); setError(null); }} />
        <Select label="Project academic term" value={selectedTermId} disabled={busy || terms.loading} onChange={value => {setTermId(value);setError(null);}}
          options={choices.map(t => ({value:t._id,label:t.season + " " + t.academicYear}))} />
      </div>
      {!terms.loading && !selectedTermId && <Notice>No {season} term is configured. An Administrator must create the term first.</Notice>}
      {resource.loading || terms.loading ? <Loading /> : data && <>
        <p><Badge>{data.eligibility.status || (data.eligibility.eligible ? "Eligible" : "Not eligible")}</Badge>{" "}
          {data.bachelorProject ? "Project added for " + data.bachelorProject.season : "Project not added"}</p>
        {!!data.issues.length && <Notice kind="error"><ul>{data.issues.map((issue,index) => <li key={index}>{issue}</li>)}</ul></Notice>}
        <p>Companion courses: {data.companions.total}/4 · Core: {data.companions.core}/2 · Humanities: {data.companions.humanities}/2 · Extra hours: {data.companions.hours}</p>
        <Notice>All accompanying courses are extra hours. They require Coordinator approval and successful payment or confirmed installment deferral through the existing extra-hours flow before the schedule is made usable.</Notice>
        <Table rows={data.settlements} rowKey="courseId" columns={[
          {label:"Course",render:c => <><b>{c.code}</b><small>{c.name}</small></>},
          {label:"Category",key:"category"}, {label:"Extra hours",key:"creditHours"},
          {label:"Approval",key:"requestStatus"}, {label:"Settlement",key:"settlementStatus"},
          {label:"Activation",render:c => c.activated ? "Activated" : "Awaiting approval or settlement"},
        ]} empty="No companion courses are selected. The project may be taken on its own." />
        <p>Permitted humanities: German courses, Seminar, Introduction to Management, and Project Management.</p>
        <button className="primary" disabled={busy || !data.canAdd} onClick={async()=>{
          setBusy(true);setError(null);
          try {
            await ctx.api("/student-schedules/" + encodeURIComponent(student.studentId) + "/bachelor-project", {
              method:"POST",body:{termId:selectedTermId,season,version:data.version,policyVersion:data.policyVersion},
            });
            resource.reload();ctx.reloadStudents();ctx.notify("Bachelor project added to the draft schedule.");
          } catch(error) {setError(error);} finally {setBusy(false);}
        }}>{busy ? "Adding…" : "Add bachelor project"}</button>
        {data.bachelorProject && <div className="form-actions">
          <button disabled={busy} onClick={() => onOpenDraft?.(selectedTermId)}>Edit companion courses</button>
          <button disabled={busy} onClick={() => onOpenExtraHours?.(selectedTermId)}>Extra-hours requests</button>
        </div>}
      </>}
    </Panel>
  </>;
}
