// Back on Track (Sprint 3 extra feature): advisor support for struggling students.
// Pages for students, advisors, coordinators and administrators.
// Private data (check-in, meeting notes, root causes, plan) is only ever requested
// by the student and their Back on Track advisor; the backend enforces the same rule.
// Meetings are booked through the shared Advising appointments page.

import { Avatar, Button, Chip, Radio, ToggleButton, ToggleButtonGroup } from "@mui/material";
import React, { useEffect, useState } from "react";
import "./backOnTrack.css";
import {
  Badge, Confirm, DetailScreen, Empty, ErrorBox, Field, Loading, Modal, Notice, Panel, Select, Table, Tabs, date, pretty, useResource,
} from "./components.jsx";

const API = "/back-on-track";

const CHECK_IN_LABELS = {
  understanding_material: "Understanding the course material",
  study_habits: "Study habits",
  time_management: "Managing my time",
  too_many_hours: "Too many credit hours",
  exam_preparation: "Preparing for exams",
  language: "Lectures in English",
  unsure_about_major: "Not sure about my major",
  other: "Something else",
};
const CAUSE_LABELS = {
  language: "Language", study_skills: "Study skills", course_load: "Course load", schedule: "Schedule",
  choice_of_major: "Choice of major", other_academic: "Other academic reason",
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
const CLOSE_REASONS = [
  { value: "goals_met", label: "Goals met" },
  { value: "left_advising_status", label: "Student left advising status" },
  { value: "stopped_attending", label: "Student stopped attending" },
];
const RESOURCE_TYPES = {
  tutoring: "Tutoring", peer_study_group: "Peer study group", english_support: "English support",
  office_hours: "Office hours", workshop: "Workshop",
};
const PLAN_TONE = { not_started: "wait", in_progress: "info", done: "done" };
function PlanStatus({ status }) {
  return <span className={`bot-tag bot-tag-${PLAN_TONE[status] || "wait"}`}>{PLAN_STATUS.find((s) => s.value === status)?.label || pretty(status)}</span>;
}
const SOURCE_LABELS = { ai_warning: "AI monitor", advisor_referral: "Advisor offer", admin_assignment: "Assigned by admin", student_request: "Student request" };
const START_STEP = { admin_assignment: "Support arranged", student_request: "Requested support" };

const dayTime = (value) => value
  ? new Date(value).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Cairo" })
  : "—";
const deadlineLabel = value => new Date(`${value}T12:00:00Z`).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const activityDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" });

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

function Check() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
}

// Numbered steps; each is done, current or upcoming.
function Steps({ steps, label }) {
  return (
    <ol className="bot-steps" aria-label={label}>
      {steps.map((step, index) => (
        <li key={step.title} className={`is-${step.state}`} aria-current={step.state === "current" ? "step" : undefined}>
          <span className="bot-step-marker">{step.state === "done" ? <Check /> : index + 1}</span>
          <div className="bot-step-body">
            <strong>{step.title}</strong>
            {step.detail && <span>{step.detail}</span>}
          </div>
        </li>
      ))}
    </ol>
  );
}

function ProgressBar({ value, total, label }) {
  const percent = total ? Math.round((value / total) * 100) : 0;
  return (
    <div className="bot-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={label}>
      <span style={{ width: `${percent}%` }} />
    </div>
  );
}

