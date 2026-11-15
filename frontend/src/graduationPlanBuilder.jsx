// Requirements 103-107: an Advisor builds a graduation plan, saves it as a
// private draft, updates or deletes the draft, and submits it.
//
// Two screens in one file:
//   GraduationPlanBuilder  - "My private drafts" list (106) with New / Edit / Delete (104, 105)
//   PlanEditor             - assign every remaining course to a term, save (103, 106) or submit (107)
import { Button } from "@mui/material";
import React, { useEffect, useMemo, useState } from "react";
import {
  Badge, Confirm, DetailScreen, Empty, ErrorBox, Field, Loading, Notice, Panel, Select, Table,
  date, idOf, useResource,
} from "./components.jsx";

const root = "/graduation-plans";
const termLabel = (term) => `${term.season} ${term.academicYear}`;
const REASONS = { failed: "Failed", unattended: "Unattended", not_taken: "Not taken yet" };

export function GraduationPlanBuilder({ ctx }) {
  // null = show the list; {} = new plan; a draft = edit that draft
  const [editor, setEditor] = useState(null);
  const [removing, setRemoving] = useState(null);
  const drafts = useResource(
    (signal) => ctx.demo
      ? Promise.resolve({ drafts: [] })
      : ctx.api(`${root}/drafts`, { signal }),
    [ctx.api, ctx.demo],
  );

  if (editor) {
    return <PlanEditor ctx={ctx} draft={editor._id ? editor : null}
      onClose={() => { setEditor(null); drafts.reload(); }} />;
  }
  return (
    <Panel title="My private drafts"
      action={<Button variant="contained" disabled={ctx.demo} onClick={() => setEditor({})}>New graduation plan</Button>}>
      <p className="muted">
        A draft is visible only to you. The coordinator and the student see a plan once you submit it.
        Plans the coordinator rejected return here so you can correct and resubmit them.
      </p>
      {ctx.demo && <Notice>Sign in to build live graduation plans.</Notice>}
      <ErrorBox error={drafts.error} retry={drafts.reload} />
      {drafts.loading ? <Loading /> : <Table label="My graduation plan drafts"
        rows={drafts.data?.drafts || []}
        empty="You have no drafts. Choose New graduation plan to start one."
        columns={[
          { label: "Student", render: (d) => <>{d.student?.studentId}<small>{d.student?.user?.fullName}</small></> },
          { label: "Planned terms", hideOnMobile: true,
            render: (d) => d.plannedTerms.map(termLabel).join(", ") || "—" },
          { label: "Courses", hideOnMobile: true,
            render: (d) => d.plannedTerms.reduce((n, t) => n + t.courses.length, 0) },
          { label: "Status", render: (d) => <>
            <Badge>{d.returnedByCoordinator ? "Rejected" : "Draft"}</Badge>
            {d.returnedByCoordinator && <small>Coordinator: {d.returnNote || "returned for correction"}</small>}
          </> },
          { label: "Last saved", render: (d) => date(d.updatedAt) },
          { label: "Actions", render: (d) => <>
            <button type="button" onClick={() => setEditor(d)}>Edit</button>{" "}
            <button type="button" onClick={() => setRemoving(d)}>Delete</button>
          </> },
        ]} />}
      {removing && <Confirm title="Delete this draft?"
        text={`The draft for ${removing.student?.studentId} will be permanently deleted. Submitted plans cannot be deleted.`}
        onConfirm={async () => {
          await ctx.api(`${root}/${removing._id}`, { method: "DELETE" });
          ctx.notify("Draft deleted");
          drafts.reload();
        }}
        onClose={() => setRemoving(null)} />}
    </Panel>
  );
}

