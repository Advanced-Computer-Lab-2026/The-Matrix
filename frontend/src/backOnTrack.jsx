// Back on Track (Sprint 3 extra feature): counseling support for struggling students.
// Pages for students, counselors, advisors, coordinators and administrators.
// Private data (check-in, notes, root cause, plan) is only ever requested by the
// student and their counselor; the backend enforces the same rule.

import { Button, Checkbox, FormControlLabel } from "@mui/material";
import React, { useState } from "react";
import "./backOnTrack.css";
import {
  BackButton, Badge, Confirm, Empty, ErrorBox, Field, Loading, Notice, Panel, Select, Table, date, pretty, useResource,
} from "./components.jsx";

const API = "/back-on-track";

const CHECK_IN_LABELS = {
  adapting_to_university: "Adapting to university",
  time_management: "Time management",
  personal_or_family: "Personal or family",
  financial: "Financial",
  health: "Health",
  other: "Something else",
};
const SIGNAL_LABELS = {
  slipping: "Grades slipping from your usual level",
  failed_course: "A failed course last term",
  close_to_probation: "Cumulative GPA close to probation",
};
const PLAN_STATUS = [
  { value: "not_started", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
];
const CAUSE_LABELS = {
  language: "Language", study_skills: "Study skills", course_load: "Course load", schedule: "Schedule",
  choice_of_major: "Choice of major", other_academic: "Other academic", personal: "Personal", family: "Family",
  financial: "Financial", health: "Health", other_non_academic: "Other non-academic",
};
const RECOMMENDATION_LABELS = {
  lighter_course_load: "Lighter course load next term",
  change_slot: "Change a slot",
  remove_mandatory_course: "Remove a mandatory course",
  other: "Other",
};
const CLOSE_REASONS = [
  { value: "goals_met", label: "Goals met" },
  { value: "left_advising_status", label: "Student left advising status" },
  { value: "stopped_attending", label: "Student stopped attending" },
];
const RESOURCE_TYPES = {
  tutoring: "Tutoring", peer_study_group: "Peer study group", english_support: "English support",
  office_hours: "Office hours", workshop: "Workshop",
};
const RECOMMENDATION_STATUS = { pending: "Pending", done: "Done", not_possible: "Not possible" };

function Heading({ title, description, action }) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}

function DemoNotice({ ctx }) {
  if (!ctx.demo) return null;
  return <Notice kind="warning">Back on Track needs the live server. Sign in with a real account to use it.</Notice>;
}

function UrgentHelp() {
  return (
    <Notice kind="warning">
      <strong>Need urgent help?</strong> If you are in danger or thinking about harming yourself, call emergency
      services (123 for an ambulance in Egypt) or go to the nearest hospital, and tell someone you trust.
      Counseling appointments are not an emergency service.
    </Notice>
  );
}

// Runs an action with busy/error state and a toast on success.
function useAction(ctx) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function run(action, success) {
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      if (success) ctx.notify(success);
      return result;
    } catch (failure) {
      setError(failure);
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run, setError };
}

// ------------------------------------------------------------------ Student (UC-6, 7, 9, 10, 13, 14)

export function BackOnTrackStudent({ ctx }) {
  const overview = useResource((signal) => (ctx.demo ? Promise.resolve(null) : ctx.api(`${API}/me`, { signal })), [ctx.api, ctx.demo]);
  const data = overview.data;
  return (
    <>
      <Heading title="Back on Track" description="Free, confidential support from a student-success counselor, and a clear path back to normal status." />
      <DemoNotice ctx={ctx} />
      <ErrorBox error={overview.error} />
      {overview.loading && <Loading />}
      {data && (
        <div className="bot-student">
          {data.offer && <OfferCard ctx={ctx} offer={data.offer} onDone={overview.reload} />}
          {data.path && <PathTracker path={data.path} />}
          {data.supportCase?.status === "open" && (
            <>
              <CounselorCard supportCase={data.supportCase} />
              <CheckIn ctx={ctx} supportCase={data.supportCase} categories={data.checkInCategories} onSaved={overview.reload} />
              <Sessions ctx={ctx} supportCase={data.supportCase} upcoming={data.upcomingSession} onChange={overview.reload} />
            </>
          )}
          {data.supportCase && <Plan ctx={ctx} plan={data.plan} editable={data.supportCase.status === "open"} onChange={overview.reload} />}
          {data.supportCase?.status === "closed" && (
            <Notice kind="success">Your support case was closed ({pretty(data.supportCase.closeReason)}). If you need help again, your advisor can refer you.</Notice>
          )}
          {!data.offer && !data.supportCase && (
            <Panel title="How Back on Track works">
              <p>
                If your results start slipping, or your advisor thinks a talk could help, you will get an offer here.
                A counselor will help you find out what is getting in the way and connect you with the right support.
                Nothing you tell your counselor is shared with your advisor.
              </p>
            </Panel>
          )}
          <UrgentHelp />
        </div>
      )}
    </>
  );
}

function OfferCard({ ctx, offer, onDone }) {
  const action = useAction(ctx);
  const respond = (decision, message) => action.run(
    () => ctx.api(`${API}/offers/${offer.id}/respond`, { method: "POST", body: { decision } }), message,
  ).then((result) => result && onDone());
  const fromAdvisor = offer.source === "advisor_referral";
  return (
    <Panel title={fromAdvisor ? "Your advisor suggested Back on Track" : "We noticed a change in your results"}>
      <ErrorBox error={action.error} />
      {fromAdvisor ? (
        <p>{offer.referredBy || "Your advisor"} thinks a talk with a counselor could help.{offer.reason ? ` "${offer.reason}"` : ""}</p>
      ) : (
        <>
          <p>A lower grade does not mean you are not capable. Often something else is getting in the way, and it can be fixed.</p>
          <ul>{offer.signals.map((signal) => <li key={signal.type}><strong>{SIGNAL_LABELS[signal.type]}:</strong> {signal.detail}</li>)}</ul>
        </>
      )}
      <p>Accepting connects you with a counselor. Your answers stay between you and your counselor.</p>
      <div className="actions">
        <Button variant="contained" disabled={action.busy} onClick={() => respond("accept", "Support accepted. Your counselor will be in touch.")}>Accept support</Button>
        <Button disabled={action.busy} onClick={() => respond(fromAdvisor ? "decline" : "dismiss", "Offer dismissed")}>
          {fromAdvisor ? "Decline" : "Dismiss"}
        </Button>
      </div>
    </Panel>
  );
}