// Toggle chips for picking several options.
function ChipPicker({ options, labels, value, onChange, disabled, label }) {
  return (
    <div className="bot-chips" role="group" aria-label={label}>
      {options.map((option) => {
        const on = value.includes(option);
        return (
          <Chip key={option} label={labels[option] || pretty(option)} clickable disabled={disabled}
            color={on ? "primary" : "default"} variant={on ? "filled" : "outlined"} icon={on ? <Check /> : undefined}
            aria-pressed={on} role="button"
            onClick={() => onChange(on ? value.filter((item) => item !== option) : [...value, option])} />
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ Student (UC-6, 7, 9, 13, 14)

export function BackOnTrackStudent({ ctx }) {
  const overview = useResource((signal) => (ctx.demo ? Promise.resolve(null) : ctx.api(`${API}/me`, { signal })), [ctx.api, ctx.demo]);
  const data = overview.data;
  const open = data?.supportCase?.status === "open";
  const remindAt = data?.offerReminderAt;
  const reload = overview.reload;
  useEffect(() => {
    if (!remindAt) return undefined;
    const timer = setTimeout(reload, Math.max(0, new Date(remindAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [remindAt, reload]);
  return (
    <>
      <Heading title="Back on Track" description="Free one-to-one support from an academic advisor, a study plan made for you, and a clear path back to good standing." />
      <DemoNotice ctx={ctx} />
      <ErrorBox error={overview.error} />
      {overview.loading && <Loading />}
      {data && (
        <div className="bot-student">
          <AcademicSummary academic={data.academic} />
          {data.offer && <OfferBanner ctx={ctx} offer={data.offer} onDone={overview.reload} />}
          {remindAt && <Notice>Your support offer will return on {dayTime(remindAt)}.</Notice>}
          {!data.offer && !remindAt && !data.supportCase && <HowItWorks action={data.canRequestSupport && <RequestSupport ctx={ctx} reload={reload} />} />}
          {open && <Journey ctx={ctx} data={data} />}
          {data.supportCase?.status === "closed" && (
            <Notice kind="success">
              Your Back on Track case is closed ({CLOSE_REASONS.find((r) => r.value === data.supportCase.closeReason)?.label || "finished"}).
              Your plan stays here for you. You can request support again when you need it.
            </Notice>
          )}
          {data.supportCase?.status === "closed" && data.canRequestSupport && <RequestSupport ctx={ctx} reload={reload} />}
          {(open || data.path) && (
            <div className="bot-layout">
              <div className="bot-main">
                {data.path && <PathTracker path={data.path} />}
                {open && <CheckIn ctx={ctx} supportCase={data.supportCase} categories={data.checkInCategories} onSaved={overview.reload} />}
                {data.supportCase && <StudentPlan ctx={ctx} plan={data.plan} editable={open} onChange={overview.reload} />}
                {data.supportCase && <RecoveryTimeline activity={data.activity} />}
              </div>
              {open && <AdvisorCard data={data} />}
            </div>
          )}
          {!open && !data.path && data.supportCase && <>
            <StudentPlan ctx={ctx} plan={data.plan} editable={false} onChange={overview.reload} />
            <RecoveryTimeline activity={data.activity} />
          </>}
        </div>
      )}
    </>
  );
}

function AcademicSummary({ academic }) {
  if (!academic) return null;
  const gpa = value => typeof value === "number" ? value.toFixed(2) : "—";
  return <section aria-label="GPA summary" className="bot-academic">
    <div className="metrics">
      <div className="metric"><span>Cumulative GPA</span><strong>{gpa(academic.cumulativeGpa)}</strong></div>
      <div className="metric"><span>Latest term GPA</span><strong>{gpa(academic.latestTerm?.gpa)}</strong><small>{academic.latestTerm?.label || "No graded terms yet"}</small></div>
      <div className="metric"><span>Academic standing</span><strong className="bot-standing">{academic.standing || "Unavailable"}</strong></div>
    </div>
    <p className="bot-fine">On the GUC scale, a lower GPA is better.</p>
  </section>;
}

function HowItWorks({ action }) {
  return (
    <section className="bot-hero">
      <h2>You don't have a Back on Track case</h2>
      <p>You can ask for academic support whenever you need it. If an advisor offers you support, the offer also appears here.</p>
      <Steps label="How Back on Track works" steps={[
        { title: "Request or accept support", detail: "It is free and optional.", state: "upcoming" },
        { title: "Tell your advisor what is hard", detail: "A short private check-in.", state: "upcoming" },
        { title: "Meet your advisor", detail: "Book from Advising appointments.", state: "upcoming" },
        { title: "Follow your plan", detail: "Tutoring, workshops and goals picked for you.", state: "upcoming" },
      ]} />
      {action && <div className="bot-actions">{action}</div>}
    </section>
  );
}

function RequestSupport({ ctx, reload }) {
  const [confirming, setConfirming] = useState(false);
  const action = useAction(ctx);
  return <>
    <Button variant="contained" onClick={() => { action.setError(null); setConfirming(true); }}>Request support</Button>
    {confirming && <Modal title="Request Back on Track support"
      description="We’ll open a support case and connect you with an academic advisor. You can share what you need help with in a private check-in."
      busy={action.busy} onClose={() => setConfirming(false)} actions={<>
        <Button disabled={action.busy} onClick={() => setConfirming(false)}>Cancel</Button>
        <Button variant="contained" loading={action.busy} onClick={async () => {
          const result = await action.run(() => ctx.api(`${API}/me/request-support`, { method: "POST" }), "Support requested.");
          if (result) { setConfirming(false); reload(); }
        }}>Send request</Button>
      </>}>
      <ErrorBox error={action.error} />
    </Modal>}
  </>;
}

function RecoveryTimeline({ activity = [] }) {
  return <Panel title="Recovery activity">
    <p className="bot-fine">Recent milestones for this support case.</p>
    {activity.length ? <ol className="bot-timeline">
      {activity.map(event => <li key={event.id}>
        <time dateTime={event.at}>{activityDate.format(new Date(event.at))}</time>
        <div><strong>{event.label}</strong>{event.detail && <span>{event.detail}</span>}</div>
      </li>)}
    </ol> : <Empty title="No activity yet" />}
  </Panel>;
}

function OfferBanner({ ctx, offer, onDone }) {
  const action = useAction(ctx);
  const respond = (decision, message) => action.run(
    () => ctx.api(`${API}/offers/${offer.id}/respond`, { method: "POST", body: { decision } }), message,
  ).then((result) => result && onDone());
  const fromAdvisor = offer.source === "advisor_referral";
  return (
    <section className="bot-hero bot-hero-offer" aria-labelledby="bot-offer-title">
      <span className="bot-eyebrow">{fromAdvisor ? "Offer from your advisor" : "A note about your results"}</span>
      <h2 id="bot-offer-title">{fromAdvisor ? `${offer.referredBy || "Your advisor"} would like to support you` : "We noticed a change in your results"}</h2>
      <ErrorBox error={action.error} />
      {fromAdvisor ? (
        offer.reason ? <blockquote className="bot-quote">{offer.reason}</blockquote> : null
      ) : (
        <ul className="bot-signals">
          {offer.signals.map((signal) => <li key={signal.type}><strong>{SIGNAL_LABELS[signal.type]}</strong><span>{signal.detail}</span></li>)}
        </ul>
      )}
      <p>A lower grade does not mean you are not capable. An academic advisor will meet you, find out what is getting in the way, and build a study plan with you. It is free.</p>
      <div className="bot-actions">
        <Button variant="contained" size="large" loading={action.busy} onClick={() => respond("accept", "Support accepted. Your advisor has been told.")}>Accept support</Button>
        <Button size="large" disabled={action.busy} onClick={() => respond("remind", "We’ll remind you in one week.")}>Remind me later</Button>
        <Button size="large" disabled={action.busy} onClick={() => respond("decline", "Support declined.")}>Decline support</Button>
      </div>
    </section>
  );
}

function Journey({ ctx, data }) {
  const { supportCase, nextMeeting, meetingsHeld, awaitingAttendance, plan } = data;
  const [skipCheckIn, setSkipCheckIn] = useState(false);
  const checkedIn = Boolean(supportCase.checkIn?.updatedAt);
  const planDone = plan.length > 0 && plan.every((item) => item.status === "done");
  // The check-in is optional once the student has met their advisor.
  const states = [true, checkedIn || skipCheckIn || Boolean(nextMeeting) || awaitingAttendance || meetingsHeld > 0, meetingsHeld > 0, planDone];
  const current = states.indexOf(false);
  const state = (index) => (index === 1 && !checkedIn && states[1] ? "skipped" : states[index] ? "done" : index === current ? "current" : "upcoming");
  const next = [
    null,
    { text: "Tell your advisor what makes studying hard right now. It takes a minute.", button: "Fill in the check-in", target: "bot-check-in" },
    nextMeeting
      ? { text: `Your meeting is on ${dayTime(nextMeeting.start)} (Cairo time)${nextMeeting.location ? ` in ${nextMeeting.location}` : ""}.`, button: "View my appointments", appointmentView: "history" }
      : awaitingAttendance
        ? { text: "Your advisor is confirming attendance for your recent meeting.", button: "View my appointments", appointmentView: "past" }
        : supportCase.advisor
          ? { text: "Choose a time to meet your Back on Track advisor.", button: "Book a meeting", appointmentView: "back-on-track" }
          : { text: "You can book when an advisor is assigned." },
    { text: plan.length ? "Work through your plan and mark each step as you go." : "Your advisor will add steps to your plan after your meeting.", target: plan.length ? "bot-plan" : null, button: plan.length ? "Go to my plan" : null },
  ][current] || { text: "You have finished every step. Keep it up!" };
  return (
    <section className="bot-hero" aria-labelledby="bot-journey-title">
      <span className="bot-eyebrow">Your Back on Track journey</span>
      <h2 id="bot-journey-title">{current === -1 ? "Every step is done" : `Next: ${["", "Check in", "Meet your advisor", "Follow your plan"][current]}`}</h2>
      <Steps label="Your Back on Track steps" steps={[
        { title: START_STEP[supportCase.source] || "Accepted support", detail: supportCase.openedAt ? date(supportCase.openedAt) : null, state: state(0) },
        { title: "Check in", detail: checkedIn ? "Shared with your advisor" : "Optional and private", state: state(1) },
        { title: "Meet your advisor", detail: meetingsHeld ? `${meetingsHeld} attended` : nextMeeting ? dayTime(nextMeeting.start) : awaitingAttendance ? "Awaiting attendance" : "No upcoming meeting", state: state(2) },
        { title: "Follow your plan", detail: plan.length ? `${plan.filter((i) => i.status === "done").length} of ${plan.length} done` : "Coming after your meeting", state: state(3) },
      ]} />
      <div className="bot-next">
        <p>{next.text}</p>
        <div className="bot-actions">
        {next.button && (
          <Button variant="contained" onClick={() => {
            if (next.appointmentView) ctx.go?.("appointments", next.appointmentView);
            else document.getElementById(next.target)?.focus();
          }}>{next.button}</Button>
        )}
        {current === 1 && <Button onClick={() => setSkipCheckIn(true)}>Skip for now</Button>}
        </div>
      </div>
    </section>
  );
}

function AdvisorCard({ data }) {
  const { supportCase, nextMeeting } = data;
  const advisor = supportCase.advisor;
  return (
    <aside className="bot-aside" aria-label="Your Back on Track advisor">
      <h2>Your advisor</h2>
      {advisor ? (
        <>
          <p className="bot-person"><strong>{advisor.name}</strong><a href={`mailto:${advisor.email}`}>{advisor.email}</a></p>
          <div className="bot-aside-block">
            <small>Next meeting</small>
            {nextMeeting
              ? <p><strong>{dayTime(nextMeeting.start)}</strong>{nextMeeting.location ? ` · ${nextMeeting.location}` : ""}</p>
              : <p>No meeting booked.</p>}
          </div>
          <p className="bot-fine">What you share in the check-in is seen only by this advisor.</p>
        </>
      ) : <p>An advisor will be assigned to you soon. You will get a notification.</p>}
    </aside>
  );
}

function CheckIn({ ctx, supportCase, categories, onSaved }) {
  const saved = supportCase.checkIn || {};
  const hasSaved = Boolean(saved.updatedAt);
  const [editing, setEditing] = useState(!hasSaved);
  const [chosen, setChosen] = useState(saved.categories || []);
  const [note, setNote] = useState(saved.note || "");
  const action = useAction(ctx);
  return (
    <Panel id="bot-check-in" title="Private check-in"
      action={hasSaved && !editing ? <Button onClick={() => setEditing(true)}>Edit</Button> : null}>
      {editing ? (
        <form onSubmit={(event) => {
          event.preventDefault();
          action.run(() => ctx.api(`${API}/me/check-in`, { method: "PUT", body: { categories: chosen, note } }), "Check-in saved")
            .then((r) => { if (r) { setEditing(false); onSaved(); } });
        }}>
          <p className="bot-lead">What is making your studies harder right now? Pick everything that fits.</p>
          <ErrorBox error={action.error} />
          <ChipPicker label="What is making your studies harder" options={categories} labels={CHECK_IN_LABELS}
            value={chosen} onChange={setChosen} disabled={action.busy} />
          <Field label="Anything else your advisor should know (optional)" hint={`${note.length}/1000`}>
            <textarea rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
          </Field>
          <div className="bot-actions">
            <Button type="submit" variant="contained" loading={action.busy} disabled={!chosen.length}>Save check-in</Button>
            {hasSaved && <Button disabled={action.busy} onClick={() => { setChosen(saved.categories || []); setNote(saved.note || ""); setEditing(false); }}>Cancel</Button>}
            {!chosen.length && <small className="bot-fine">Choose at least one option.</small>}
          </div>
        </form>
      ) : (
        <>
          <div className="bot-chips">{(saved.categories || []).map((c) => <Chip key={c} label={CHECK_IN_LABELS[c] || pretty(c)} />)}</div>
          {saved.note && <blockquote className="bot-quote">{saved.note}</blockquote>}
          <p className="bot-fine">Shared with your advisor · updated {date(saved.updatedAt)}</p>
        </>
      )}
    </Panel>
  );
}

function StudentPlan({ ctx, plan, editable, onChange }) {
  const action = useAction(ctx);
  const done = plan.filter((item) => item.status === "done").length;
  return (
    <Panel id="bot-plan" title="My plan" action={plan.length ? <span className="bot-count">{done} of {plan.length} done</span> : null}>
      <ErrorBox error={action.error} />
      {plan.length ? (
        <>
          <ProgressBar value={done} total={plan.length} label="Plan steps done" />
          <ul className="bot-plan">
            {plan.map((item) => (
              <li key={item.id} className={item.status === "done" ? "is-done" : ""}>
                <div className="bot-plan-text">
                  <strong>{item.title}</strong>
                  {(item.schedule || item.location) && <span>{[item.schedule, item.location].filter(Boolean).join(" · ")}</span>}
                  {item.goal && <span className="bot-goal">Goal: {item.goal}</span>}
                  {item.deadline && <span>Due {deadlineLabel(item.deadline)}</span>}
                  {item.noLongerOffered && <Badge>No longer offered</Badge>}
                </div>
                {editable ? (
                  <ToggleButtonGroup size="small" exclusive value={item.status} disabled={action.busy}
                    aria-label={`Progress on ${item.title}`}
                    onChange={(_event, status) => status && action.run(
                      () => ctx.api(`${API}/me/plan/${item.id}`, { method: "PATCH", body: { status } }), "Progress saved",
                    ).then((r) => r && onChange())}>
                    {PLAN_STATUS.map((option) => <ToggleButton key={option.value} value={option.value}>{option.label}</ToggleButton>)}
                  </ToggleButtonGroup>
                ) : <PlanStatus status={item.status} />}
              </li>
            ))}
          </ul>
        </>
      ) : <Empty title="No plan yet">Your advisor will add steps after your first meeting.</Empty>}
    </Panel>
  );
}

function PathTracker({ path, staff = false }) {
  if (!path.items.length) return null;
  return (
    <Panel title={staff ? "Path back to normal status" : "Academic recovery targets"}
      action={<span className="bot-count">{path.clearedCount} of {path.total} cleared</span>}>
      <ProgressBar value={path.clearedCount} total={path.total} label="Advising reasons cleared" />
      {path.allCleared && <Notice kind="success">{staff ? "Every advising reason is cleared." : "Congratulations! You have cleared every advising reason."}</Notice>}
      <ul className="bot-path">
        {path.items.map((item) => (
          <li key={item.reason} className={item.cleared ? "is-done" : ""}>
            <span className="bot-step-marker">{item.cleared ? <Check /> : ""}</span>
            <div><strong>{item.label}</strong><PathTarget item={item} staff={staff} /></div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function PathTarget({ item, staff }) {
  const your = staff ? "the student's" : "your";
  if (item.cleared) return <span>Cleared</span>;
  if (item.reason === "probation") {
    const target = item.target || {};
    if (target.status === "possible") return <span>GPA is {item.currentGpa?.toFixed(2)}. A semester GPA better than <strong>{target.neededGpa.toFixed(2)}</strong> ({item.registeredHours} registered hours) brings it under 3.70.</span>;
    if (target.status === "not_this_term") return <span>Leaving probation this semester isn't possible with {your} registered hours, even with top grades. Every good grade brings next semester's target closer.</span>;
    if (target.status === "any_pass") return <span>Passing {your} registered courses is enough to bring the GPA under 3.70.</span>;
    return <span>The target appears once {your} schedule is processed.</span>;
  }
  if (item.courses) {
    const left = item.courses.filter((course) => !course.passed);
    return <span>Still to pass: {left.map((course) => `${course.code}${course.retaking ? " (taking now)" : ""}`).join(", ")}</span>;
  }
  return <span>{item.target}</span>;
}

// ------------------------------------------------------------------ Advisor: my Back on Track cases (UC-8, 11, 12, 17, 19)

function caseNextStep(c) {
  if (c.status !== "open") return { label: CLOSE_REASONS.find((r) => r.value === c.closeReason)?.label || "Closed", tone: "done" };
  if (c.awaitingAttendance) return { label: "Record attendance", tone: "todo" };
  if (!c.meetingsHeld) return c.nextMeeting
    ? { label: `Meeting ${dayTime(c.nextMeeting.start)}`, tone: "info" }
    : { label: "Waiting for the student to book", tone: "wait" };
  if (!c.hasRootCause) return { label: "Record the root cause", tone: "todo" };
  if (!c.planItems) return { label: "Build the plan", tone: "todo" };
  return c.nextMeeting ? { label: `Follow-up ${dayTime(c.nextMeeting.start)}`, tone: "info" } : { label: "Follow the plan", tone: "info" };
}

const CASE_QUEUES = [
  { value: "", label: "Open cases", matches: () => true },
  { value: "booked", label: "Meetings booked", matches: c => Boolean(c.nextMeeting) },
  { value: "waiting", label: "Waiting to book", matches: c => !c.meetingsHeld && !c.nextMeeting && !c.awaitingAttendance },
  { value: "attendance", label: "Attendance to record", matches: c => c.awaitingAttendance },
  { value: "plan", label: "Need a plan", matches: c => c.meetingsHeld > 0 && !c.planItems },
];

export function BackOnTrackCases({ ctx }) {
  const [selected, setSelected] = useState(null);
  const [tab, setTab] = useState("open");
  const [queue, setQueue] = useState("");
  const [search, setSearch] = useState("");
  const cases = useResource((signal) => (ctx.demo ? Promise.resolve({ cases: [] }) : ctx.api(`${API}/advisor/cases`, { signal })), [ctx.api, ctx.demo]);
  if (selected) return <CaseDetail ctx={ctx} caseId={selected} onBack={() => { setSelected(null); cases.reload(); }} />;
  const list = cases.data?.cases || [];
  const open = list.filter((c) => c.status === "open");
  const closed = list.filter((c) => c.status !== "open");
  const matchesQueue = CASE_QUEUES.find(option => option.value === queue).matches;
  const text = search.trim().toLowerCase();
  const shown = (tab === "open" ? open.filter(matchesQueue) : closed)
    .filter(c => `${c.student.name || ""} ${c.student.studentId || ""}`.toLowerCase().includes(text));
  return (
    <>
      <Heading title="Back on Track" description="Students you are supporting. Meet them through Advising appointments, record what is getting in the way, and build a plan together."
        action={<Button variant="outlined" onClick={() => ctx.go?.("appointments")}>Office hours and meetings</Button>} />
      <DemoNotice ctx={ctx} />
      <ErrorBox error={cases.error} />
      {cases.loading ? <Loading /> : !cases.error && (
        <>
          <div className="metrics bot-queue-metrics" role="group" aria-label="Open case queues">
            {CASE_QUEUES.map(option => <button type="button" className="metric" key={option.value}
              aria-pressed={tab === "open" && queue === option.value} onClick={() => { setTab("open"); setQueue(option.value); }}>
              <span>{option.label}</span><strong>{open.filter(option.matches).length}</strong>
            </button>)}
          </div>
          <Tabs label="Case lists" value={tab} onChange={setTab} tabs={[["open", `Open (${open.length})`], ["closed", `Closed (${closed.length})`]]} />
          <div className="filter-bar" role="group" aria-label="Case filters">
            <div className="filter-bar-fields">
              <Field label="Search students"><input type="search" placeholder="Student name or ID" value={search} onChange={event => setSearch(event.target.value)} /></Field>
              {tab === "open" && <Select label="Case queue" value={queue} onChange={setQueue}
                empty="All open cases" options={CASE_QUEUES.slice(1)} />}
            </div>
          </div>
          <Table label={tab === "open" ? "Open Back on Track cases" : "Closed Back on Track cases"} rowKey="id" rows={shown}
            onOpenRow={(row) => setSelected(row.id)}
            empty={text || (tab === "open" && queue) ? "No cases match these filters." : tab === "open" ? "No open cases yet." : "No closed cases yet."}
            columns={[
              { label: "Student", render: (c) => <><b>{c.student.name || "—"}</b><small>{c.student.studentId} · {pretty(c.student.type)} student</small></> },
              { label: "GPA", render: (c) => <><b>{c.student.gpa ?? "—"}</b><small>{c.student.standing || ""}</small></>, hideOnMobile: true },
              { label: "Check-in", render: (c) => c.hasCheckIn ? "Filled in" : <span className="bot-muted">Not yet</span>, hideOnMobile: true },
              { label: "Next step", render: (c) => { const step = caseNextStep(c); return <span className={`bot-tag bot-tag-${step.tone}`}>{step.label}</span>; } },
              { label: "", render: (c) => <Button size="small" onClick={() => setSelected(c.id)} aria-label={`Open case for ${c.student.name || c.student.studentId}`}>Open</Button> },
            ]} />
        </>
      )}
    </>
  );
}

function CaseDetail({ ctx, caseId, onBack }) {
  const detail = useResource((signal) => ctx.api(`${API}/advisor/cases/${caseId}`, { signal }), [ctx.api, caseId]);
  const [tab, setTab] = useState("overview");
  const [closing, setClosing] = useState(false);
  const d = detail.data;
  const open = d?.case.status === "open";
  return (
    <DetailScreen title="Back on Track case" backLabel="Back to my cases" onBack={onBack}>
      <ErrorBox error={detail.error} />
      {detail.loading && <Loading />}
      {d && (
        <>
          <div className="page-heading bot-case-heading">
            <div>
              <div className="student-record-identity"><h1>{d.student.name}</h1><Badge>{open ? "Open" : "Closed"}</Badge></div>
              <p>{d.student.studentId} · {pretty(d.student.type)} student · {d.student.major || "—"} · semester {d.student.semester ?? "—"} · <a href={`mailto:${d.student.email}`}>{d.student.email}</a></p>
            </div>
            <div className="bot-actions">
              {open && <Button variant="outlined" color="error" onClick={() => setClosing(true)}>Close case</Button>}
            </div>
          </div>
          <dl className="bot-summary">
            {[
              ["Cumulative GPA", d.student.gpa ?? "—"],
              ["Standing", d.student.standing || "—"],
              ["Completed hours", d.student.completedHours ?? "—"],
              ["Case opened", new Date(d.case.openedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })],
              ["Started by", SOURCE_LABELS[d.case.source] || "—"],
            ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          {!open && <Notice>This case was closed {date(d.case.closedAt)} ({CLOSE_REASONS.find((r) => r.value === d.case.closeReason)?.label}). It is read-only.</Notice>}
          <Tabs label="Case sections" value={tab} onChange={setTab} tabs={[
            ["overview", "Overview"],
            ["meetings", `Meetings (${d.meetings.length})`],
            ["plan", `Plan (${d.plan.length})`],
          ]} />
          <div className="bot-tab-body">
            {tab === "overview" && <CaseOverview ctx={ctx} d={d} open={open} onSaved={detail.reload} />}
            {tab === "meetings" && <CaseMeetings ctx={ctx} d={d} open={open} onSaved={detail.reload} />}
            {tab === "plan" && <CasePlan ctx={ctx} d={d} open={open} onChange={detail.reload} />}
          </div>
          {closing && <CloseCase ctx={ctx} d={d} onClose={() => setClosing(false)} onClosed={detail.reload} />}
        </>
      )}
    </DetailScreen>
  );
}

function CaseOverview({ ctx, d, open, onSaved }) {
  const checkIn = d.case.checkIn;
  return (
    <>
      <div className="bot-columns">
        <Panel title="What the student told you">
          {checkIn?.updatedAt ? (
            <>
              <div className="bot-chips">{checkIn.categories.map((c) => <Chip key={c} label={CHECK_IN_LABELS[c] || pretty(c)} />)}</div>
              {checkIn.note && <blockquote className="bot-quote">{checkIn.note}</blockquote>}
              <p className="bot-fine">Updated {date(checkIn.updatedAt)}</p>
            </>
          ) : <Empty title="No check-in yet">The student hasn't filled in the private check-in.</Empty>}
        </Panel>
        <RootCause ctx={ctx} d={d} open={open} onSaved={onSaved} />
      </div>
      <Panel title="Term GPAs">
        {d.termGpas.length ? (
          <ul className="bot-terms">
            {d.termGpas.map((term) => (
              <li key={term.label}>
                <span>{term.label}</span>
                <strong>{term.gpa?.toFixed(2) ?? "—"}</strong>
                {term.failedCourses?.length ? <small className="bot-fail">Failed: {term.failedCourses.join(", ")}</small> : <small>No failed courses</small>}
              </li>
            ))}
          </ul>
        ) : <Empty title="No finished terms yet" />}
        <p className="bot-fine">GUC scale: 0.7 is the best grade; a higher GPA is worse.</p>
      </Panel>
      {d.path && <PathTracker path={d.path} staff />}
    </>
  );
}

function RootCause({ ctx, d, open, onSaved }) {
  const [causes, setCauses] = useState(d.case.rootCauses || []);
  const [editing, setEditing] = useState(!(d.case.rootCauses || []).length);
  const action = useAction(ctx);
  const saved = d.case.rootCauses || [];
  return (
    <Panel title="Your assessment" action={open && saved.length && !editing ? <Button onClick={() => setEditing(true)}>Change</Button> : null}>
      <ErrorBox error={action.error} />
      {editing && open ? (
        <>
          <p className="bot-lead">After meeting the student, what is getting in the way?</p>
          <ChipPicker label="Root causes" options={d.options.rootCauses} labels={CAUSE_LABELS} value={causes} onChange={setCauses} disabled={action.busy} />
          <div className="bot-actions">
            <Button variant="contained" loading={action.busy} disabled={!causes.length}
              onClick={() => action.run(() => ctx.api(`${API}/advisor/cases/${d.case.id}/root-cause`, { method: "PUT", body: { causes } }), "Assessment saved")
                .then((r) => { if (r) { setEditing(false); onSaved(); } })}>Save assessment</Button>
            {saved.length > 0 && <Button disabled={action.busy} onClick={() => { setCauses(saved); setEditing(false); }}>Cancel</Button>}
          </div>
        </>
      ) : saved.length ? (
        <>
          <div className="bot-chips">{saved.map((c) => <Chip key={c} color="primary" variant="outlined" label={CAUSE_LABELS[c] || pretty(c)} />)}</div>
          {d.case.rootCauseHistory.length > 1 && <p className="bot-fine">Changed {d.case.rootCauseHistory.length - 1} time(s); last on {date(d.case.rootCauseHistory.at(-1).recordedAt)}.</p>}
        </>
      ) : <Empty title="Not recorded">Nothing was recorded for this case.</Empty>}
    </Panel>
  );
}

function CaseMeetings({ ctx, d, open, onSaved }) {
  const [recording, setRecording] = useState(null);
  const upcoming = d.meetings.filter((m) => !m.past && m.status !== "Cancelled").reverse();
  const past = d.meetings.filter((m) => m.past || m.status === "Cancelled");
  return (
    <>
      <Notice action={open ? <Button color="inherit" onClick={() => ctx.go?.("appointments")}>Office hours</Button> : null}>
        The student books meetings with you from <strong>Advising appointments</strong>, using your office hours. Meetings since the case opened show here.
      </Notice>
      <Panel title="Upcoming">
        {upcoming.length ? (
          <ul className="bot-meetings">
            {upcoming.map((m) => (
              <li key={m.id}>
                <div><strong>{dayTime(m.start)}</strong><span>{m.location || "Location to be arranged"}</span>{m.reason && <span className="bot-muted">“{m.reason}”</span>}</div>
                <Badge>{m.status}</Badge>
              </li>
            ))}
          </ul>
        ) : <Empty title="No upcoming meeting">{open ? "The student hasn't booked one yet. Make sure you have office hours published." : null}</Empty>}
      </Panel>
      <Panel title="Past meetings">
        {past.length ? (
          <ul className="bot-meetings">
            {past.map((m) => (
              <li key={m.id}>
                <div>
                  <strong>{dayTime(m.start)}</strong>
                  {m.status === "Cancelled" ? <span className="bot-muted">Cancelled</span>
                    : m.attendance ? <span>{m.attendance === "attended" ? "Attended" : "Missed"}{m.note ? ` · ${m.note}` : ""}</span>
                      : <span className="bot-muted">Not recorded yet</span>}
                </div>
                {m.status !== "Cancelled" && open && (
                  <Button size="small" variant={m.attendance ? "text" : "contained"} onClick={() => setRecording(m)}>
                    {m.attendance ? "Edit" : "Record meeting"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty title="No past meetings yet" />}
      </Panel>
      {recording && <RecordMeeting ctx={ctx} meeting={recording} onClose={() => setRecording(null)} onSaved={onSaved} />}
    </>
  );
}

function RecordMeeting({ ctx, meeting, onClose, onSaved }) {
  const [attendance, setAttendance] = useState(meeting.attendance || "attended");
  const [text, setText] = useState(meeting.note || "");
  const action = useAction(ctx);
  const formId = React.useId();
  return (
    <Modal title={`Meeting on ${dayTime(meeting.start)}`} onClose={onClose} busy={action.busy}
      actions={<>
        <Button disabled={action.busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" form={formId} variant="contained" loading={action.busy}>Save</Button>
      </>}>
      <form id={formId} onSubmit={(event) => {
        event.preventDefault();
        action.run(() => ctx.api(`${API}/advisor/meetings/${meeting.id}/note`, { method: "PUT", body: { attendance, text } }), "Meeting saved")
          .then((r) => { if (r) { onClose(); onSaved(); } });
      }}>
        <ErrorBox error={action.error} />
        <p className="bot-lead">Did the student come?</p>
        <ToggleButtonGroup exclusive value={attendance} onChange={(_e, value) => value && setAttendance(value)} aria-label="Attendance">
          <ToggleButton value="attended">Attended</ToggleButton>
          <ToggleButton value="missed">Missed</ToggleButton>
        </ToggleButtonGroup>
        <div className="bot-spaced">
          <Field label={attendance === "attended" ? "Private note" : "Private note (optional)"} hint="Only you can read this note.">
            <textarea rows={5} maxLength={5000} required={attendance === "attended"} value={text} onChange={(event) => setText(event.target.value)}
              placeholder={attendance === "attended" ? "What you talked about and agreed on" : ""} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

function CasePlan({ ctx, d, open, onChange }) {
  const resources = useResource((signal) => (open ? ctx.api(`${API}/resources`, { signal }) : Promise.resolve({ resources: [] })), [ctx.api, open]);
  const [mode, setMode] = useState("catalog");
  const [form, setForm] = useState({ resourceId: "", title: "", goal: "", deadline: "" });
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const action = useAction(ctx);
  const done = d.plan.filter((item) => item.status === "done").length;
  const planUrl = `${API}/advisor/cases/${d.case.id}/plan`;
  function move(index, offset) {
    const ids = d.plan.map(item => item.id);
    [ids[index], ids[index + offset]] = [ids[index + offset], ids[index]];
    action.run(() => ctx.api(`${planUrl}/order`, {
      method: "PUT", body: { ids, revision: d.planOrderRevision }
    }), "Plan order saved").then(result => result && onChange());
  }
  return (
    <>
      <Panel title="Plan" action={d.plan.length ? <span className="bot-count">{done} of {d.plan.length} done</span> : null}>
        {d.plan.length ? (
          <>
            <ProgressBar value={done} total={d.plan.length} label="Plan steps done" />
            <ul className="bot-plan">
            {d.plan.map((item, index) => (
                <li key={item.id} className={item.status === "done" ? "is-done" : ""}>
                  <div className="bot-plan-text">
                    <strong>{item.title}</strong>
                    {(item.schedule || item.location) && <span>{[item.schedule, item.location].filter(Boolean).join(" · ")}</span>}
                    {item.goal && <span className="bot-goal">Goal: {item.goal}</span>}
                  {item.deadline && <span>Due {deadlineLabel(item.deadline)}</span>}
                    {item.noLongerOffered && <Badge>No longer offered</Badge>}
                  </div>
                  <div className="bot-actions">
                    <PlanStatus status={item.status} />
                    {open && <>
                      <Button size="small" disabled={action.busy || index === 0} aria-label={`Move ${item.title} up`} onClick={() => move(index, -1)}>↑</Button>
                      <Button size="small" disabled={action.busy || index === d.plan.length - 1} aria-label={`Move ${item.title} down`} onClick={() => move(index, 1)}>↓</Button>
                      <Button size="small" disabled={action.busy} onClick={() => { action.setError(null); setEditing({ ...item, deadline: item.deadline || "" }); }}>Edit</Button>
                      <Button size="small" color="error" disabled={action.busy} onClick={() => setRemoving(item)}>Remove</Button>
                    </>}
                  </div>
                </li>
              ))}
            </ul>
            <p className="bot-fine">The student marks their own progress.</p>
          </>
        ) : <Empty title="The plan is empty">{open ? "Add the support you agreed on with the student." : null}</Empty>}
      </Panel>
      {open && (
        <Panel title="Add a step">
          <ErrorBox error={action.error || resources.error} />
          <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_e, value) => value && setMode(value)} aria-label="Kind of step">
            <ToggleButton value="catalog">From the support catalog</ToggleButton>
            <ToggleButton value="custom">Custom step</ToggleButton>
          </ToggleButtonGroup>
          <form className="bot-form" onSubmit={(event) => {
            event.preventDefault();
            const { goal, deadline } = form;
            const body = mode === "catalog" ? { resourceId: form.resourceId, goal, deadline } : { title: form.title, goal, deadline };
            action.run(() => ctx.api(planUrl, { method: "POST", body }), "Added to the plan")
              .then((r) => { if (r) { setForm({ resourceId: "", title: "", goal: "", deadline: "" }); onChange(); } });
          }}>
            {mode === "catalog" ? (
              <Select label="Support" required value={form.resourceId} onChange={(resourceId) => setForm({ ...form, resourceId })}
                empty={resources.loading ? "Loading…" : "Choose support"}
                options={(resources.data?.resources || []).map((r) => ({ value: r.id, label: `${r.name} · ${RESOURCE_TYPES[r.type] || r.type} · ${r.schedule}` }))} />
            ) : (
              <Field label="Step"><input required maxLength={160} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Revise MATH203 every week" /></Field>
            )}
            <Field label="Goal (optional)"><input maxLength={300} value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} placeholder="Attend every week until the midterm" /></Field>
            <Field label="Deadline (optional)"><input type="date" value={form.deadline} onChange={e => setForm({ ...form, deadline: e.target.value })} /></Field>
            <Button type="submit" variant="contained" loading={action.busy}>Add to plan</Button>
          </form>
        </Panel>
      )}
      {editing && <Modal title="Edit plan step" onClose={() => setEditing(null)} busy={action.busy} actions={<>
        <Button disabled={action.busy} onClick={() => setEditing(null)}>Cancel</Button>
        <Button type="submit" form="bot-plan-edit" variant="contained" loading={action.busy}>Save step</Button>
      </>}>
        <ErrorBox error={action.error} />
        <form id="bot-plan-edit" className="bot-modal-form" onSubmit={event => {
          event.preventDefault();
          const { title, goal, deadline } = editing;
          action.run(() => ctx.api(`${planUrl}/${editing.id}`, {
            method: "PATCH", body: { title, goal, deadline }
          }), "Plan step saved").then(result => { if (result) { setEditing(null); onChange(); } });
        }}>
          {editing.fromCatalog ? <strong>{editing.title}</strong> :
            <Field label="Step"><input required maxLength={160} value={editing.title} onChange={e => setEditing({ ...editing, title: e.target.value })} /></Field>}
          <Field label="Goal (optional)"><input maxLength={300} value={editing.goal || ""} onChange={e => setEditing({ ...editing, goal: e.target.value })} /></Field>
          <Field label="Deadline (optional)"><input type="date" value={editing.deadline} onChange={e => setEditing({ ...editing, deadline: e.target.value })} /></Field>
        </form>
      </Modal>}
      {removing && <Confirm title={`Remove “${removing.title}”?`} text="It disappears from the student's plan." confirmLabel="Remove"
        onClose={() => setRemoving(null)}
        onConfirm={async () => { await ctx.api(`${API}/advisor/cases/${d.case.id}/plan/${removing.id}`, { method: "DELETE" }); ctx.notify("Removed from the plan"); onChange(); }} />}
    </>
  );
}

function CloseCase({ ctx, d, onClose, onClosed }) {
  const [reason, setReason] = useState("");
  const action = useAction(ctx);
  return (
    <Modal title="Close this case?" description="The student is told, and can still read their plan. They can be offered support again later."
      onClose={onClose} busy={action.busy}
      actions={<>
        <Button disabled={action.busy} onClick={onClose}>Cancel</Button>
        <Button variant="contained" color="error" loading={action.busy} disabled={!reason}
          onClick={() => action.run(() => ctx.api(`${API}/advisor/cases/${d.case.id}/close`, { method: "POST", body: { reason } }), "Case closed")
            .then((r) => { if (r) { onClose(); onClosed(); } })}>Close case</Button>
      </>}>
      <ErrorBox error={action.error} />
      <Select label="Reason" value={reason} onChange={setReason} options={CLOSE_REASONS} empty="Choose a reason" />
    </Modal>
  );
}

// ------------------------------------------------------------------ Student record tab for staff (UC-2, 5, 14, 16)

export function StudentSupportTab({ student, ctx }) {
  const status = useResource((signal) => (ctx.demo ? Promise.resolve(null) : ctx.api(`${API}/students/${student._id}/status`, { signal })), [ctx.api, ctx.demo, student._id]);
  const [offering, setOffering] = useState(false);
  const action = useAction(ctx);
  const s = status.data;
  const mine = ctx.role === "advisor" && String(student.assignedAdvisor?._id || student.assignedAdvisor || "") === String(ctx.user?.id || ctx.user?._id);
  const caseStatus = s?.supportCase ? "In Back on Track" : s?.pendingAiOffer ? "AI offer waiting for the student" : s?.referral?.status === "Offered, waiting for the student" ? "Offer waiting for the student" : "Not in Back on Track";
  return (
    <>
      <h2 className="student-tab-title">Back on Track</h2>
      <DemoNotice ctx={ctx} />
      <ErrorBox error={status.error || action.error} />
      {status.loading && <Loading />}
      {s && (
        <>
          <dl className="bot-facts">
            <div><dt>Status</dt><dd>{caseStatus}</dd></div>
            <div><dt>Back on Track advisor</dt><dd>{s.supportCase ? (s.supportCase.advisor ? `${s.supportCase.advisor.fullName}${s.supportCase.isMine ? " (you)" : ""}` : "Waiting for an advisor") : "—"}</dd></div>
            <div><dt>Last advisor offer</dt><dd>{s.referral ? `${s.referral.status} · ${date(s.referral.referredAt)}` : "None"}</dd></div>
            {s.transfer && <div><dt>Transfer reason</dt><dd>{s.transfer.cleared ? "Cleared" : "Not cleared yet"}</dd></div>}
          </dl>
          {(mine || s.supportCase?.isMine) && <div className="bot-actions">
            {mine && s.canRefer && <Button variant="contained" onClick={() => setOffering(true)}>Offer Back on Track support</Button>}
            {s.supportCase?.isMine && <Button variant="outlined" onClick={() => ctx.go?.("back-on-track-cases")}>Open in my cases</Button>}
            {mine && s.transfer && !s.transfer.cleared && (
              <Button variant="outlined" loading={action.busy}
                onClick={() => action.run(() => ctx.api(`${API}/students/${student._id}/clear-transfer`, { method: "POST" }), "Transfer reason cleared").then((r) => r && status.reload())}>
                Mark transfer as cleared
              </Button>
            )}
          </div>}
          {mine && s.transfer && !s.transfer.cleared && <p className="bot-fine">Clear the transfer reason once the student's previous courses are matched to GUC courses.</p>}
          <p className="bot-fine">Check-in answers, meeting notes, the assessment and the plan are private to the student and their Back on Track advisor.</p>
          {offering && <OfferDialog ctx={ctx} student={student} onClose={() => setOffering(false)} onSent={status.reload} />}
        </>
      )}
    </>
  );
}

function OfferDialog({ ctx, student, onClose, onSent }) {
  const [reason, setReason] = useState("");
  const action = useAction(ctx);
  return (
    <Modal title="Offer Back on Track support" description="The student gets a notification and can accept or decline. If they accept, the case is yours."
      onClose={onClose} busy={action.busy}
      actions={<>
        <Button disabled={action.busy} onClick={onClose}>Cancel</Button>
        <Button variant="contained" loading={action.busy}
          onClick={() => action.run(() => ctx.api(`${API}/referrals`, { method: "POST", body: { studentId: student._id, reason } }), "Offer sent to the student")
            .then((r) => { if (r) { onClose(); onSent(); } })}>Send offer</Button>
      </>}>
      <ErrorBox error={action.error} />
      <Field label="Message to the student (optional)" hint="The student can read this.">
        <textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Your last two terms were hard. Let's meet and plan the next one together." />
      </Field>
    </Modal>
  );
}

function AssignAdvisor({ ctx, student, current, advisors, onSaved }) {
  const [choice, setChoice] = useState("");
  const action = useAction(ctx);
  const available = advisors.filter(advisor => advisor.id !== current?.id);
  const maxLoad = Math.max(1, ...advisors.map(advisor => advisor.openCases));
  return (
    <section className="bot-assignment-card">
      <h2>{current ? "Change advisor" : "Assign an advisor"}</h2>
      <p className="bot-fine">Select an advisor based on their current workload.</p>
      <ErrorBox error={action.error} />
      {available.length ? <div className="bot-advisor-options" role="radiogroup" aria-label="Available advisors">
        {available.map(advisor => <label key={advisor.id} className="bot-advisor-option" data-selected={choice === advisor.id}>
          <Radio name="back-on-track-advisor" checked={choice === advisor.id} value={advisor.id}
            disabled={action.busy} onChange={event => setChoice(event.target.value)} slotProps={{ input: { "aria-label": advisor.fullName } }} />
          <div><strong>{advisor.fullName}</strong><small>{advisor.openCases} active {advisor.openCases === 1 ? "case" : "cases"}</small>
            <div className="bot-bar" aria-hidden="true"><span style={{ width: `${advisor.openCases / maxLoad * 100}%` }} /></div>
          </div>
        </label>)}
      </div> : <p className="bot-fine">No other active advisors are available.</p>}
      <Button fullWidth variant="contained" loading={action.busy} disabled={!choice}
        onClick={() => action.run(() => ctx.api(`${API}/students/${student._id}/advisor`, { method: "PUT", body: { advisorId: choice } }), "Back on Track advisor saved")
          .then(result => { if (result) { setChoice(""); onSaved(); } })}>
        {current ? "Change advisor" : "Assign advisor"}
      </Button>
    </section>
  );
}

// ------------------------------------------------------------------ Coordinator / Administrator page (UC-3, 4, 15)

export function BackOnTrackManagement({ ctx, studentsResource }) {
  const admin = ctx.role === "administrator";
  const [tab, setTab] = useState("overview");
  const [runs, setRuns] = useState(0);
  return (
    <>
      {tab === "assignments"
        ? <Heading title="Student assignments" description="Manage advisor assignments for active Back on Track cases." />
        : <Heading title="Back on Track" description="Advisor support for struggling students: the AI monitor, advisors' case loads, the support catalog and anonymous statistics." />}
      <DemoNotice ctx={ctx} />
      {!ctx.demo && (
        <>
          <Tabs label="Back on Track sections" value={tab} onChange={setTab} tabs={[
            ["overview", "Overview"], ["monitor", "Academic monitoring"], ["advisors", "Advisors"], ["catalog", "Support catalog"],
            ...(admin ? [["assignments", "Student assignments"]] : []),
          ]} />
          <div className="bot-tab-body">
            {tab === "overview" && <Statistics ctx={ctx} refresh={runs} />}
            {tab === "monitor" && <RunMonitor ctx={ctx} onRun={() => setRuns((n) => n + 1)} />}
            {tab === "advisors" && <AdvisorLoads ctx={ctx} />}
            {tab === "catalog" && <Catalog ctx={ctx} editable={admin} />}
            {admin && tab === "assignments" && <StudentAssignments ctx={ctx} resource={studentsResource} />}
          </div>
        </>
      )}
    </>
  );
}

function StudentAssignments({ ctx, resource }) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState("all");
  const assignments = useResource(async signal => {
    const [cases, advisors] = await Promise.all([
      ctx.api(`${API}/assignments`, { signal }), ctx.api(`${API}/advisors`, { signal })
    ]);
    return { cases: cases.assignments, advisors: advisors.advisors };
  }, [ctx.api]);
  const byStudent = new Map((assignments.data?.cases || []).map(row => [row.student, row]));
  const students = (resource.data?.students || []).filter(row => byStudent.has(row._id));
  const statusOf = row => byStudent.get(row._id).advisor ? "assigned" : "unassigned";
  const labels = { all: "Active cases", unassigned: "Unassigned", assigned: "Assigned" };
  const query = search.trim().toLowerCase();
  const shown = students.filter(row => (filter === "all" || filter === statusOf(row)) &&
    [row.user?.fullName, row.studentId, row.user?.email].some(value => String(value || "").toLowerCase().includes(query)));
  const student = shown.find(row => row._id === selected) || shown[0];
  const name = student?.user?.fullName || student?.studentId;
  const currentCase = student && byStudent.get(student._id);
  const error = resource.error || assignments.error;
  if (error) return <ErrorBox error={error} />;
  if (resource.loading || assignments.loading) return <Loading />;
  return <>
    <div className="bot-assignment-filters" role="group" aria-label="Filter students by assignment status">
      {["all", "unassigned", "assigned"].map(value => <button type="button" key={value} aria-pressed={filter === value}
        onClick={() => setFilter(value)}>
        <strong>{value === "all" ? students.length : students.filter(row => statusOf(row) === value).length}</strong>
        <span>{labels[value]}</span>
      </button>)}
    </div>
    <div className="bot-assignments">
      <section className="bot-assignment-directory" aria-label="Students">
        <h2>Students</h2>
        <Field label="Search students"><input type="search" placeholder="Search name or ID" value={search}
          onChange={event => setSearch(event.target.value)} /></Field>
        <p className="bot-fine">{labels[filter]}</p>
        {shown.length ? <ul className="bot-assignment-students">
          {shown.map(row => <li key={row._id}>
            <Button className="bot-assignment-student" aria-label={`Select ${row.user?.fullName || row.studentId}`}
              aria-pressed={row._id === student?._id} onClick={() => setSelected(row._id)}>
              <strong>{row.user?.fullName || row.studentId}</strong>
              <small>{[row.studentId, row.major].filter(Boolean).join(" · ")}</small>
              <small className="bot-assignment-status" data-status={statusOf(row)}>{labels[statusOf(row)]}</small>
            </Button>
          </li>)}
        </ul> : <Empty title={students.length ? "No matching students" : "No active cases"} />}
      </section>
      <section aria-label="Selected student assignment" className="bot-assignment-detail">
        {student ? <>
          <div className="bot-assignment-card">
            <header className="bot-assignment-profile">
              <Avatar>{name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase()}</Avatar>
              <div><h2>{name}</h2><p>{[student.studentId, student.major].filter(Boolean).join(" · ")}</p></div>
            </header>
            <dl><div><dt>Back on Track status</dt><dd>{currentCase ? "Active case" : "No active case"}</dd></div>
              <div><dt>Current advisor</dt><dd className={!currentCase?.advisor ? "bot-unassigned" : undefined}>{currentCase?.advisor?.fullName || "Not assigned"}</dd></div></dl>
          </div>
          <AssignAdvisor key={student._id} ctx={ctx} student={student} current={currentCase?.advisor}
            advisors={assignments.data?.advisors || []} onSaved={assignments.reload} />
          <p className="bot-fine">Private assessments, meeting notes and study plans are restricted to authorized users.</p>
        </> : <div className="bot-assignment-card"><Empty title="Select a student">Choose a student to view or change their advisor.</Empty></div>}
      </section>
    </div>
  </>;
}

const STEP_TEXT = {
  starting: "Starting…",
  checking: "Checking grades",
  writing: "Preparing email",
  sending: "Sending email",
  done: "Finishing…",
};

function RunMonitor({ ctx, onRun }) {
  const action = useAction(ctx);
  const [status, setStatus] = useState(null);
  const [history, setHistory] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const [preview, setPreview] = useState(null);
  const onRunRef = React.useRef(onRun);
  onRunRef.current = onRun;
  const running = Boolean(status?.running);

  // Pick up a run that is already going (for example after a page reload).
  useEffect(() => {
    const controller = new AbortController();
    ctx.api(`${API}/monitoring/status`, { signal: controller.signal }).then(r => {
      setStatus(r.status);
      setHistory(r.history || []);
      setLoadError(null);
    }).catch(error => { if (!controller.signal.aborted) setLoadError(error); });
    return () => controller.abort();
  }, [ctx.api]);

  // While a run is going, check its progress every 2 seconds.
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(async () => {
      try {
        const r = await ctx.api(`${API}/monitoring/status`);
        setStatus(r.status);
        setHistory(r.history || []);
        if (!r.status.running) {
          ctx.notify(r.status.error ? `Monitoring failed: ${r.status.error}` : "Monitoring completed");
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
    <>
      <Panel title="Academic monitoring">
        <p>Preview a run after grades are released. It checks active students for three signals:</p>
        <ul className="bot-rules">
          <li>fell 15% and 0.3 grade points below their own average last term,</li>
          <li>failed a course last term, or</li>
          <li>has a cumulative GPA of 3.30 or worse (close to the 3.70 probation line).</li>
        </ul>
        <p>Eligible students can receive one offer per term. Open cases can trigger an advisor alert. Emails use Gemini when available and a built-in template otherwise.</p>
        <ErrorBox error={loadError || (!preview && action.error)} />
        <div className="bot-actions">
          <Button variant="contained" size="large" loading={action.busy} disabled={running}
            onClick={() => action.run(() => ctx.api(`${API}/monitoring/preview`, { method: "POST", timeoutMs: 120000 })).then(r => r && setPreview(r.preview))}>
            {running ? "Monitoring is running…" : "Preview monitoring"}
          </Button>
        </div>
        {running && progress && (
          <div className="bot-run" role="status" aria-live="polite">
            <ProgressBar value={progress.checked || 0} total={progress.total || 1} label="Students checked" />
            <p>
              Checked {progress.checked || 0} of {progress.total || "…"} students
              {progress.step && progress.step !== "checking" ? ` · ${STEP_TEXT[progress.step] || progress.step}` : ""}
            </p>
            <p className="bot-fine">You can leave this page; the check keeps running on the server.</p>
          </div>
        )}
        {!running && status?.error && <Notice kind="error">The last run failed: {status.error}</Notice>}
      </Panel>
      {preview && <Modal title="Confirm Back on Track outreach" onClose={() => setPreview(null)} busy={action.busy} actions={<>
        <Button disabled={action.busy} onClick={() => setPreview(null)}>Cancel</Button>
        <Button variant="contained" loading={action.busy} onClick={() => action.run(() => ctx.api(`${API}/monitoring/run`, {
          method: "POST", body: { previewId: preview.id, confirmed: true }
        })).then(r => {
          if (r) { setStatus(r.status); setPreview(null); }
        })}>Confirm and run</Button>
      </>}>
        <ErrorBox error={action.error} />
        <p>Checked {preview.checked} active students and flagged {preview.flagged}.</p>
        <ul className="bot-rules">
          <li>Up to {preview.offers} new support offers</li>
          <li>Up to {preview.emails} warning emails</li>
          <li>Up to {preview.advisorAlerts} advisor alerts</li>
        </ul>
        <p>The run rechecks eligibility before sending. This preview expires at {dayTime(preview.expiresAt)} (Cairo time).</p>
      </Modal>}
      {!running && summary && (
        <Panel title="Last run" action={<span className="bot-count">{date(status.finishedAt)}{status.startedBy ? ` · ${status.startedBy}` : ""}</span>}>
          <div className="metrics">
            {[
              ["Previewed candidates checked", summary.checked],
              ["Flagged", summary.flagged],
              ["New offers", summary.offersCreated],
              ["Advisors alerted", summary.advisorsAlerted ?? 0],
            ].map(([label, value]) => <div className="metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}
          </div>
          <p>{summary.emailsSent} emails sent ({summary.writtenByGemini} written by Gemini), {summary.emailsFailed} failed · {summary.skipped} skipped.</p>
        </Panel>
      )}
      <Panel title="Run history">
        <Table label="Monitoring run history" rowKey="id" rows={history} empty="No monitoring runs yet." columns={[
          { label: "Started", render: run => dayTime(run.startedAt) },
          { label: "Started by", key: "startedBy" },
          { label: "Status", render: run => <Badge>{pretty(run.status)}</Badge> },
          { label: "Offers created", render: run => run.summary?.offersCreated ?? "—" },
          { label: "Emails sent", render: run => run.summary?.emailsSent ?? "—" },
          { label: "Emails failed", render: run => run.summary?.emailsFailed ?? "—" },
        ]} />
      </Panel>
    </>
  );
}

function Statistics({ ctx, refresh }) {
  const stats = useResource((signal) => ctx.api(`${API}/statistics`, { signal }), [ctx.api, refresh]);
  const s = stats.data?.statistics;
  const topics = s ? Object.entries(s.checkInCategories) : [];
  return (
    <>
      <ErrorBox error={stats.error} />
      {stats.loading ? <Loading /> : s && (
        <>
          <div className="metrics bot-management-metrics">
            {[
              ["Monitored offers created", s.monitoredOffersCreated],
              ["Warning emails sent", s.warningEmailsSent],
              ["Advisor offers", s.advisorReferrals],
              ["Offers accepted", s.offersAccepted],
              ["Open cases now", s.openCases],
              ["Meetings held", s.meetingsHeld],
              ["All advising reasons cleared", s.advisingReasonsCleared],
            ].map(([label, value]) => <div className="metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}
          </div>
          <Panel title="Study difficulties reported in check-ins">
            <dl className="bot-check-in-counts">
              {topics.map(([key, value]) => (
                <div key={key}>
                  <dt>{CHECK_IN_LABELS[key] || pretty(key)}</dt>
                  <dd>{value === "fewer than 3" ? "Fewer than 3" : value}</dd>
                </div>
              ))}
            </dl>
            <p className="bot-fine">Counts of one or two are hidden for privacy.</p>
          </Panel>
        </>
      )}
    </>
  );
}

function AdvisorLoads({ ctx }) {
  const list = useResource((signal) => ctx.api(`${API}/advisors`, { signal }), [ctx.api]);
  return (
    <Panel title="Advisors' Back on Track cases">
      <p>An advising student's case goes to their own advisor. Everyone else goes to the active advisor with the fewest open cases.{ctx.role === "administrator" ? " To move a case, use Student assignments." : ""}</p>
      <ErrorBox error={list.error} />
      {list.data?.waitingForAdvisor > 0 && <Notice kind="warning">{list.data.waitingForAdvisor} student(s) are waiting for an advisor. An administrator can assign one from Student assignments.</Notice>}
      {list.loading ? <Loading /> : (
        <Table label="Advisors" rowKey="id" paginate={false} rows={list.data?.advisors || []} empty="No active advisors in the advising system." columns={[
          { label: "Advisor", render: (a) => <><b>{a.fullName}</b><small>{a.email}</small></> },
          { label: "Open cases", key: "openCases" },
        ]} />
      )}
    </Panel>
  );
}

function Catalog({ ctx, editable }) {
  const list = useResource((signal) => ctx.api(`${API}/resources${editable ? "?all=true" : ""}`, { signal }), [ctx.api, editable]);
  const [form, setForm] = useState({ name: "", type: "", schedule: "", location: "" });
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(null);
  const action = useAction(ctx);
  return (
    <Panel title="Support catalog" action={editable && !adding ? <Button variant="contained" onClick={() => setAdding(true)}>Add support</Button> : null}>
      <p>Real help the university offers. Advisors add these to students' plans.</p>
      <ErrorBox error={list.error} />
      {list.loading ? <Loading /> : (
        <Table label="Support catalog" rowKey="id" rows={list.data?.resources || []} empty="The catalog is empty." columns={[
          { label: "Support", render: (r) => <><b>{r.name}</b><small>{RESOURCE_TYPES[r.type] || r.type}</small></> },
          { label: "When", key: "schedule" },
          { label: "Where", key: "location" },
          { label: "Status", render: (r) => <Badge>{r.isActive ? "Active" : "No longer offered"}</Badge> },
          ...(editable ? [{ label: "", render: (r) => (r.isActive ? <Button size="small" color="error" onClick={() => setRemoving(r)}>Remove</Button> : null) }] : []),
        ]} />
      )}
      {adding && (
        <Modal title="Add support" onClose={() => setAdding(false)} busy={action.busy}
          actions={<>
            <Button disabled={action.busy} onClick={() => setAdding(false)}>Cancel</Button>
            <Button type="submit" form="bot-resource-form" variant="contained" loading={action.busy}>Add</Button>
          </>}>
          <ErrorBox error={action.error} />
          <form id="bot-resource-form" className="bot-modal-form" onSubmit={(event) => {
            event.preventDefault();
            action.run(() => ctx.api(`${API}/resources`, { method: "POST", body: form }), "Support added to the catalog")
              .then((r) => { if (r) { setForm({ name: "", type: "", schedule: "", location: "" }); setAdding(false); list.reload(); } });
          }}>
            <Field label="Name"><input required value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="English academic support" /></Field>
            <Select label="Type" required value={form.type} onChange={(type) => setForm({ ...form, type })} empty="Choose a type"
              options={Object.entries(RESOURCE_TYPES).map(([value, label]) => ({ value, label }))} />
            <Field label="When"><input required value={form.schedule} maxLength={120} onChange={(e) => setForm({ ...form, schedule: e.target.value })} placeholder="Sunday 2:00 PM" /></Field>
            <Field label="Where"><input required value={form.location} maxLength={120} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="C7.201" /></Field>
          </form>
        </Modal>
      )}
      {removing && <Confirm title={`Remove ${removing.name}?`} text="It stays in existing plans marked “No longer offered”, and advisors can't add it to new plans."
        confirmLabel="Remove" onClose={() => setRemoving(null)}
        onConfirm={async () => { await ctx.api(`${API}/resources/${removing.id}`, { method: "DELETE" }); ctx.notify("Removed from the catalog"); list.reload(); }} />}
    </Panel>
  );
}
