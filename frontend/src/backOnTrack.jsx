// Back on Track (Sprint 3 extra feature): advisor support for struggling students.
// Pages for students, advisors, coordinators and administrators.
// Private data (check-in, meeting notes, root causes, plan) is only ever requested
// by the student and their Back on Track advisor; the backend enforces the same rule.
// Meetings are booked through the shared Advising appointments page.

import { Button, Chip, ToggleButton, ToggleButtonGroup } from "@mui/material";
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
const SOURCE_LABELS = { ai_warning: "AI monitor", advisor_referral: "Advisor offer", admin_assignment: "Assigned by admin" };

const dayTime = (value) => value
  ? new Date(value).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
  : "—";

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
  return (
    <>
      <Heading title="Back on Track" description="Free one-to-one support from an academic advisor, a study plan made for you, and a clear path back to good standing." />
      <DemoNotice ctx={ctx} />
      <ErrorBox error={overview.error} />
      {overview.loading && <Loading />}
      {data && (
        <div className="bot-student">
          {data.offer && <OfferBanner ctx={ctx} offer={data.offer} onDone={overview.reload} />}
          {!data.offer && !data.supportCase && <HowItWorks />}
          {open && <Journey ctx={ctx} data={data} />}
          {data.supportCase?.status === "closed" && (
            <Notice kind="success">
              Your Back on Track case is closed ({CLOSE_REASONS.find((r) => r.value === data.supportCase.closeReason)?.label || "finished"}).
              Your plan stays here for you. If things get hard again, you can be offered support again.
            </Notice>
          )}
          {(open || data.path) && (
            <div className="bot-layout">
              <div className="bot-main">
                {open && <CheckIn ctx={ctx} supportCase={data.supportCase} categories={data.checkInCategories} onSaved={overview.reload} />}
                {data.supportCase && <StudentPlan ctx={ctx} plan={data.plan} editable={open} onChange={overview.reload} />}
                {data.path && <PathTracker path={data.path} />}
              </div>
              {open && <AdvisorCard ctx={ctx} data={data} />}
            </div>
          )}
          {!open && !data.path && data.supportCase && <StudentPlan ctx={ctx} plan={data.plan} editable={false} onChange={overview.reload} />}
        </div>
      )}
    </>
  );
}

function HowItWorks() {
  return (
    <section className="bot-hero">
      <h2>You don't have a Back on Track case</h2>
      <p>If your results start slipping, or your advisor thinks extra support could help, you will get an offer here and by email.</p>
      <Steps label="How Back on Track works" steps={[
        { title: "Accept the offer", detail: "It is free and optional.", state: "upcoming" },
        { title: "Tell your advisor what is hard", detail: "A short private check-in.", state: "upcoming" },
        { title: "Meet your advisor", detail: "Book from Advising appointments.", state: "upcoming" },
        { title: "Follow your plan", detail: "Tutoring, workshops and goals picked for you.", state: "upcoming" },
      ]} />
    </section>
  );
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
        <Button size="large" disabled={action.busy} onClick={() => respond(fromAdvisor ? "decline" : "dismiss", "Offer dismissed")}>Not now</Button>
      </div>
    </section>
  );
}