function PlanEditor({ ctx, draft, onClose }) {
  const myId = idOf(ctx.user);
  const myStudents = ctx.students.filter(
    (s) => s.studentType === "advising" && idOf(s.assignedAdvisor) === myId,
  );
  const [studentId, setStudentId] = useState(draft?.student?.studentId || "");
  const [planId, setPlanId] = useState(draft?._id || "");
  const [assignments, setAssignments] = useState({}); // courseId -> term id ("" = not assigned)
  const [useExitExam, setUseExitExam] = useState(Boolean(draft?.exitExamRequest));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [confirm, setConfirm] = useState(""); // "submit" | "delete" | ""

  const context = useResource(
    (signal) => studentId && !ctx.demo
      ? ctx.api(`${root}/context/${encodeURIComponent(studentId)}`, { signal })
      : Promise.resolve(null),
    [ctx.api, ctx.demo, studentId],
  );
  const data = context.data;

  // Editing: place each saved course in its term once the term ids are known.
  useEffect(() => {
    if (!data || !draft) return;
    const termIds = new Map(data.upcomingTerms.map((t) => [`${t.academicYear}:${t.season}`, t._id]));
    const saved = {};
    for (const term of draft.plannedTerms) {
      for (const course of term.courses) saved[idOf(course)] = termIds.get(`${term.academicYear}:${term.season}`) || "";
    }
    setAssignments(saved);
  }, [data, draft]);

  const exam = data?.exitExam?.request;
  const approvedExam = exam?.status === "Approved" ? exam : null;
  const examCourseId = useExitExam && approvedExam ? data.exitExam.course?._id : null;

  const courses = data?.remainingCourses || [];
  const electives = data?.electiveChoices || [];
  const assignedCount = Object.values(assignments).filter(Boolean).length;
  const missing = courses.filter((c) => !assignments[c._id] && c._id !== examCourseId);
  const plannedElectives = electives.filter((c) => assignments[c._id]).length;
  const missingElectives = Math.max(0, (data?.electiveSlots || 0) - plannedElectives);

  const hours = useMemo(() => {
    const totals = {};
    for (const c of [...courses, ...electives]) {
      const termId = assignments[c._id];
      if (termId) totals[termId] = (totals[termId] || 0) + Number(c.creditHours || 0);
    }
    return totals;
  }, [courses, electives, assignments]);
  const overLimit = (data?.upcomingTerms || []).filter((t) => (hours[t._id] || 0) > t.creditLimit);

  const assign = (courseId, termId) => setAssignments((current) => ({ ...current, [courseId]: termId }));

  // The same rules run on the server; its messages are shown if a rule is broken.
  const body = () => ({
    plannedTerms: data.upcomingTerms
      .map((t) => ({
        season: t.season,
        academicYear: t.academicYear,
        courses: Object.entries(assignments).filter(([, termId]) => termId === t._id).map(([id]) => id),
      }))
      .filter((t) => t.courses.length),
    exitExamRequest: useExitExam && approvedExam ? approvedExam._id : null,
  });
  async function save() {
    if (planId) {
      await ctx.api(`${root}/${planId}`, { method: "PUT", body: body() });
      return planId;
    }
    const created = await ctx.api(root, { method: "POST", body: { ...body(), student: studentId } });
    setPlanId(created.graduationPlan._id); // later saves update this draft
    return created.graduationPlan._id;
  }
  async function saveDraft() {
    setBusy(true);
    setError(null);
    try {
      await save();
      ctx.notify("Draft saved. Only you can see it until you submit it.");
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    const id = await save();
    const result = await ctx.api(`${root}/${id}/submit`, { method: "PATCH" });
    ctx.notify(result.message);
    onClose();
  }

  const optionsFor = (course) => (data.upcomingTerms)
    .filter((t) => course.placeableTermIds.includes(t._id) || t._id === assignments[course._id])
    .map((t) => ({ value: t._id, label: termLabel(t) }));
  const courseColumns = [
    { label: "Course", render: (c) => <>{c.code}<small>{c.name}</small></> },
    { label: "Hours", render: (c) => c.creditHours },
    { label: "Prerequisites", hideOnMobile: true, render: (c) => c.prerequisites.join(", ") || "None" },
    { label: "Offered", hideOnMobile: true, render: (c) => c.offeringSeasons.join(", ") },
    { label: "Assign to term", render: (c) => c._id === examCourseId
      ? <Badge>Exit exam</Badge>
      : <Select label="Term" empty="Not assigned" value={assignments[c._id] || ""}
          onChange={(value) => assign(c._id, value)} options={optionsFor(c)} /> },
  ];

  return (
    <DetailScreen title="Graduation plan" backLabel="Back to my drafts" busy={busy} onBack={onClose}>
      <Panel title={planId ? "Edit graduation plan draft" : "New graduation plan"}>
        <Select label="Advising student" empty="Select one of your students" value={studentId}
          disabled={Boolean(planId)} onChange={(value) => { setStudentId(value); setAssignments({}); }}
          options={myStudents.map((s) => ({ value: s.studentId, label: `${s.studentId} · ${s.user?.fullName || "Unnamed"}` }))} />
        {myStudents.length === 0 && !planId && <Notice>No advising students are assigned to you.</Notice>}
      </Panel>

      <ErrorBox error={context.error} retry={context.reload} />
      {studentId && context.loading && <Loading />}

      {data && <>
        <Panel title="Credit hours per term">
          <div className="detail-grid">
            {data.upcomingTerms.map((t) => (
              <div key={t._id}>
                <small>{termLabel(t)}</small>
                <b>{hours[t._id] || 0} of {t.creditLimit} credit hours</b>
              </div>
            ))}
          </div>
          {overLimit.map((t) => (
            <Notice key={t._id} kind="warning">
              {termLabel(t)} is over the limit of {t.creditLimit} credit hours. Move a course to another term.
            </Notice>
          ))}
        </Panel>

        <Panel title="Remaining courses">
          <p className="muted">
            Assign every remaining course to the next Winter, Spring or Summer term. A course appears only in
            terms where it is offered, and a course must come after its prerequisites.
          </p>
          <Table label="Remaining courses" rows={courses} columns={courseColumns}
            empty="This student has no remaining courses." />
        </Panel>

        {data.electiveSlots > 0 && <Panel title={`Electives (${data.electiveSlots} slot${data.electiveSlots === 1 ? "" : "s"} remaining)`}>
          <p className="muted">Choose elective courses to fill the remaining slots.</p>
          <Table label="Elective courses" rows={electives} columns={courseColumns} empty="No elective courses are available." />
        </Panel>}

        <Panel title="Exit exam">
          {exam
            ? <>
                <Notice kind={exam.status === "Approved" ? "success" : "info"}>
                  The exit-exam request for {data.exitExam.course?.code} is <b>{exam.status}</b>.
                  {exam.status === "Rejected" && " Place the course in a valid term before submitting."}
                </Notice>
                {approvedExam && <label className="checkbox">
                  <input type="checkbox" checked={useExitExam} onChange={(e) => setUseExitExam(e.target.checked)} />
                  {" "}Use the approved exit exam instead of assigning {data.exitExam.course?.code} to a term.
                </label>}
              </>
            : <p className="muted">{data.exitExam.eligible
                ? `${data.exitExam.course?.code} cannot be placed in a valid term. Request an exit exam from the Exit exams page.`
                : "No exit exam applies to this plan."}</p>}
        </Panel>

        {(missing.length > 0 || missingElectives > 0) && <Notice kind="warning">
          You can save an unfinished draft, but you can submit only when every remaining course is assigned
          {missing.length > 0 && <>. Still unassigned: {missing.map((c) => c.code).join(", ")}</>}
          {missingElectives > 0 && <>. {missingElectives} elective slot{missingElectives === 1 ? "" : "s"} unfilled</>}.
        </Notice>}
        <ErrorBox error={error} />
        <div className="form-actions">
          <Button variant="outlined" disabled={busy || assignedCount === 0} onClick={saveDraft}>
            {busy ? "Saving…" : "Save as private draft"}
          </Button>
          <Button variant="contained" disabled={busy || assignedCount === 0 || missing.length > 0 || missingElectives > 0 || overLimit.length > 0}
            onClick={() => setConfirm("submit")}>Submit to coordinator</Button>
          {planId && <Button color="error" disabled={busy} onClick={() => setConfirm("delete")}>Delete draft</Button>}
        </div>
      </>}

      {confirm === "submit" && <Confirm title="Submit this graduation plan?"
        text="The plan becomes read-only while the coordinator decides. You cannot update or delete it after submitting."
        onConfirm={submit} onClose={() => setConfirm("")} />}
      {confirm === "delete" && <Confirm title="Delete this draft?"
        text="The draft will be permanently deleted."
        onConfirm={async () => {
          await ctx.api(`${root}/${planId}`, { method: "DELETE" });
          ctx.notify("Draft deleted");
          onClose();
        }}
        onClose={() => setConfirm("")} />}
      {!data && !context.loading && !studentId && <Empty title="Select a student">
        The student's remaining courses and the upcoming terms appear here.
      </Empty>}
    </DetailScreen>
  );
}