function PathTracker({ path, staff = false }) {
  if (!path.items.length) return null;
  const percent = Math.round((path.clearedCount / path.total) * 100);
  return (
    <Panel title={staff ? "Path back to normal status" : "Your path back to normal status"} action={<Badge>{`${path.clearedCount} of ${path.total} cleared`}</Badge>}>
      <div className="bot-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Advising reasons cleared">
        <span style={{ width: `${percent}%` }} />
      </div>
      {path.allCleared && <Notice kind="success">Congratulations! You have cleared every advising reason.</Notice>}
      <ul className="bot-path">
        {path.items.map((item) => (
          <li key={item.reason} className={item.cleared ? "cleared" : ""}>
            <strong>{item.cleared ? "✓ " : ""}{item.label}</strong>
            <PathTarget item={item} staff={staff} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function PathTarget({ item, staff }) {
  const your = staff ? "the student's" : "your";
  if (item.cleared) return <span> — cleared</span>;
  if (item.reason === "probation") {
    const target = item.target || {};
    if (target.status === "possible") return <span> — {your} GPA is {item.currentGpa?.toFixed(2)}. Score better than <strong>{target.neededGpa.toFixed(2)}</strong> this semester ({item.registeredHours} registered hours) to bring it under 3.70.</span>;
    if (target.status === "not_this_term") return <span> — leaving probation this semester isn't possible with your registered hours, even with top grades. Keep improving: every good grade brings next semester's target closer.</span>;
    if (target.status === "any_pass") return <span> — passing your registered courses is enough to bring your GPA under 3.70.</span>;
    return <span> — your target appears once your schedule is processed and you have registered courses.</span>;
  }
  if (item.courses) {
    const left = item.courses.filter((course) => !course.passed);
    return <span> — still to pass: {left.map((course) => `${course.code}${course.retaking ? " (taking now)" : ""}`).join(", ")}</span>;
  }
  return <span> — {item.target}</span>;
}

function CounselorCard({ supportCase }) {
  return (
    <Panel title="Your counselor">
      {supportCase.counselor
        ? <p><strong>{supportCase.counselor.name}</strong> · {supportCase.counselor.email}</p>
        : <Notice>A counselor will be assigned to you soon. You will get a notification.</Notice>}
    </Panel>
  );
}

function CheckIn({ ctx, supportCase, categories, onSaved }) {
  const saved = supportCase.checkIn || {};
  const [chosen, setChosen] = useState(saved.categories || []);
  const [note, setNote] = useState(saved.note || "");
  const action = useAction(ctx);
  const toggle = (category) => setChosen((list) => (list.includes(category) ? list.filter((c) => c !== category) : [...list, category]));
  return (
    <Panel title="Private check-in" action={saved.updatedAt ? <small>Last updated {date(saved.updatedAt)}</small> : null}>
      <p className="muted">What do you think is affecting your studies? Only your counselor can read this. It is optional.</p>
      <ErrorBox error={action.error} />
      <form onSubmit={(event) => {
        event.preventDefault();
        action.run(() => ctx.api(`${API}/me/check-in`, { method: "PUT", body: { categories: chosen, note } }), "Check-in saved").then((r) => r && onSaved());
      }}>
        <div className="bot-checks">
          {categories.map((category) => (
            <FormControlLabel key={category} label={CHECK_IN_LABELS[category] || pretty(category)}
              control={<Checkbox checked={chosen.includes(category)} onChange={() => toggle(category)} />} />
          ))}
        </div>
        <Field label="Anything you want your counselor to know (optional)" hint={`${note.length}/1000`}>
          <textarea rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        <Button type="submit" variant="contained" disabled={action.busy || !chosen.length}>{action.busy ? "Saving…" : "Save check-in"}</Button>
      </form>
    </Panel>
  );
}

function Sessions({ ctx, supportCase, upcoming, onChange }) {
  const slots = useResource(
    (signal) => (upcoming || !supportCase.counselor ? Promise.resolve({ slots: [] }) : ctx.api(`${API}/me/slots`, { signal })),
    [ctx.api, upcoming?.id, supportCase.counselor?.email],
  );
  const action = useAction(ctx);
  const [confirm, setConfirm] = useState(false);
  if (!supportCase.counselor) return null;
  return (
    <Panel title="Counseling session">
      <ErrorBox error={action.error || slots.error} />
      {upcoming ? (
        <>
          <p>Your next session: <strong>{date(upcoming.start)}</strong> · {upcoming.place}</p>
          <p className="muted">Sessions can be cancelled up to 2 hours before they start.</p>
          <Button color="error" disabled={action.busy} onClick={() => setConfirm(true)}>Cancel session</Button>
          {confirm && <Confirm title="Cancel this session?" text="The time becomes free for other students." confirmLabel="Cancel session"
            onClose={() => setConfirm(false)}
            onConfirm={async () => { await ctx.api(`${API}/sessions/${upcoming.id}/cancel`, { method: "POST" }); ctx.notify("Session cancelled"); onChange(); }} />}
        </>
      ) : slots.loading ? <Loading /> : slots.data?.slots.length ? (
        <Table label="Available 30-minute sessions" rowKey="id" rows={slots.data.slots} columns={[
          { label: "Time", render: (slot) => date(slot.start) },
          { label: "Place", key: "place" },
          { label: "", render: (slot) => (
            <Button size="small" variant="contained" disabled={action.busy}
              onClick={() => action.run(() => ctx.api(`${API}/sessions/${slot.id}/book`, { method: "POST" }), "Session booked").then((r) => {
                if (r) onChange(); else slots.reload();
              })}>Book</Button>
          ) },
        ]} />
      ) : <Empty title="No free times right now">Your counselor hasn't published free times yet. Check back later.</Empty>}
    </Panel>
  );
}

function Plan({ ctx, plan, editable, onChange }) {
  const action = useAction(ctx);
  return (
    <Panel title="Your support plan">
      <ErrorBox error={action.error} />
      {plan.length ? (
        <Table label="Support plan" rowKey="id" paginate={false} rows={plan} columns={[
          { label: "Support", render: (item) => <>{item.title}{item.noLongerOffered && <> <Badge>No longer offered</Badge></>}</> },
          { label: "When and where", render: (item) => [item.schedule, item.location].filter(Boolean).join(" · ") || "—" },
          { label: "Goal", render: (item) => item.goal || "—", hideOnMobile: true },
          { label: "Status", render: (item) => editable ? (
            <Select label="Status" empty="" value={item.status} options={PLAN_STATUS} disabled={action.busy}
              onChange={(status) => action.run(() => ctx.api(`${API}/me/plan/${item.id}`, { method: "PATCH", body: { status } }), "Plan updated").then((r) => r && onChange())} />
          ) : pretty(item.status) },
        ]} />
      ) : <Empty title="No plan yet">Your counselor will build your plan with you after your first session.</Empty>}
    </Panel>
  );
}

// ------------------------------------------------------------------ Counselor (UC-8, 10, 11, 12, 17, 18, 19)

export function CounselorHome({ ctx }) {
  const [selected, setSelected] = useState(null);
  const cases = useResource((signal) => (ctx.demo ? Promise.resolve({ cases: [] }) : ctx.api(`${API}/counselor/cases`, { signal })), [ctx.api, ctx.demo]);
  if (selected) return <CaseDetail ctx={ctx} caseId={selected} onBack={() => { setSelected(null); cases.reload(); }} />;
  const list = cases.data?.cases || [];
  return (
    <>
      <Heading title="My students" description="Students assigned to you through Back on Track. Open a case to see the check-in, sessions and plan." />
      <DemoNotice ctx={ctx} />
      <ErrorBox error={cases.error} />
      {cases.loading ? <Loading /> : (
        <Table label="My students" rowKey="id" rows={list} onOpenRow={(row) => setSelected(row.id)}
          empty="No students are assigned to you yet." columns={[
            { label: "Student", render: (row) => <>{row.student.name || "—"}<br /><small>{row.student.studentId}</small></> },
            { label: "Type", render: (row) => pretty(row.student.type) },
            { label: "GPA", render: (row) => row.student.gpa ?? "—" },
            { label: "Came from", render: (row) => pretty(row.source), hideOnMobile: true },
            { label: "Check-in", render: (row) => (row.hasCheckIn ? "Filled" : "Not yet"), hideOnMobile: true },
            { label: "Next session", render: (row) => (row.nextSession ? date(row.nextSession.start) : "—") },
            { label: "Status", render: (row) => <Badge>{pretty(row.status)}</Badge> },
          ]} />
      )}
    </>
  );
}

function CaseDetail({ ctx, caseId, onBack }) {
  const detail = useResource((signal) => ctx.api(`${API}/counselor/cases/${caseId}`, { signal }), [ctx.api, caseId]);
  const d = detail.data;
  return (
    <section>
      <BackButton onClick={onBack} aria-label="Back to my students">Back to my students</BackButton>
      <ErrorBox error={detail.error} />
      {detail.loading && <Loading />}
      {d && (
        <>
          <Heading title={d.student.name || d.student.studentId}
            description={`${d.student.studentId} · ${pretty(d.student.type)} student · ${d.student.major} · Semester ${d.student.semester} · Advisor: ${d.student.advisor || "none"}`}
            action={<Badge>{pretty(d.case.status)}</Badge>} />
          <div className="bot-grid">
            <Panel title="Academic picture">
              <p>Cumulative GPA <strong>{d.student.gpa}</strong> · {d.student.standing} · {d.student.completedHours} completed hours</p>
              {d.termGpas.length ? (
                <ul>{d.termGpas.map((term) => (
                  <li key={term.label}>{term.label}: {term.gpa.toFixed(2)}{term.failedCourses.length ? ` · failed ${term.failedCourses.join(", ")}` : ""}</li>
                ))}</ul>
              ) : <p className="muted">No graded terms yet.</p>}
              {d.path && <PathTracker path={d.path} staff />}
            </Panel>
            <Panel title="Student's check-in">
              {d.case.checkIn?.updatedAt ? (
                <>
                  <p>{d.case.checkIn.categories.map((category) => CHECK_IN_LABELS[category]).join(", ")}</p>
                  {d.case.checkIn.note && <blockquote>{d.case.checkIn.note}</blockquote>}
                  <small>Updated {date(d.case.checkIn.updatedAt)}</small>
                </>
              ) : <p className="muted">The student hasn't filled in the check-in.</p>}
            </Panel>
          </div>
          <RootCause ctx={ctx} d={d} onSaved={detail.reload} />
          <CaseSessions ctx={ctx} d={d} onSaved={detail.reload} />
          <CasePlan ctx={ctx} d={d} onChange={detail.reload} />
          <CaseRecommendations ctx={ctx} d={d} onChange={detail.reload} />
          {d.case.status === "open" && <CloseCase ctx={ctx} d={d} onClosed={detail.reload} />}
        </>
      )}
    </section>
  );
}

function RootCause({ ctx, d, onSaved }) {
  const [causes, setCauses] = useState(d.case.rootCauses || []);
  const action = useAction(ctx);
  const open = d.case.status === "open";
  const toggle = (kind, category) => setCauses((list) => (list.some((c) => c.category === category)
    ? list.filter((c) => c.category !== category) : [...list, { kind, category }]));
  const group = (kind, list, title) => (
    <fieldset className="bot-checks">
      <legend>{title}</legend>
      {list.map((category) => (
        <FormControlLabel key={category} label={CAUSE_LABELS[category]} disabled={!open}
          control={<Checkbox checked={causes.some((c) => c.category === category)} onChange={() => toggle(kind, category)} />} />
      ))}
    </fieldset>
  );
  return (
    <Panel title="Root cause" action={<small>Private to you</small>}>
      <p className="muted">An academic cause can lead to a recommendation to the advisor. A non-academic cause stays between you and the student.</p>
      <ErrorBox error={action.error} />
      {group("academic", d.options.academicCauses, "Academic")}
      {group("non_academic", d.options.nonAcademicCauses, "Non-academic")}
      {open && <Button variant="contained" disabled={action.busy || !causes.length}
        onClick={() => action.run(() => ctx.api(`${API}/counselor/cases/${d.case.id}/root-cause`, { method: "PUT", body: { causes } }), "Root cause saved").then((r) => r && onSaved())}>
        Save root cause
      </Button>}
      {d.case.rootCauseHistory.length > 1 && <p className="muted">Recorded {d.case.rootCauseHistory.length} times; latest {date(d.case.rootCauseHistory.at(-1).recordedAt)}.</p>}
    </Panel>
  );
}

function CaseSessions({ ctx, d, onSaved }) {
  const [editing, setEditing] = useState(null);
  const [text, setText] = useState("");
  const action = useAction(ctx);
  const past = (session) => new Date(session.start) <= new Date();
  return (
    <Panel title="Sessions and private notes" action={<small>Notes are visible only to you</small>}>
      <ErrorBox error={action.error} />
      {d.sessions.length ? (
        <Table label="Sessions" rowKey="id" paginate={false} rows={d.sessions} columns={[
          { label: "Time", render: (s) => date(s.start) },
          { label: "Place", key: "place" },
          { label: "Status", render: (s) => <Badge>{pretty(s.status)}</Badge> },
          { label: "Note", render: (s) => s.note || "—" },
          { label: "", render: (s) => past(s) && ["booked", "completed"].includes(s.status) ? (
            <div className="actions">
              <Button size="small" onClick={() => { setEditing(s.id); setText(s.note || ""); }}>{s.note ? "Edit note" : "Write note"}</Button>
              {s.status === "booked" && <Button size="small" disabled={action.busy}
                onClick={() => action.run(() => ctx.api(`${API}/counselor/sessions/${s.id}/note`, { method: "PUT", body: { attendance: "missed" } }), "Marked as missed").then((r) => r && onSaved())}>Missed</Button>}
            </div>
          ) : null },
        ]} />
      ) : <Empty title="No sessions yet">The student books from your published times.</Empty>}
      {editing && (
        <form onSubmit={(event) => {
          event.preventDefault();
          action.run(() => ctx.api(`${API}/counselor/sessions/${editing}/note`, { method: "PUT", body: { text } }), "Note saved").then((r) => { if (r) { setEditing(null); onSaved(); } });
        }}>
          <Field label="Private session note"><textarea rows={4} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="actions">
            <Button type="submit" variant="contained" disabled={action.busy || !text.trim()}>Save note</Button>
            <Button onClick={() => setEditing(null)}>Cancel</Button>
          </div>
        </form>
      )}
    </Panel>
  );
}

function CasePlan({ ctx, d, onChange }) {
  const resources = useResource((signal) => ctx.api(`${API}/resources`, { signal }), [ctx.api]);
  const [resourceId, setResourceId] = useState("");
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const action = useAction(ctx);
  const open = d.case.status === "open";
  const add = () => action.run(
    () => ctx.api(`${API}/counselor/cases/${d.case.id}/plan`, { method: "POST", body: resourceId ? { resourceId, goal } : { title, goal } }),
    "Added to the plan",
  ).then((r) => { if (r) { setResourceId(""); setTitle(""); setGoal(""); onChange(); } });
  return (
    <Panel title="Support plan">
      <ErrorBox error={action.error || resources.error} />
      {d.plan.length ? (
        <Table label="Support plan" rowKey="id" paginate={false} rows={d.plan} columns={[
          { label: "Support", render: (item) => <>{item.title}{item.noLongerOffered && <> <Badge>No longer offered</Badge></>}</> },
          { label: "When and where", render: (item) => [item.schedule, item.location].filter(Boolean).join(" · ") || "—" },
          { label: "Goal", render: (item) => item.goal || "—" },
          { label: "Student's status", render: (item) => pretty(item.status) },
          { label: "", render: (item) => open ? <Button size="small" color="error" disabled={action.busy}
            onClick={() => action.run(() => ctx.api(`${API}/counselor/cases/${d.case.id}/plan/${item.id}`, { method: "DELETE" }), "Removed from the plan").then((r) => r && onChange())}>Remove</Button> : null },
        ]} />
      ) : <p className="muted">The plan is empty.</p>}
      {open && (
        <div className="bot-form">
          <Select label="Add from the support catalog" value={resourceId} onChange={setResourceId} empty="Custom goal (not in the catalog)"
            options={(resources.data?.resources || []).map((r) => ({ value: r.id, label: `${r.name} · ${r.schedule} · ${r.location}` }))} />
          {!resourceId && <Field label="Custom goal"><input value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder="Plan study hours around your job" /></Field>}
          <Field label="Personal goal (optional)"><input value={goal} maxLength={300} onChange={(e) => setGoal(e.target.value)} placeholder="Attend every week" /></Field>
          <Button variant="contained" disabled={action.busy || (!resourceId && !title.trim())} onClick={add}>Add to plan</Button>
        </div>
      )}
    </Panel>
  );
}

function CaseRecommendations({ ctx, d, onChange }) {
  const [type, setType] = useState("");
  const [reason, setReason] = useState("");
  const action = useAction(ctx);
  const academic = (d.case.rootCauses || []).some((cause) => cause.kind === "academic");
  const to = d.options.recommendationGoesTo === "advisor" ? `the advisor (${d.student.advisor})` : "the Coordinators (the student has no advisor)";
  return (
    <Panel title="Recommendations to the advisor">
      <ErrorBox error={action.error} />
      {d.recommendations.length > 0 && (
        <Table label="Recommendations sent" rowKey="id" paginate={false} rows={d.recommendations} columns={[
          { label: "Sent", render: (r) => date(r.createdAt) },
          { label: "Recommendation", render: (r) => RECOMMENDATION_LABELS[r.type] },
          { label: "Reason", key: "reason" },
          { label: "Answer", render: (r) => <><Badge>{RECOMMENDATION_STATUS[r.status]}</Badge>{r.reply ? ` ${r.reply}` : ""}</> },
        ]} />
      )}
      {d.case.status === "open" && (academic ? (
        <div className="bot-form">
          <p className="muted">Goes to {to}. Write the reason without private details.</p>
          <Select label="Recommendation" value={type} onChange={setType}
            options={d.options.recommendationTypes.map((value) => ({ value, label: RECOMMENDATION_LABELS[value] }))} />
          <Field label="Reason (no private details)"><input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)}
            placeholder="English-language difficulty; a lighter load next term would help" /></Field>
          <Button variant="contained" disabled={action.busy || !type || !reason.trim()}
            onClick={() => action.run(() => ctx.api(`${API}/counselor/cases/${d.case.id}/recommendations`, { method: "POST", body: { type, reason } }), "Recommendation sent")
              .then((r) => { if (r) { setType(""); setReason(""); onChange(); } })}>Send recommendation</Button>
        </div>
      ) : <p className="muted">Record an academic root cause first. Non-academic causes stay between you and the student.</p>)}
    </Panel>
  );
}

function CloseCase({ ctx, d, onClosed }) {
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  return (
    <Panel title="Close the case">
      <Select label="Reason" value={reason} onChange={setReason} options={CLOSE_REASONS} />
      <Button color="error" variant="outlined" disabled={!reason} onClick={() => setConfirm(true)}>Close case</Button>
      {confirm && <Confirm title="Close this case?" text="Any upcoming session is cancelled. The student keeps read-only access to the plan."
        confirmLabel="Close case" onClose={() => setConfirm(false)}
        onConfirm={async () => { await ctx.api(`${API}/counselor/cases/${d.case.id}/close`, { method: "POST", body: { reason } }); ctx.notify("Case closed"); onClosed(); }} />}
    </Panel>
  );
}

export function CounselorAvailability({ ctx }) {
  const slots = useResource((signal) => (ctx.demo ? Promise.resolve({ slots: [] }) : ctx.api(`${API}/counselor/slots`, { signal })), [ctx.api, ctx.demo]);
  const [start, setStart] = useState("");
  const [place, setPlace] = useState("");
  const [removing, setRemoving] = useState(null);
  const action = useAction(ctx);
  return (
    <>
      <Heading title="My availability" description="Publish 30-minute times. Your students book them from their Back on Track page." />
      <DemoNotice ctx={ctx} />
      <Panel title="Publish a time">
        <ErrorBox error={action.error} />
        <form className="bot-form" onSubmit={(event) => {
          event.preventDefault();
          action.run(() => ctx.api(`${API}/counselor/slots`, { method: "POST", body: { start: new Date(start).toISOString(), place } }), "Time published")
            .then((r) => r && slots.reload());
        }}>
          <Field label="Start (30 minutes)"><input type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Place"><input required value={place} maxLength={120} onChange={(e) => setPlace(e.target.value)} placeholder="C7.201 or Online" /></Field>
          <Button type="submit" variant="contained" disabled={action.busy}>Publish</Button>
        </form>
      </Panel>
      <ErrorBox error={slots.error} />
      {slots.loading ? <Loading /> : (
        <Table label="My times" rowKey="id" rows={slots.data?.slots || []} empty="You haven't published any times." columns={[
          { label: "Time", render: (s) => date(s.start) },
          { label: "Place", key: "place" },
          { label: "Status", render: (s) => <Badge>{s.status === "available" ? "Free" : pretty(s.status)}</Badge> },
          { label: "Student", render: (s) => (s.student ? `${s.student.name || ""} (${s.student.studentId})` : "—") },
          { label: "", render: (s) => (["available", "booked"].includes(s.status) && new Date(s.start) > new Date()
            ? <Button size="small" color="error" onClick={() => setRemoving(s)}>Remove</Button> : null) },
        ]} />
      )}
      {removing && <Confirm title="Remove this time?"
        text={removing.status === "booked" ? "This time is booked. The session will be cancelled and the student notified." : "The time will no longer be bookable."}
        confirmLabel="Remove" onClose={() => setRemoving(null)}
        onConfirm={async () => {
          await ctx.api(`${API}/counselor/slots/${removing.id}${removing.status === "booked" ? "?confirm=true" : ""}`, { method: "DELETE" });
          ctx.notify("Time removed");
          slots.reload();
        }} />}
    </>
  );
}

// ------------------------------------------------------------------ Advisor / Coordinator recommendations (UC-18)

export function CounselorRecommendations({ ctx }) {
  const list = useResource((signal) => (ctx.demo ? Promise.resolve({ recommendations: [] }) : ctx.api(`${API}/recommendations`, { signal })), [ctx.api, ctx.demo]);
  const [answering, setAnswering] = useState(null);
  return (
    <>
      <Heading title="Counselor recommendations"
        description="Academic recommendations from Back on Track counselors. Act on them with your usual advising tools, then mark them done or not possible." />
      <DemoNotice ctx={ctx} />
      <ErrorBox error={list.error} />
      {list.loading ? <Loading /> : (
        <Table label="Counselor recommendations" rowKey="id" rows={list.data?.recommendations || []} empty="No recommendations yet." columns={[
          { label: "Student", render: (r) => <>{r.student?.name || "—"}<br /><small>{r.student?.studentId}</small></> },
          { label: "Recommendation", render: (r) => RECOMMENDATION_LABELS[r.type] },
          { label: "Reason", key: "reason" },
          { label: "From", render: (r) => r.counselor?.name || "—", hideOnMobile: true },
          { label: "Sent", render: (r) => date(r.createdAt), hideOnMobile: true },
          { label: "Status", render: (r) => <><Badge>{RECOMMENDATION_STATUS[r.status]}</Badge>{r.reply ? <><br /><small>{r.reply}</small></> : null}</> },
          { label: "", render: (r) => (r.status === "pending" ? <Button size="small" onClick={() => setAnswering(r)}>Answer</Button> : null) },
        ]} />
      )}
      {answering && <AnswerRecommendation ctx={ctx} recommendation={answering} onClose={() => setAnswering(null)} onDone={() => { setAnswering(null); list.reload(); }} />}
    </>
  );
}

function AnswerRecommendation({ ctx, recommendation, onClose, onDone }) {
  const [status, setStatus] = useState("done");
  const [reply, setReply] = useState("");
  const action = useAction(ctx);
  return (
    <Panel title={`Answer: ${RECOMMENDATION_LABELS[recommendation.type]} for ${recommendation.student?.studentId}`}>
      <ErrorBox error={action.error} />
      <Select label="Outcome" empty="" value={status} onChange={setStatus} options={[{ value: "done", label: "Done" }, { value: "not_possible", label: "Not possible" }]} />
      <Field label="Reply to the counselor (optional)"><input value={reply} maxLength={500} onChange={(e) => setReply(e.target.value)} /></Field>
      <div className="actions">
        <Button variant="contained" disabled={action.busy}
          onClick={() => action.run(() => ctx.api(`${API}/recommendations/${recommendation.id}`, { method: "PATCH", body: { status, reply } }), "Recommendation answered").then((r) => r && onDone())}>Save</Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------ Student detail tab for staff (UC-2, 5, 14, 16)

export function StudentSupportTab({ student, ctx }) {
  const status = useResource((signal) => (ctx.demo ? Promise.resolve(null) : ctx.api(`${API}/students/${student._id}/status`, { signal })), [ctx.api, ctx.demo, student._id]);
  const [reason, setReason] = useState("");
  const action = useAction(ctx);
  const s = status.data;
  const mine = ctx.role === "advisor" && String(student.assignedAdvisor?._id || student.assignedAdvisor || "") === String(ctx.user?.id || ctx.user?._id);
  return (
    <>
      <h2 className="student-tab-title">Back on Track</h2>
      <DemoNotice ctx={ctx} />
      <ErrorBox error={status.error || action.error} />
      {status.loading && <Loading />}
      {s && (
        <>
          <Panel title="Counseling">
            <p className="muted">Check-in answers, session notes, the root cause and the support plan are private to the student and their counselor.</p>
            <p>Referral: <strong>{s.referral ? s.referral.status : "Not referred"}</strong>{s.referral ? ` · ${date(s.referral.referredAt)}` : ""}</p>
            <p>Has a counselor: <strong>{s.hasCounselor ? "Yes" : "No"}</strong></p>
            {s.pendingAiOffer && <p className="muted">The AI monitor has already offered this student support. Wait for their answer before referring them.</p>}
            {mine && s.canRefer && (
              <div className="bot-form">
                <Field label="Reason (optional, the student can read it)"><input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Two failed courses, worth a talk" /></Field>
                <Button variant="contained" disabled={action.busy}
                  onClick={() => action.run(() => ctx.api(`${API}/referrals`, { method: "POST", body: { studentId: student._id, reason } }), "Student referred to counseling").then((r) => r && status.reload())}>
                  Refer to counseling
                </Button>
              </div>
            )}
          </Panel>
          {s.transfer && (
            <Panel title="Transfer advising reason">
              {s.transfer.cleared ? <p>Cleared.</p> : mine ? (
                <>
                  <p>Clear this once the student's previous courses are matched to GUC courses.</p>
                  <Button variant="outlined" disabled={action.busy}
                    onClick={() => action.run(() => ctx.api(`${API}/students/${student._id}/clear-transfer`, { method: "POST" }), "Transfer reason cleared").then((r) => r && status.reload())}>
                    Mark transfer as cleared
                  </Button>
                </>
              ) : <p>Not cleared yet. The assigned advisor clears it.</p>}
            </Panel>
          )}
          {s.recommendations.length > 0 && (
            <Panel title="Counselor recommendations">
              <Table label="Counselor recommendations" rowKey="id" paginate={false} rows={s.recommendations} columns={[
                { label: "Sent", render: (r) => date(r.createdAt) },
                { label: "Recommendation", render: (r) => RECOMMENDATION_LABELS[r.type] },
                { label: "Reason", key: "reason" },
                { label: "Status", render: (r) => <Badge>{RECOMMENDATION_STATUS[r.status]}</Badge> },
              ]} />
              {ctx.role === "advisor" && <p className="muted">Answer these from Counselor recommendations in the menu.</p>}
            </Panel>
          )}
          {ctx.role === "administrator" && <AssignCounselor ctx={ctx} student={student} />}
        </>
      )}
    </>
  );
}

function AssignCounselor({ ctx, student }) {
  const counselors = useResource((signal) => ctx.api(`${API}/counselors`, { signal }), [ctx.api]);
  const current = useResource((signal) => ctx.api(`${API}/students/${student._id}/counselor`, { signal }), [ctx.api, student._id]);
  const [choice, setChoice] = useState("");
  const action = useAction(ctx);
  const active = (counselors.data?.counselors || []).filter((c) => c.active);
  return (
    <Panel title="Counselor">
      <ErrorBox error={action.error || counselors.error || current.error} />
      <p>Current counselor: <strong>{current.data?.counselor?.fullName || "No counselor assigned"}</strong></p>
      <div className="bot-form">
        <Select label="Assign or change counselor" value={choice} onChange={setChoice}
          options={active.map((c) => ({ value: c.id, label: `${c.fullName} (${c.openCases} open)` }))} />
        <Button variant="contained" disabled={action.busy || !choice}
          onClick={() => action.run(() => ctx.api(`${API}/students/${student._id}/counselor`, { method: "PUT", body: { counselorId: choice } }), "Counselor assigned").then((r) => { if (r) { setChoice(""); current.reload(); counselors.reload(); } })}>
          Save
        </Button>
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------ Coordinator / Administrator page (UC-1, 3, 4, 15)

export function BackOnTrackManagement({ ctx }) {
  const admin = ctx.role === "administrator";
  const [runs, setRuns] = useState(0);
  return (
    <>
      <Heading title="Back on Track" description="Counseling support for struggling students: AI monitoring, counselors, the support catalog and anonymous statistics." />
      <DemoNotice ctx={ctx} />
      {!ctx.demo && (
        <>
          <RunMonitor ctx={ctx} onRun={() => setRuns((n) => n + 1)} />
          <Statistics ctx={ctx} refresh={runs} />
          {admin && <Counselors ctx={ctx} />}
          {admin && <Catalog ctx={ctx} />}
        </>
      )}
    </>
  );
}

const STEP_TEXT = {
  starting: "Starting…",
  checking: "Checking grades",
  writing: "Gemini is writing an email for",
  sending: "Sending the email to",
  done: "Finishing…",
};

function RunMonitor({ ctx, onRun }) {
  const action = useAction(ctx);
  const [status, setStatus] = useState(null);
  const onRunRef = React.useRef(onRun);
  onRunRef.current = onRun;
  const running = Boolean(status?.running);

  // Pick up a run that is already going (for example after a page reload).
  React.useEffect(() => {
    ctx.api(`${API}/monitoring/status`).then((r) => setStatus(r.status)).catch(() => {});
  }, [ctx.api]);

  // While a run is going, check its progress every 2 seconds.
  React.useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(async () => {
      try {
        const r = await ctx.api(`${API}/monitoring/status`);
        setStatus(r.status);
        if (!r.status.running) {
          if (r.status.error) ctx.notify(`Monitoring failed: ${r.status.error}`, "error");
          else ctx.notify("Monitoring completed");
          onRunRef.current();
        }
      } catch {
        // Keep polling; a single failed check is not fatal.
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [running, ctx]);

  const progress = status?.progress;
  const summary = status?.summary;
  return (
    <Panel title="AI performance monitoring">
      <p className="muted">
        Run after grades are released. Every student is checked; anyone slipping 15% and 0.3 points from their own average,
        who failed a course, or whose GPA is 3.30 or worse gets a personal email (written by Gemini) and an in-app offer.
        Each student is warned at most once per term.
      </p>
      <ErrorBox error={action.error} />
      <Button variant="contained" disabled={action.busy || running}
        onClick={() => action.run(() => ctx.api(`${API}/monitoring/run`, { method: "POST" })).then((r) => r && setStatus(r.status))}>
        {running ? "Monitoring is running…" : "Run AI monitoring now"}
      </Button>
      {running && progress && (
        <div className="bot-run" role="status" aria-live="polite">
          <div className="bot-progress" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total || 1} aria-valuenow={progress.checked || 0} aria-label="Students checked">
            <span style={{ width: `${progress.total ? Math.round((progress.checked / progress.total) * 100) : 0}%` }} />
          </div>
          <p>
            Checked {progress.checked || 0} of {progress.total || "…"} students
            {progress.step && progress.step !== "checking" ? ` · ${STEP_TEXT[progress.step] || progress.step}${progress.current && progress.step !== "done" ? ` ${progress.current}` : ""}` : ""}
          </p>
          <p className="muted">You can leave this page; the check keeps running on the server.</p>
        </div>
      )}
      {!running && status?.error && <Notice kind="error">The last run failed: {status.error}</Notice>}
      {!running && summary && (
        <>
          <p className="muted">Last run finished {date(status.finishedAt)}{status.startedBy ? ` (started by ${status.startedBy})` : ""}.</p>
          <ul>
            <li>{summary.checked} students checked, {summary.flagged} flagged</li>
            <li>{summary.offersCreated} new offers, {summary.counselorsAlerted} counselors alerted about their students</li>
            <li>{summary.emailsSent} emails sent ({summary.writtenByGemini} written by Gemini), {summary.emailsFailed} failed</li>
            <li>{summary.skipped} skipped (already warned this term or offer pending)</li>
          </ul>
        </>
      )}
    </Panel>
  );
}

function Statistics({ ctx, refresh }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const query = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to: `${to}T23:59:59` } : {}) }).toString();
  const stats = useResource((signal) => ctx.api(`${API}/statistics${query ? `?${query}` : ""}`, { signal }), [ctx.api, query, refresh]);
  const s = stats.data?.statistics;
  return (
    <Panel title="Statistics" action={<small>Counts only. Fewer than 3 is hidden so no student can be identified.</small>}>
      <div className="bot-form">
        <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <ErrorBox error={stats.error} />
      {stats.loading ? <Loading /> : s && (
        <div className="bot-stats">
          {[
            ["AI warnings sent", s.aiWarningsSent],
            ["Advisor referrals", s.advisorReferrals],
            ["Offers accepted", s.offersAccepted],
            ["Sessions held", s.sessionsHeld],
            ["Left advising status", s.leftAdvisingStatus],
          ].map(([label, value]) => <div key={label} className="bot-stat"><strong>{value}</strong><span>{label}</span></div>)}
          <div className="bot-stat-wide">
            <span>Check-in topics chosen</span>
            <ul>{Object.entries(s.checkInCategories).map(([key, value]) => <li key={key}>{CHECK_IN_LABELS[key]}: {value}</li>)}</ul>
          </div>
        </div>
      )}
    </Panel>
  );
}

function Counselors({ ctx }) {
  const list = useResource((signal) => ctx.api(`${API}/counselors`, { signal }), [ctx.api]);
  const [form, setForm] = useState({ fullName: "", email: "", password: "" });
  const [toggling, setToggling] = useState(null);
  const action = useAction(ctx);
  return (
    <Panel title="Counselors">
      <ErrorBox error={action.error || list.error} />
      {list.data?.waitingForCounselor > 0 && <Notice kind="warning">{list.data.waitingForCounselor} student(s) accepted support but have no counselor. Assign one from the student's Back on Track tab.</Notice>}
      {list.loading ? <Loading /> : (
        <Table label="Counselors" rowKey="id" paginate={false} rows={list.data?.counselors || []} empty="No counselors yet." columns={[
          { label: "Name", key: "fullName" },
          { label: "Email", key: "email" },
          { label: "Open cases", key: "openCases" },
          { label: "Status", render: (c) => <Badge>{c.active ? "Active" : "Inactive"}</Badge> },
          { label: "", render: (c) => <Button size="small" color={c.active ? "error" : "primary"} onClick={() => setToggling(c)}>{c.active ? "Deactivate" : "Activate"}</Button> },
        ]} />
      )}
      <form className="bot-form" onSubmit={(event) => {
        event.preventDefault();
        action.run(() => ctx.api(`${API}/counselors`, { method: "POST", body: form }), "Counselor created").then((r) => { if (r) { setForm({ fullName: "", email: "", password: "" }); list.reload(); } });
      }}>
        <Field label="Full name"><input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></Field>
        <Field label="GUC email"><input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@guc.edu.eg" /></Field>
        <Field label="Initial password" hint="At least 8 characters. They can reset it with the one-time password."><input required type="password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        <Button type="submit" variant="contained" disabled={action.busy}>Add counselor</Button>
      </form>
      {toggling && <Confirm title={`${toggling.active ? "Deactivate" : "Activate"} ${toggling.fullName}?`}
        text={toggling.active ? "They can no longer log in. Their students show 'No counselor assigned' until you reassign them." : "They can log in again."}
        confirmLabel={toggling.active ? "Deactivate" : "Activate"} color={toggling.active ? "error" : "primary"} onClose={() => setToggling(null)}
        onConfirm={async () => {
          const result = await ctx.api(`${API}/counselors/${toggling.id}/status`, { method: "PATCH", body: { active: !toggling.active } });
          ctx.notify(toggling.active ? `Counselor deactivated; ${result.studentsUnassigned} student(s) need a new counselor` : "Counselor activated");
          list.reload();
        }} />}
    </Panel>
  );
}

function Catalog({ ctx }) {
  const list = useResource((signal) => ctx.api(`${API}/resources?all=true`, { signal }), [ctx.api]);
  const [form, setForm] = useState({ name: "", type: "", schedule: "", location: "" });
  const [removing, setRemoving] = useState(null);
  const action = useAction(ctx);
  return (
    <Panel title="Support catalog" action={<small>Real university help counselors add to plans</small>}>
      <ErrorBox error={action.error || list.error} />
      {list.loading ? <Loading /> : (
        <Table label="Support catalog" rowKey="id" rows={list.data?.resources || []} empty="The catalog is empty." columns={[
          { label: "Name", key: "name" },
          { label: "Type", render: (r) => RESOURCE_TYPES[r.type] },
          { label: "When", key: "schedule" },
          { label: "Where", key: "location" },
          { label: "Status", render: (r) => <Badge>{r.isActive ? "Active" : "No longer offered"}</Badge> },
          { label: "", render: (r) => (r.isActive ? <Button size="small" color="error" onClick={() => setRemoving(r)}>Remove</Button> : null) },
        ]} />
      )}
      <form className="bot-form" onSubmit={(event) => {
        event.preventDefault();
        action.run(() => ctx.api(`${API}/resources`, { method: "POST", body: form }), "Resource added").then((r) => { if (r) { setForm({ name: "", type: "", schedule: "", location: "" }); list.reload(); } });
      }}>
        <Field label="Name"><input required value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="English academic support" /></Field>
        <Select label="Type" required value={form.type} onChange={(type) => setForm({ ...form, type })}
          options={Object.entries(RESOURCE_TYPES).map(([value, label]) => ({ value, label }))} />
        <Field label="When"><input required value={form.schedule} maxLength={120} onChange={(e) => setForm({ ...form, schedule: e.target.value })} placeholder="Sunday 2:00" /></Field>
        <Field label="Where"><input required value={form.location} maxLength={120} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="C7.201" /></Field>
        <Button type="submit" variant="contained" disabled={action.busy}>Add resource</Button>
      </form>
      {removing && <Confirm title={`Remove ${removing.name}?`} text="It stays in existing plans marked 'No longer offered', and counselors can't add it to new plans."
        confirmLabel="Remove" onClose={() => setRemoving(null)}
        onConfirm={async () => { await ctx.api(`${API}/resources/${removing.id}`, { method: "DELETE" }); ctx.notify("Resource removed"); list.reload(); }} />}
    </Panel>
  );
}