function Journey({ ctx, data }) {
  const { supportCase, nextMeeting, meetingsHeld, plan } = data;
  const checkedIn = Boolean(supportCase.checkIn?.updatedAt);
  const planDone = plan.length > 0 && plan.every((item) => item.status === "done");
  // The check-in is optional once the student has met their advisor.
  const states = [true, checkedIn || meetingsHeld > 0, meetingsHeld > 0, planDone];
  const current = states.indexOf(false);
  const state = (index) => (index === 1 && !checkedIn && states[1] ? "skipped" : states[index] ? "done" : index === current ? "current" : "upcoming");
  const next = [
    null,
    { text: "Tell your advisor what makes studying hard right now. It takes a minute.", button: "Fill in the check-in", target: "bot-check-in" },
    nextMeeting
      ? { text: `Your meeting with ${supportCase.advisor?.name || "your advisor"} is on ${dayTime(nextMeeting.start)}${nextMeeting.location ? ` in ${nextMeeting.location}` : ""}.` }
      : { text: "Book a meeting with your advisor from Advising appointments.", button: "Book a meeting", page: "appointments" },
    { text: plan.length ? "Work through your plan and mark each step as you go." : "Your advisor will add steps to your plan after your meeting.", target: plan.length ? "bot-plan" : null, button: plan.length ? "Go to my plan" : null },
  ][current] || { text: "You have finished every step. Keep it up!" };
  return (
    <section className="bot-hero" aria-labelledby="bot-journey-title">
      <span className="bot-eyebrow">Your Back on Track journey</span>
      <h2 id="bot-journey-title">{current === -1 ? "Every step is done" : `Next: ${["", "Check in", "Meet your advisor", "Follow your plan"][current]}`}</h2>
      <Steps label="Your Back on Track steps" steps={[
        { title: "Accepted support", detail: supportCase.openedAt ? date(supportCase.openedAt) : null, state: state(0) },
        { title: "Check in", detail: checkedIn ? "Shared with your advisor" : meetingsHeld ? "Optional, you can still fill it in" : "Private, takes a minute", state: state(1) },
        { title: "Meet your advisor", detail: meetingsHeld ? `${meetingsHeld} meeting${meetingsHeld > 1 ? "s" : ""} so far` : nextMeeting ? dayTime(nextMeeting.start) : "Not booked yet", state: state(2) },
        { title: "Follow your plan", detail: plan.length ? `${plan.filter((i) => i.status === "done").length} of ${plan.length} done` : "Coming after your meeting", state: state(3) },
      ]} />
      <div className="bot-next">
        <p>{next.text}</p>
        {next.button && (
          <Button variant="contained" onClick={() => {
            if (next.page) ctx.go?.(next.page);
            else document.getElementById(next.target)?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}>{next.button}</Button>
        )}
      </div>
    </section>
  );
}

function AdvisorCard({ ctx, data }) {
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
          <Button fullWidth variant={nextMeeting ? "outlined" : "contained"} onClick={() => ctx.go?.("appointments")}>
            {nextMeeting ? "See my appointments" : "Book a meeting"}
          </Button>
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
    <Panel title={staff ? "Path back to normal status" : "My path back to normal status"}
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
  if (!c.meetingsHeld) return c.nextMeeting
    ? { label: `Meeting ${dayTime(c.nextMeeting.start)}`, tone: "info" }
    : { label: "Waiting for the student to book", tone: "wait" };
  if (!c.hasRootCause) return { label: "Record the root cause", tone: "todo" };
  if (!c.planItems) return { label: "Build the plan", tone: "todo" };
  return c.nextMeeting ? { label: `Follow-up ${dayTime(c.nextMeeting.start)}`, tone: "info" } : { label: "Follow the plan", tone: "info" };
}

export function BackOnTrackCases({ ctx }) {
  const [selected, setSelected] = useState(null);
  const [tab, setTab] = useState("open");
  const cases = useResource((signal) => (ctx.demo ? Promise.resolve({ cases: [] }) : ctx.api(`${API}/advisor/cases`, { signal })), [ctx.api, ctx.demo]);
  if (selected) return <CaseDetail ctx={ctx} caseId={selected} onBack={() => { setSelected(null); cases.reload(); }} />;
  const list = cases.data?.cases || [];
  const open = list.filter((c) => c.status === "open");
  const closed = list.filter((c) => c.status !== "open");
  const shown = tab === "open" ? open : closed;
  return (
    <>
      <Heading title="Back on Track" description="Students you are supporting. Meet them through Advising appointments, record what is getting in the way, and build a plan together."
        action={<Button variant="outlined" onClick={() => ctx.go?.("appointments")}>Office hours and meetings</Button>} />
      <DemoNotice ctx={ctx} />
      <ErrorBox error={cases.error} />
      {cases.loading ? <Loading /> : !cases.error && (
        <>
          <div className="metrics">
            {[
              ["Open cases", open.length],
              ["Meetings booked", open.filter((c) => c.nextMeeting).length],
              ["Waiting to book", open.filter((c) => !c.meetingsHeld && !c.nextMeeting).length],
              ["Need a plan", open.filter((c) => c.meetingsHeld && !c.planItems).length],
            ].map(([label, value]) => <div className="metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}
          </div>
          <Tabs label="Case lists" value={tab} onChange={setTab} tabs={[["open", `Open (${open.length})`], ["closed", `Closed (${closed.length})`]]} />
          <Table label={tab === "open" ? "Open Back on Track cases" : "Closed Back on Track cases"} rowKey="id" rows={shown}
            onOpenRow={(row) => setSelected(row.id)}
            empty={tab === "open" ? "No open cases. Students appear here when they accept Back on Track support." : "No closed cases yet."}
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
  const [form, setForm] = useState({ resourceId: "", title: "", goal: "" });
  const [removing, setRemoving] = useState(null);
  const action = useAction(ctx);
  const done = d.plan.filter((item) => item.status === "done").length;
  return (
    <>
      <Panel title="Plan" action={d.plan.length ? <span className="bot-count">{done} of {d.plan.length} done</span> : null}>
        {d.plan.length ? (
          <>
            <ProgressBar value={done} total={d.plan.length} label="Plan steps done" />
            <ul className="bot-plan">
              {d.plan.map((item) => (
                <li key={item.id} className={item.status === "done" ? "is-done" : ""}>
                  <div className="bot-plan-text">
                    <strong>{item.title}</strong>
                    {(item.schedule || item.location) && <span>{[item.schedule, item.location].filter(Boolean).join(" · ")}</span>}
                    {item.goal && <span className="bot-goal">Goal: {item.goal}</span>}
                    {item.noLongerOffered && <Badge>No longer offered</Badge>}
                  </div>
                  <div className="bot-actions">
                    <PlanStatus status={item.status} />
                    {open && <Button size="small" color="error" onClick={() => setRemoving(item)}>Remove</Button>}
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
            const body = mode === "catalog" ? { resourceId: form.resourceId, goal: form.goal } : { title: form.title, goal: form.goal };
            action.run(() => ctx.api(`${API}/advisor/cases/${d.case.id}/plan`, { method: "POST", body }), "Added to the plan")
              .then((r) => { if (r) { setForm({ resourceId: "", title: "", goal: "" }); onChange(); } });
          }}>
            {mode === "catalog" ? (
              <Select label="Support" required value={form.resourceId} onChange={(resourceId) => setForm({ ...form, resourceId })}
                empty={resources.loading ? "Loading…" : "Choose support"}
                options={(resources.data?.resources || []).map((r) => ({ value: r.id, label: `${r.name} · ${RESOURCE_TYPES[r.type] || r.type} · ${r.schedule}` }))} />
            ) : (
              <Field label="Step"><input required maxLength={160} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Revise MATH203 every week" /></Field>
            )}
            <Field label="Goal (optional)"><input maxLength={300} value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} placeholder="Attend every week until the midterm" /></Field>
            <Button type="submit" variant="contained" loading={action.busy}>Add to plan</Button>
          </form>
        </Panel>
      )}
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
          <div className="bot-actions">
            {mine && s.canRefer && <Button variant="contained" onClick={() => setOffering(true)}>Offer Back on Track support</Button>}
            {s.supportCase?.isMine && <Button variant="outlined" onClick={() => ctx.go?.("back-on-track-cases")}>Open in my cases</Button>}
            {mine && s.transfer && !s.transfer.cleared && (
              <Button variant="outlined" loading={action.busy}
                onClick={() => action.run(() => ctx.api(`${API}/students/${student._id}/clear-transfer`, { method: "POST" }), "Transfer reason cleared").then((r) => r && status.reload())}>
                Mark transfer as cleared
              </Button>
            )}
          </div>
          {mine && s.transfer && !s.transfer.cleared && <p className="bot-fine">Clear the transfer reason once the student's previous courses are matched to GUC courses.</p>}
          <p className="bot-fine">Check-in answers, meeting notes, the assessment and the plan are private to the student and their Back on Track advisor.</p>
          {ctx.role === "administrator" && <AssignAdvisor ctx={ctx} student={student} current={s.supportCase} onSaved={status.reload} />}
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

function AssignAdvisor({ ctx, student, current, onSaved }) {
  const advisors = useResource((signal) => ctx.api(`${API}/advisors`, { signal }), [ctx.api]);
  const [choice, setChoice] = useState("");
  const action = useAction(ctx);
  return (
    <Panel title={current ? "Change Back on Track advisor" : "Assign a Back on Track advisor"}>
      <ErrorBox error={action.error || advisors.error} />
      {!current && <p className="bot-fine">This opens a Back on Track case for the student.</p>}
      <div className="bot-form">
        <Select label="Advisor" value={choice} onChange={setChoice} empty="Choose an advisor"
          options={(advisors.data?.advisors || []).filter((a) => a.id !== current?.advisor?.id).map((a) => ({ value: a.id, label: `${a.fullName} · ${a.openCases} open case${a.openCases === 1 ? "" : "s"}` }))} />
        <Button variant="contained" loading={action.busy} disabled={!choice}
          onClick={() => action.run(() => ctx.api(`${API}/students/${student._id}/advisor`, { method: "PUT", body: { advisorId: choice } }), "Back on Track advisor saved")
            .then((r) => { if (r) { setChoice(""); advisors.reload(); onSaved(); } })}>Save</Button>
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------ Coordinator / Administrator page (UC-3, 4, 15)

export function BackOnTrackManagement({ ctx }) {
  const admin = ctx.role === "administrator";
  const [tab, setTab] = useState("overview");
  const [runs, setRuns] = useState(0);
  return (
    <>
      <Heading title="Back on Track" description="Advisor support for struggling students: the AI monitor, advisors' case loads, the support catalog and anonymous statistics." />
      <DemoNotice ctx={ctx} />
      {!ctx.demo && (
        <>
          <Tabs label="Back on Track sections" value={tab} onChange={setTab} tabs={[
            ["overview", "Overview"], ["monitor", "AI monitor"], ["advisors", "Advisors"], ["catalog", "Support catalog"],
          ]} />
          <div className="bot-tab-body">
            {tab === "overview" && <Statistics ctx={ctx} refresh={runs} />}
            {tab === "monitor" && <RunMonitor ctx={ctx} onRun={() => setRuns((n) => n + 1)} />}
            {tab === "advisors" && <AdvisorLoads ctx={ctx} />}
            {tab === "catalog" && <Catalog ctx={ctx} editable={admin} />}
          </div>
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
  useEffect(() => {
    ctx.api(`${API}/monitoring/status`).then((r) => setStatus(r.status)).catch(() => {});
  }, [ctx.api]);

  // While a run is going, check its progress every 2 seconds.
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(async () => {
      try {
        const r = await ctx.api(`${API}/monitoring/status`);
        setStatus(r.status);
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
      <Panel title="AI monitor">
        <p>Run this after grades are released. It checks every student and flags anyone who:</p>
        <ul className="bot-rules">
          <li>fell 15% and 0.3 grade points below their own average last term,</li>
          <li>failed a course last term, or</li>
          <li>has a cumulative GPA of 3.30 or worse (close to the 3.70 probation line).</li>
        </ul>
        <p>Each flagged student gets a personal email written by Gemini and an offer on their Back on Track page, at most once per term. If they already have a case, their advisor is told instead.</p>
        <ErrorBox error={action.error} />
        <div className="bot-actions">
          <Button variant="contained" size="large" loading={action.busy} disabled={running}
            onClick={() => action.run(() => ctx.api(`${API}/monitoring/run`, { method: "POST" })).then((r) => r && setStatus(r.status))}>
            {running ? "Monitoring is running…" : "Run the AI monitor now"}
          </Button>
        </div>
        {running && progress && (
          <div className="bot-run" role="status" aria-live="polite">
            <ProgressBar value={progress.checked || 0} total={progress.total || 1} label="Students checked" />
            <p>
              Checked {progress.checked || 0} of {progress.total || "…"} students
              {progress.step && progress.step !== "checking" ? ` · ${STEP_TEXT[progress.step] || progress.step}${progress.current && progress.step !== "done" ? ` ${progress.current}` : ""}` : ""}
            </p>
            <p className="bot-fine">You can leave this page; the check keeps running on the server.</p>
          </div>
        )}
        {!running && status?.error && <Notice kind="error">The last run failed: {status.error}</Notice>}
      </Panel>
      {!running && summary && (
        <Panel title="Last run" action={<span className="bot-count">{date(status.finishedAt)}{status.startedBy ? ` · ${status.startedBy}` : ""}</span>}>
          <div className="metrics">
            {[
              ["Students checked", summary.checked],
              ["Flagged", summary.flagged],
              ["New offers", summary.offersCreated],
              ["Advisors alerted", summary.advisorsAlerted ?? 0],
            ].map(([label, value]) => <div className="metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}
          </div>
          <p>{summary.emailsSent} emails sent ({summary.writtenByGemini} written by Gemini), {summary.emailsFailed} failed · {summary.skipped} skipped (already warned this term or an offer is waiting).</p>
        </Panel>
      )}
    </>
  );
}

function Statistics({ ctx, refresh }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const query = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to: `${to}T23:59:59` } : {}) }).toString();
  const stats = useResource((signal) => ctx.api(`${API}/statistics${query ? `?${query}` : ""}`, { signal }), [ctx.api, query, refresh]);
  const s = stats.data?.statistics;
  const topics = s ? Object.entries(s.checkInCategories) : [];
  const numeric = (value) => (typeof value === "number" ? value : 0);
  const max = Math.max(1, ...topics.map(([, value]) => numeric(value)));
  return (
    <>
      <div className="bot-form bot-dates">
        <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        {(from || to) && <Button onClick={() => { setFrom(""); setTo(""); }}>All time</Button>}
      </div>
      <ErrorBox error={stats.error} />
      {stats.loading ? <Loading /> : s && (
        <>
          <div className="metrics bot-metrics-6">
            {[
              ["AI warnings sent", s.aiWarningsSent],
              ["Advisor offers", s.advisorReferrals],
              ["Offers accepted", s.offersAccepted],
              ["Open cases now", s.openCases],
              ["Meetings held", s.meetingsHeld],
              ["Left advising status", s.leftAdvisingStatus],
            ].map(([label, value]) => <div className="metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}
          </div>
          <Panel title="What students say makes studying hard" action={<span className="bot-count">From private check-ins, counts only</span>}>
            <ul className="bot-bars">
              {topics.map(([key, value]) => (
                <li key={key}>
                  <span>{CHECK_IN_LABELS[key] || pretty(key)}</span>
                  <div className="bot-bar"><span style={{ width: `${(numeric(value) / max) * 100}%` }} /></div>
                  <strong>{value}</strong>
                </li>
              ))}
            </ul>
          </Panel>
          <p className="bot-fine">Numbers from 1 to 2 show as “fewer than 3” so no student can be identified.</p>
        </>
      )}
    </>
  );
}

function AdvisorLoads({ ctx }) {
  const list = useResource((signal) => ctx.api(`${API}/advisors`, { signal }), [ctx.api]);
  return (
    <Panel title="Advisors' Back on Track cases">
      <p>An advising student's case goes to their own advisor. Everyone else goes to the active advisor with the fewest open cases.{ctx.role === "administrator" ? " To move a case, open the student and use their Back on Track tab." : ""}</p>
      <ErrorBox error={list.error} />
      {list.data?.waitingForAdvisor > 0 && <Notice kind="warning">{list.data.waitingForAdvisor} student(s) accepted support but have no advisor yet. An administrator can assign one from the student's Back on Track tab.</Notice>}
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
