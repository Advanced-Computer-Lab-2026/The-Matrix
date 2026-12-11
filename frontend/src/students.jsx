import { Button, Chip, Stack } from "@mui/material";
import React, { useEffect, useRef, useState } from "react";
import {
  FilterBar,
  BackButton,
  DetailScreen,
  useDetailSelection,
  Badge,
  Empty,
  ErrorBox,
  Field,
  Loading,
  Modal,
  Notice,
  Panel,
  Select,
  Table,
  Confirm,
  date,
  idOf,
  pretty,
  useResource,
} from "./components.jsx";
import { PageTitle, AcademicHistory, Wallet } from "./App.jsx";
import { BachelorProject } from "./BachelorProject.jsx";
import { AdvisingSummary } from "./AdvisingSummary.jsx";
import { saveBlob } from "./api.js";
import { AdvisingDraft } from "./advising.jsx";
import { ExtraHoursRequests } from "./extraHours.jsx";
import { SlotChangeRequests } from "./slotChanges.jsx";
import { ScheduleActivityHistory } from "./scheduleActivity.jsx";
import { TEACHING_DAYS, teachingPeriodFor } from "./scheduleDays.js";
import { ScheduleGrid } from "./ScheduleGrid.jsx";
import { CalendarSyncAction } from "./calendarSync.jsx";
import { StudentSupportTab } from "./backOnTrack.jsx";
export const DAYS = TEACHING_DAYS;
export function termsFrom(offerings) {
  return [
    ...new Map(
      offerings.filter((o) => o.term?._id).map((o) => [o.term._id, o.term]),
    ).values(),
  ];
}
export function useTerms(ctx) {
  const resource = useResource(
    (signal) =>
      ctx.demo
        ? Promise.resolve({ terms: ctx.demo.db.terms })
        : ctx.api("/terms", { signal }),
    [ctx.api, ctx.demo],
  );
  return {
    ...resource,
    terms: ctx.demo
      ? ctx.demo.db.terms
      : resource.data?.terms || termsFrom(resource.data?.offerings || []),
  };
}
const workflow = [
  "Schedule Assigned",
  "Swap Request Open",
  "Swap Completed",
  "Swap Withdrawn",
  "Swap Expired",
  "Not Started",
  "Draft",
  "Ready for Student Review",
  "Change Request Pending",
  "Pending Approval",
  "Awaiting Payment Choice",
  "Deferred to Next Installment",
  "Ready to Process",
  "Processed",
  "Reopened",
];

export function Students({
  ctx,
  resource,
  onSelect,
  advisingOnly = false,
  title,
  description,
}) {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({});
  const update = (key, value) => setFilters(current => ({ ...current, [key]: value }));
  const clearFilters = () => {
    setSearch("");
    setFilters({});
  };
  const pendingResource = useResource(
    (signal) =>
      filters.pendingRequestType
        ? ctx.api(
            `/students?pendingRequestType=${encodeURIComponent(filters.pendingRequestType)}`,
            { signal, timeoutMs: 60000 },
          )
        : Promise.resolve({ students: ctx.students }),
    [ctx.api, filters.pendingRequestType, ctx.students],
  );
  const source =
    ctx.role === "advisor" || advisingOnly
      ? (pendingResource.data?.students || []).filter(
          (s) => s.studentType === "advising",
        )
      : pendingResource.data?.students || ctx.students;
  const advisors = [
    ...new Map(
      source
        .filter((s) => s.assignedAdvisor?._id)
        .map((s) => [s.assignedAdvisor._id, s.assignedAdvisor]),
    ).values(),
  ];
  const filterLabels = {
    major: "Major", workflowStatus: "Workflow", studentType: "Type",
    assignedAdvisor: "Advisor", currentSemester: "Semester", academicStanding: "Standing",
    blockingStep: "Blocking step", enrollmentStatus: "Account",
    advisingReasons: "Advising reason", pendingRequestType: "Pending request",
  };
  const applied = Object.entries(filters).filter(([, value]) => Boolean(value));
  const extraCount = applied.filter(([key]) => key !== "major" && key !== "workflowStatus").length;
  const shown = source.filter((s) => {
    const text =
      `${s.studentId} ${s.user?.fullName} ${s.user?.email}`.toLowerCase();
    if (!text.includes(search.toLowerCase().trim())) return false;
    return Object.entries(filters).every(
      ([k, v]) =>
        !v ||
        k === "pendingRequestType" ||
        (k === "assignedAdvisor"
          ? idOf(s.assignedAdvisor) === v
          : k === "enrollmentStatus"
            ? s.user?.enrollmentStatus === v
            : k === "advisingReasons"
              ? s.advisingReasons?.includes(v)
              : String(s[k] ?? "") === v),
    );
  });
  return (
    <>
      <PageTitle
        title={ctx.role === "advisor" ? "Advising students" : "Students"}
        description="Search by name or student ID, then select a student to open their record."
      />
      <ErrorBox
        error={resource.error || pendingResource.error}
      />
      <FilterBar label="Student filters" activeCount={applied.length + Number(Boolean(search.trim()))}
        moreCount={extraCount} onClear={clearFilters} more={<>
          <Select
            label="Student type"
            value={filters.studentType || ""}
            onChange={(v) => update("studentType", v)}
            empty="All types"
            options={
              ctx.role === "advisor" || advisingOnly
                ? ["advising"]
                : ["normal", "advising"]
            }
          />
          <Select
            label="Assigned advisor"
            value={filters.assignedAdvisor || ""}
            onChange={(v) => update("assignedAdvisor", v)}
            empty="All advisors"
            options={advisors.map((a) => ({
              value: a._id,
              label:
                a.fullName +
                (a._id === ctx.user.id ? " (My assigned students)" : ""),
            }))}
          />
          <Select
            label="Semester"
            value={filters.currentSemester || ""}
            onChange={(v) => update("currentSemester", v)}
            empty="All semesters"
            options={Array.from({ length: 10 }, (_, i) => String(i + 1))}
          />
          <Select
            label="Academic standing"
            value={filters.academicStanding || ""}
            onChange={(v) => update("academicStanding", v)}
            empty="All standings"
            options={["Good Academic Standing", "Probation"]}
          />
          <Select
            label="Blocking step"
            value={filters.blockingStep || ""}
            onChange={(v) => update("blockingStep", v)}
            empty="All steps"
            options={[
              ...new Set(source.map((s) => s.blockingStep).filter(Boolean)),
            ]}
          />
          <Select
            label="Account status"
            value={filters.enrollmentStatus || ""}
            onChange={(v) => update("enrollmentStatus", v)}
            empty="All accounts"
            options={["active", "inactive"]}
          />
          {ctx.role === "advisor" && (
            <Select
              label="Advising reason"
              value={filters.advisingReasons || ""}
              onChange={(v) => update("advisingReasons", v)}
              empty="All reasons"
              options={[
                "probation",
                "more_than_two_failed_courses_in_a_season",
                "unattended_courses",
                "undeclared_major",
                "transfer",
              ]}
            />
          )}
          {ctx.role === "advisor" && (
            <Select
              label="Pending request type"
              value={filters.pendingRequestType || ""}
              onChange={(v) => update("pendingRequestType", v)}
              empty="All request types"
              options={[
                { value: "mandatory_removal", label: "Mandatory removal" },
                { value: "extra_hours", label: "Extra hours" },
                { value: "slot_change", label: "Slot change" },
                { value: "exit_exam", label: "Exit exam" },
              ]}
            />
          )}
        </>}>
        <Field label="Search students">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Student ID, name, or GUC email"
          />
        </Field>
        <Select
          label="Major"
          value={filters.major || ""}
          onChange={(v) => update("major", v)}
          empty="All majors"
          options={["CSEN", "DMET", "undeclared"]}
        />
        <Select
          label="Workflow status"
          value={filters.workflowStatus || ""}
          onChange={(v) => update("workflowStatus", v)}
          empty="All statuses"
          options={workflow}
        />
      </FilterBar>
      {(applied.length > 0 || search.trim()) && (
        <Stack direction="row" flexWrap="wrap" useFlexGap spacing={1} sx={{ mb: 2, alignItems: "center" }}
          role="group" aria-label="Applied filters">
          {search.trim() && <Chip size="small" label={"Search: " + search.trim()} onDelete={() => setSearch("")} />}
          {applied.map(([key, value]) => (
            <Chip key={key} size="small" label={filterLabels[key] + ": " + (key === "assignedAdvisor"
              ? advisors.find(advisor => advisor._id === value)?.fullName || "Selected advisor"
              : key === "pendingRequestType" && value === "mandatory_removal" ? "Mandatory removal" : pretty(value))}
              onDelete={() => update(key, "")} />
          ))}
        </Stack>
      )}

      {resource.loading || pendingResource.loading ? (
        <Loading />
      ) : resource.error || pendingResource.error ? null : (
        <Panel title={"Student directory · " + shown.length + (shown.length === 1 ? " student" : " students")}>
          <Table label="Student directory" onOpenRow={onSelect}
            rows={shown}
            columns={[
              {
                label: "Student",
                render: (s) => (
                  <div>
                    <button type="button" className="student-name-button" onClick={() => onSelect(s)}
                      aria-label={"View student " + (s.user?.fullName || s.studentId)}>
                      {s.studentId} - {s.user?.fullName || "Unnamed account"}
                    </button>
                    <small>
                      {s.user?.email}
                    </small>
                  </div>
                ),
              },
              {
                label: "Academic",
                render: (s) => (
                  <>
                    <b>
                      {s.major} · Semester {s.currentSemester}
                    </b>
                    <small>{pretty(s.studentType)} student</small>
                  </>
                ),
              },
              {
                label: "Advisor",
                render: (s) => s.assignedAdvisor?.fullName || "Not assigned",
              },
              {
                label: "Workflow",
                render: (s) => (
                  <>
                    <Badge>{s.workflowStatus}</Badge>
                    <small>{s.blockingStep || "No blocking step"}</small>
                  </>
                ),
              },
              {
                label: "Last update",
                render: (s) => date(s.workflowLastUpdated),
              },
              {
                label: "Account",
                render: (s) => (
                  <Badge>{s.user?.enrollmentStatus || "Unknown"}</Badge>
                ),
              },
            ]}
            empty="No students match these filters. Try clearing a filter or changing your search."
          />
        </Panel>
      )}
    </>
  );
}

export function StudentDetail({ student, ctx, onBack, initialTab }) {
  const [tab, setTab] = useState(initialTab || "details");
  const [confirm, setConfirm] = useState(false);
  const [current, setCurrent] = useState(student);
  const [advisor, setAdvisor] = useState(idOf(student.assignedAdvisor));
  const [advisorEmail, setAdvisorEmail] = useState("");
  const [advisingTerm, setAdvisingTerm] = useState("");
  const [workTerm, setWorkTerm] = useState("");
  const [term, setTerm] = useState("");
  const [group, setGroup] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const terms = useTerms(ctx);
  const details = useResource(
    (signal) => ctx.demo
      ? Promise.resolve({ student })
      : ctx.api(`/students/${student._id}${advisingTerm ? `?termId=${encodeURIComponent(advisingTerm)}` : ""}`, { signal }),
    [ctx.api, ctx.demo, student._id, advisingTerm],
  );
  useEffect(() => {
    if (details.data?.student) setCurrent(details.data.student);
  }, [details.data]);
  const tabs = [
    "details",
    "schedule",
    ...(student.studentType === "advising" && ["advisor", "coordinator"].includes(ctx.role)
      ? ["preferences", "mandatory", "draft", "extra-hours", "slot-changes", "history"]
      : []),
    ...(student.studentType === "advising" && ["coordinator", "administrator"].includes(ctx.role)
      ? ["schedule-activity"]
      : []),
    ...(student.studentType === "advising" && (ctx.role === "coordinator" ||
      (ctx.role === "advisor" && idOf(current.assignedAdvisor) === idOf(ctx.user)))
      ? ["bachelor project"] : []),
    // Sprint 3: Back on Track (referral status, recommendations, counselor assignment; never private data)
    ...(["advisor", "coordinator", "administrator"].includes(ctx.role) ? ["back on track"] : []),
  ];
  return (
    <section className="student-record">
      <BackButton onClick={onBack} aria-label="Back to student directory">
        Back to student directory
      </BackButton>
      <header className="page-heading student-record-heading">
        <div>
          <div className="student-record-identity">
            <h1>{current.user?.fullName || current.studentId}</h1>
            <Badge>{current.workflowStatus}</Badge>
          </div>
          <p>{current.studentId} · {current.major} · Semester {current.currentSemester}</p>
        </div>
      </header>
      <ErrorBox error={details.error} />
      {details.loading && <Loading />}
      <div className="tabs">
        {tabs.map((t) => (
          <button
            key={t}
            className={tab === t ? "active" : ""}
            onClick={() => setTab(t)}
          >
            {t.charAt(0).toUpperCase() + t.slice(1).replaceAll("-", " ")}
          </button>
        ))}
      </div>
      {tab === "details" && (
        <>
          <div className="student-overview-layout">
          <Panel title="Student details" className="student-profile-details">
            <div className="detail-grid">
              {[
                ["Full name", current.user?.fullName],
                ["Student ID", current.studentId],
                ["GUC email", current.user?.email],
                ["Student type", pretty(current.studentType)],
                ["Faculty", current.faculty],
                ["Major", current.major],
                ["Current semester", current.currentSemester],
                ["Academic standing", current.academicStanding],
                ["GPA", current.gpa],
                ["Completed credit hours", current.completedCreditHours],
                [
                  "Assigned advisor",
                  current.assignedAdvisor?.fullName || "Not assigned",
                ],
                ["Advisor email", current.assignedAdvisor?.email || "—"],
                ["Last update", date(current.workflowLastUpdated)],
                ["Account status", current.user?.enrollmentStatus],
              ].map(([l, v]) => (
                <div key={l}>
                  <small>{l}</small>
                  <b>{v ?? "—"}</b>
                </div>
              ))}
            </div>
          </Panel>
          {student.studentType === "advising" && ["advisor", "coordinator", "administrator"].includes(ctx.role) && <>
            <div className="advising-term-control">
              <Select label="Advising academic term" value={advisingTerm} onChange={setAdvisingTerm}
                empty="Current active term" disabled={terms.loading}
                options={terms.terms.map(term => ({ value: term._id, label: `${term.season} ${term.academicYear}` }))} />
            </div>
            <ErrorBox error={terms.error} />
            {!details.loading && !details.error && <AdvisingSummary student={details.data?.student || current} />}
          </>}
          </div>
          {ctx.role === "administrator" && (
            <Panel title="Account access">
              <p>
                Deactivation prevents login and preserves the student's records.
              </p>
              <button
                className={
                  current.user?.enrollmentStatus === "active" ? "danger" : ""
                }
                onClick={() => setConfirm(true)}
              >
                {current.user?.enrollmentStatus === "active"
                  ? "Deactivate account"
                  : "Activate account"}
              </button>
            </Panel>
          )}
          {ctx.role === "coordinator" && current.studentType === "advising" && (
            <Panel title="Assign an advisor">
              {ctx.demo ? (
                <Select
                  label="Advisor"
                  value={advisor}
                  onChange={setAdvisor}
                  options={(
                    ctx.demo.db.users.filter(
                      (u) => u.role === "advisor" && u.isInAdvisingSystem,
                    ) || []
                  ).map((u) => ({ value: u._id, label: u.fullName }))}
                />
              ) : (
                <Field label="Advisor GUC email">
                  <input
                    type="email"
                    required
                    value={advisorEmail}
                    onChange={(e) => setAdvisorEmail(e.target.value)}
                    placeholder="advisor@guc.edu.eg"
                  />
                </Field>
              )}
              <Button variant="contained" type="submit"

                disabled={busy || (ctx.demo ? !advisor : !advisorEmail)}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    if (ctx.demo) {
                      const a = ctx.demo.db.users.find((u) => u._id === advisor);
                      ctx.demo.db.students.find(
                        (s) => s._id === current._id,
                      ).assignedAdvisor = a;
                      setCurrent({ ...current, assignedAdvisor: a });
                    } else {
                      const result = await ctx.api(
                        `/students/${current._id}/advisor`,
                        {
                          method: "PATCH",
                          body: { advisorEmail },
                        },
                      );
                      setCurrent({
                        ...current,
                        assignedAdvisor: result.advisor || null,
                      });
                    }
                    ctx.reloadStudents();
                    ctx.notify("Advisor assignment updated.");
                  } catch (e) {
                    setError(e);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? "Saving…" : "Assign advisor"}
              </Button>
              <ErrorBox error={error} />
            </Panel>
          )}
          {ctx.role === "coordinator" && current.studentType === "normal" && (
            <Panel title="Assign standard schedule group">
              <ErrorBox error={terms.error} />
              <Notice>
                Only a published template matching the student’s term, major,
                semester, and group can be assigned.
              </Notice>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  setError(null);
                  try {
                    const result = await ctx.api(
                      `/students/${current._id}/standard-group`,
                      {
                        method: "PATCH",
                        body: {
                          term,
                          studyGroup: Number(group),
                          coordinatorId: ctx.user.id,
                        },
                      },
                    );
                    setCurrent({ ...current, ...result.student });
                    ctx.reloadStudents();
                    ctx.notify("Standard group assigned.");
                  } catch (e) {
                    setError(e);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <div className="form-grid">
                  <Select
                    required
                    label="Academic term"
                    value={term}
                    onChange={setTerm}
                    options={terms.terms.map((t) => ({
                      value: t._id,
                      label: t.season + " " + t.academicYear,
                    }))}
                  />
                  <Field label="Study group number">
                    <input
                      type="number"
                      required
                      min="1"
                      value={group}
                      onChange={(e) => setGroup(e.target.value)}
                    />
                  </Field>
                </div>
                <ErrorBox error={error} />
                <Button variant="contained" type="submit"

                  disabled={busy || !terms.terms.length}
                >
                  {busy ? "Assigning…" : "Assign group"}
                </Button>
              </form>
            </Panel>
          )}
        </>
      )}
      {tab === "schedule" && <Schedule student={current} ctx={ctx} />}{" "}
      {tab === "bachelor project" && <h2 className="student-tab-title">Bachelor project</h2>}
      {tab === "bachelor project" && <BachelorProject student={current} ctx={ctx} terms={terms}
        onOpenHistory={() => setTab("history")}
        onOpenDraft={term => { setWorkTerm(term); setTab("draft"); }}
        onOpenExtraHours={term => { setWorkTerm(term); setTab("extra-hours"); }} />}
      {tab === "preferences" && (
        <Preferences student={current} ctx={ctx} readOnly />
      )}
      {tab === "mandatory" && <Mandatory student={current} ctx={ctx} />}{" "}
      {tab === "draft" && <AdvisingDraft student={current} ctx={ctx} initialTerm={workTerm} />}
      {tab === "extra-hours" && <ExtraHoursRequests student={current} ctx={ctx} initialTerm={workTerm} />}
      {tab === "slot-changes" && <SlotChangeRequests student={current} ctx={ctx} onScheduleUpdated={details.reload} />}
      {tab === "history" && !ctx.demo && <h2 className="student-tab-title">Academic history</h2>}
      {tab === "history" && <AcademicHistory student={current} ctx={ctx} />}{" "}
      {tab === "schedule-activity" && <ScheduleActivityHistory student={current} ctx={ctx} />}
      {tab === "back on track" && <StudentSupportTab student={current} ctx={ctx} />}
      {confirm && (
        <Confirm
          title="Change account access?"
          confirmLabel={current.user?.enrollmentStatus === "active" ? "Deactivate account" : "Activate account"}
          color={current.user?.enrollmentStatus === "active" ? "error" : "primary"}
          text={`Change ${current.user?.fullName}'s account to ${current.user?.enrollmentStatus === "active" ? "inactive" : "active"}?`}
          onClose={() => setConfirm(false)}
          onConfirm={async () => {
            const enrollmentStatus =
              current.user?.enrollmentStatus === "active"
                ? "inactive"
                : "active";
            await ctx.api(`/users/${idOf(current.user)}/status`, {
              method: "PATCH",
              body: { enrollmentStatus },
            });
            setCurrent({
              ...current,
              user: { ...current.user, enrollmentStatus },
            });
            ctx.reloadStudents();
            ctx.notify("Account status updated.");
          }}
        />
      )}
    </section>
  );
}

export function Calendar({ courses = [], overview = false }) {
  const slots = courses.flatMap((course, index) => (course.slots || [])
    .filter(slot => DAYS.includes(slot.day))
    .map(slot => ({ ...slot, courseCode: course.courseCode, courseName: course.courseName, index })));
  return <div className={overview ? "calendar-scroll calendar-overview" : "calendar-scroll"}
    role="region" aria-label="Weekly classes" tabIndex={0}>
    <ScheduleGrid caption="Weekly classes" occupiedDays={new Set(slots.map(slot => slot.day))}
      renderCell={(day, period) => slots.filter(slot => slot.day === day && teachingPeriodFor(slot.startTime) === period)
        .map((slot, index) => <div key={slot._id || slot.courseCode + ":" + index}
          className={"schedule-event week-tone-" + slot.index % 4}
          title={slot.courseName + " · " + pretty(slot.type) + " · " + slot.room}>
          <strong>{slot.courseCode}</strong>
          <span>{slot.room}</span>
          {!overview && <span>{pretty(slot.type)} · G{slot.groupNumber}</span>}
        </div>)} />
  </div>;
}function AvailableCourseSlots({ student, courseCode, ctx }) {
  const resource = useResource(
    (signal) => ctx.api(
      `/student-schedules/${encodeURIComponent(student.studentId)}/courses/${encodeURIComponent(courseCode)}/available-slots`,
      { signal },
    ),
    [ctx.api, student.studentId, courseCode],
  );
  return (
    <Panel title="Available lecture, tutorial and lab slots" className="course-slot-panel">
      <ErrorBox error={resource.error} />
      <p className="course-slot-guidance">To assign, change or remove teaching groups, use the Draft editor and save your changes.</p>
      {resource.loading ? <Loading /> : resource.data ? (
        resource.data.slots.length ? <Table
          rows={resource.data.slots}
          rowKey="_id"
          columns={[
            { label: "Type", render: (s) => pretty(s.type) },
            { label: "Group", key: "groupNumber" },
            { label: "Day", key: "day" },
            { label: "Time", render: (s) => `${s.startTime}–${s.endTime}` },
            { label: "Room", key: "room" },
            { label: "Remaining seats", key: "remainingCapacity" },
            { label: "Availability", render: (s) => s.available ? "Available" : "Full" },
          ]}
        /> : <p>No slots have been configured for this offering.</p>
      ) : null}
    </Panel>
  );
}

function ScheduleValidation({ student, ctx, revision, onReady, onProcessed, onReopened, onClose }) {
  const resource = useResource(
    signal => ctx.api(`/student-schedules/${encodeURIComponent(student.studentId)}/validation`, { signal }),
    [ctx.api, student.studentId, revision],
  );
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [transitionError, setTransitionError] = useState(null);
  const canMarkReady = resource.data?.valid === true && resource.data.issues.length === 0;
  const isDraft = resource.data?.status === "Draft";
  const isProcessed = resource.data?.status === "Processed";
  const processingReasons = [...new Set((resource.data?.processingIssues || []).map(issue => issue.message))];
  const validationReasons = [...new Set([
    ...(resource.data?.issues || []),
    ...(!isDraft && !isProcessed ? resource.data?.processingIssues || [] : []),
  ].map(issue => issue.message))];
  const checksPassed = isDraft ? canMarkReady : isProcessed
    ? resource.data?.valid === true : resource.data?.canProcess === true && validationReasons.length === 0;
  const summaryTitle = checksPassed
    ? isDraft ? "Ready for student review" : isProcessed ? "Schedule processed" : "Ready to process"
    : isDraft ? "Resolve these issues" : isProcessed ? "Schedule needs attention" : "Can’t process schedule";
  const summaryHelp = isDraft ? "The student can review this schedule once you mark it ready."
    : isProcessed ? "The final schedule is available to the student." : "All checks passed. You can finalize this schedule.";
  return (
    <Modal title="Schedule validation" className="schedule-validation-dialog" onClose={onClose} busy={saving}>
    <div id="schedule-validation" className="validation-content">
      <ErrorBox error={resource.error || transitionError} />
      {resource.loading ? <Loading /> : resource.data && <>
        <div className={`validation-result ${checksPassed ? "is-valid" : "has-issues"}`} role="status">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            {checksPassed ? <path d="m7.5 12 3 3 6-6" /> : <path d="M12 7v6m0 3v1" />}
          </svg>
          <div className="validation-result-copy">
            <strong>{summaryTitle}</strong>
            {checksPassed ? <p>{summaryHelp}</p> : validationReasons.length > 0 ?
              <ol>{validationReasons.map(message => <li key={message}>{message}</li>)}</ol>
              : <p>Validate the schedule again to check what remains.</p>}
          </div>
          <Badge>{resource.data.status}</Badge>
        </div>
        <dl className="validation-credits">
          <div><dt>Selected credits</dt><dd>{resource.data.selectedCreditHours} <span>CH</span></dd></div>
          <div><dt>Allowed credits</dt><dd>{resource.data.allowedCreditHours} <span>CH</span></dd></div>
          <div><dt>Approved extra hours</dt><dd>{resource.data.approvedExtraCreditHours} <span>CH</span></dd></div>
        </dl>
        {isDraft && processingReasons.length > 0 && <div className="validation-later-checks">
          <strong>Before final processing</strong>
          <ol>{processingReasons.map(message => <li key={message}>{message}</li>)}</ol>
        </div>}
        {resource.data.status === "Draft" && <div className="validation-actions">
          <button className="primary validation-process-button" disabled={saving || !canMarkReady} onClick={async () => {
            setSaving(true); setTransitionError(null);
            try {
              await ctx.api(`/student-schedules/${encodeURIComponent(student.studentId)}/status`, {
                method: "PATCH", body: { status: "Ready for Student Review" },
              });
              resource.reload(); onReady?.();
            } catch (error) { setTransitionError(error); resource.reload(); }
            finally { setSaving(false); }
          }}>{saving ? "Checking schedule…" : "Mark ready for student review"}</button>
        </div>}
        {["Ready for Student Review", "Ready to Process"].includes(resource.data.status) && <div className="validation-workflow">
          <button className="primary validation-process-button" disabled={saving || !resource.data.canProcess} onClick={async () => {
            setSaving(true); setTransitionError(null);
            try {
              await ctx.api(`/student-schedules/${encodeURIComponent(student.studentId)}/status`, {
                method: "PATCH", body: { status: "Processed" },
              });
              resource.reload(); onProcessed?.();
            } catch (error) { setTransitionError(error); resource.reload(); }
            finally { setSaving(false); }
          }}>{saving ? "Processing…" : "Process schedule"}</button>
        </div>}
        {resource.data.status === "Processed" && <div className="validation-workflow">
          <p className="validation-help">This schedule is finalized and available for the student to download.</p>
          <form onSubmit={async event => {
            event.preventDefault();
            setSaving(true); setTransitionError(null);
            try {
              await ctx.api(`/student-schedules/${encodeURIComponent(student.studentId)}/status`, {
                method: "PATCH", body: { status: "Reopened", reason: reason.trim() },
              });
              setReason(""); resource.reload(); onReopened?.();
            } catch (error) { setTransitionError(error); resource.reload(); }
            finally { setSaving(false); }
          }}>
            <Field label="Reason for reopening">
              <textarea required maxLength={2000} rows={3} value={reason}
                disabled={saving} onChange={event => setReason(event.target.value)}
                placeholder="Explain why this finalized schedule needs changes" />
            </Field>
            <p>Reopening returns the schedule to Draft and hides it from the student until it is marked ready for review again.</p>
            <button type="submit" disabled={saving || !reason.trim()}>
              {saving ? "Reopening…" : "Reopen schedule"}
            </button>
          </form>
        </div>}
      </>}
    </div>
    </Modal>
  );
}


export function useStudentSchedule(ctx, studentId, alternatives = false) {
  return useResource(
    (signal) =>
      ctx.api(
        `/student-schedules/${encodeURIComponent(studentId)}${alternatives ? "/alternatives" : ""}`,
        { signal },
      ),
    [ctx.api, studentId, alternatives],
  );
}

export function Schedule({ student, ctx, alternatives = false, view = "combined", onUpdated }) {
  const resource = useStudentSchedule(ctx, student.studentId, alternatives);
  const [validationRevision, setValidationRevision] = useState(0);
  const [assignmentMessage, setAssignmentMessage] = useState("");
  useEffect(() => setAssignmentMessage(""), [student.studentId, alternatives]);
  const [scheduleAction, setScheduleAction] = useState(null);
  useEffect(() => setScheduleAction(null), [student.studentId, alternatives, view]);
  const [selected, setSelected] = useDetailSelection(null);
  const [group, setGroup] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const data = resource.data;
  const coursesOnly = view === "courses";
  const showTimetable = !coursesOnly;
  const showRegisteredCourses = view !== "timetable" && !(student.studentType === "advising" && ["advisor", "coordinator"].includes(ctx.role));
  const canSyncCalendar = !alternatives && !coursesOnly && ["normal_student", "advising_student"].includes(ctx.role);
  const canRequestSlotChange = !alternatives && !coursesOnly && !ctx.demo && student.studentType === "advising" && ctx.role === "advising_student";
  const canValidateSchedule = showTimetable && !alternatives && !ctx.demo && student.studentType === "advising" && ["advisor", "coordinator"].includes(ctx.role);
  const canDownload = ctx.role.endsWith("_student") || !!ctx.demo;
  const groups = data?.alternativeGroups || [];
  const active = alternatives
    ? groups.find((g) => g.group === group) || groups[0]
    : data;
  const courses = active?.courses || [];
  useEffect(() => { setSelected(null); }, [student.studentId, alternatives, view, setSelected]);
  if (selected) return (
    <DetailScreen title={`Course details: ${selected}`}
      backLabel={alternatives ? "Back to eligible groups" : view === "courses" ? "Back to registered courses" : "Back to schedule"}
      onBack={() => setSelected(null)}>
      {assignmentMessage && <Notice kind="success" action={<button onClick={() => setAssignmentMessage("")}>Dismiss</button>}>
        {assignmentMessage}
      </Notice>}
      <ErrorBox error={resource.error || error} />
      {resource.loading ? <Loading /> : courses.some(course => course.courseCode === selected) ? (
        <Panel title={`${selected} · Course details`}>

                <h3>
                  {courses.find((c) => c.courseCode === selected)?.courseName}
                </h3>
                <Table
                  rows={
                    courses.find((c) => c.courseCode === selected)?.slots || []
                  }
                  columns={[
                    { label: "Type", render: (s) => pretty(s.type) },
                    { label: "Group", key: "groupNumber" },
                    { label: "Day", key: "day" },
                    {
                      label: "Time",
                      render: (s) => `${s.startTime}–${s.endTime}`,
                    },
                    { label: "Room", key: "room" },
                  ]}
                />
                {!alternatives && !ctx.demo && student.studentType === "advising" &&
                  ["advisor", "coordinator"].includes(ctx.role) && (
                    <AvailableCourseSlots
                      key={`${student.studentId}-${selected}`}
                      student={student} courseCode={selected} ctx={ctx}

                    />
                  )}


        </Panel>
      ) : !resource.error && <Empty title="Course is no longer in this schedule">Return to the schedule to see the current courses.</Empty>}
    </DetailScreen>
  );
  return (
    <>
      <PageTitle
        title={alternatives ? "Eligible schedule groups" : coursesOnly ? "Registered courses" : "Weekly timetable"}
        description={
          alternatives
            ? "Groups with exactly the same registered courses."
            : coursesOnly
              ? "Your registered courses, credit hours, and assigned sessions."
              : "Your classes, times, rooms, and days off."
        }
        action={
          <div className="schedule-page-actions">
            {canValidateSchedule && (
              <Button type="button" variant="contained" className="schedule-action-button schedule-action-primary"
                aria-haspopup="dialog" onClick={() => setScheduleAction("validation")}
                startIcon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 3 4 6v6c0 4 8 9 8 9s8-5 8-9V6l-8-3Z" /><path d="m8 12 3 3 5-6" /></svg>}>
                Validate schedule
              </Button>
            )}
            {active && canSyncCalendar && <CalendarSyncAction ctx={ctx} scheduleStatus={data?.status} />}
            {active && canRequestSlotChange && (
              <Button variant="contained" className="schedule-action-button schedule-action-primary" type="button"
                aria-haspopup="dialog" onClick={() => setScheduleAction("slot-change")}
                startIcon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4" /></svg>}>
                Request a slot change
              </Button>
            )}
            {!alternatives && !coursesOnly && canDownload && data?.status === "Processed" && <>
              <button
                disabled={busy}
                onClick={async () => {
                  if (ctx.demo) {
                    window.print();
                    return;
                  }
                  setBusy(true);
                  setError(null);
                  try {
                    const blob = await ctx.api(
                      `/student-schedules/${encodeURIComponent(student.studentId)}/download`,
                      { binary: true },
                    );
                    saveBlob(blob, `schedule-${student.studentId}.pdf`);
                  } catch (e) {
                    setError(e);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Download PDF
              </button>
              <button onClick={() => window.print()}>Print</button>
            </>}
          </div>
        }
      />
      {assignmentMessage && (
        <Notice kind="success">
          <strong>{assignmentMessage}</strong>
          <button className="text-button" onClick={() => setAssignmentMessage("")}>
            Dismiss
          </button>
        </Notice>
      )}
      <ErrorBox error={resource.error || error} />
      {resource.loading ? (
        <Loading />
      ) : active ? (
        <>
          <div className="schedule-summary">
            <div>
              <strong>
                {active.term?.season || data?.term?.season || "Schedule group"}{" "}
                {active.term?.academicYear || ""}
              </strong>
              <small>
                {student.studentId} ·{" "}
                {alternatives ? active.group : active.status}
              </small>
            </div>
            <div>
              <b>
                {alternatives
                  ? courses.reduce((n, c) => n + Number(c.creditHours || 0), 0)
                  : data.totalRegisteredCreditHours}{" "}
                CH
              </b>
              <span>Registered credits</span>
            </div>
            <div>
              <b>{courses.length}</b>
              <span>Registered courses</span>
            </div>
          </div>
          {alternatives && (
            <Select
              label="Destination group"
              value={group || groups[0]?.group || ""}
              onChange={setGroup}
              options={groups.map((g) => g.group)}
            />
          )}
          {!coursesOnly && !alternatives && data.bachelorProject && <Notice>Bachelor project · {data.bachelorProject.season}</Notice>}
          {showTimetable && <Calendar courses={courses} />}
          {showRegisteredCourses && <Panel title="Registered courses">
            <Table
              rows={courses}
              rowKey="courseCode"
              columns={[
                {
                  label: "Course",
                  render: (c) => (
                    <button
                      className="student-link"
                      onClick={() =>
                        setSelected(
                          selected === c.courseCode ? null : c.courseCode,
                        )
                      }
                    >
                      <b>{c.courseCode}</b>
                      <small>{c.courseName}</small>
                    </button>
                  ),
                },
                { label: "Credit hours", key: "creditHours" },
                {
                  label: "Assigned sessions",
                  render: (c) =>
                    (c.slots || []).map((s) => pretty(s.type)).join(" · "),
                },
              ]}
            />

          </Panel>}
        </>
      ) : (
        !resource.error && (
          <Empty
            title={
              alternatives ? "No eligible groups" : "No schedule available"
            }
          >
            {alternatives
              ? "No published group matches your exact registered course set."
              : "A schedule must be available for the current term."}
          </Empty>
        )
      )}
      {scheduleAction === "validation" && canValidateSchedule && (
        <ScheduleValidation student={student} ctx={ctx} revision={validationRevision} onClose={() => setScheduleAction(null)}
          onReopened={() => {
            setAssignmentMessage("Schedule reopened as a draft. It is hidden from the student until ready for review again.");
            setValidationRevision(value => value + 1);
            resource.reload(); onUpdated?.();
          }}
          onProcessed={() => {
            setAssignmentMessage("Schedule processed successfully. The student can now download the final schedule.");
            setValidationRevision(value => value + 1);
            resource.reload(); onUpdated?.();
          }}
          onReady={() => {
            setAssignmentMessage("Schedule marked Ready for Student Review. The student can now view it.");
            setValidationRevision(value => value + 1);
            resource.reload(); onUpdated?.();
          }} />
      )}
      {scheduleAction === "slot-change" && canRequestSlotChange && (
        <Modal title="Request a slot change" className="slot-change-dialog" onClose={() => setScheduleAction(null)}>
          <SlotChangeRequests student={student} ctx={ctx} embedded onScheduleUpdated={resource.reload} />
        </Modal>
      )}
    </>
  );
}

const preferenceTypes = [
  "preferred_day",
  "avoided_day",
  "preferred_time",
  "avoided_time",
  "preferred_group",
  "desired_day_off",
];
function PreferenceNoteEditor({ value = "", disabled, onChange }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  useEffect(() => { setText(value); setEditing(false); }, [value]);
  return <div className={`preference-note preference-note-editor${editing ? " is-editing" : ""}`}>
    {editing ? <div className="preference-note-box">
      <Field label="Optional note"><textarea autoFocus rows={2} maxLength={2000} value={text} disabled={disabled}
        placeholder="Add any details that help your advisor" onChange={event => setText(event.target.value)} /></Field>
      <div className="preference-note-actions">
        <small>Saved with Save preferences.</small>
        {value && <Button type="button" size="small" color="error" disabled={disabled} onClick={() => { onChange(""); setText(""); setEditing(false); }}>Delete note</Button>}
        <Button type="button" size="small" disabled={disabled} onClick={() => { setText(value); setEditing(false); }}>Cancel</Button>
        <Button type="button" size="small" variant="contained" disabled={disabled} onClick={() => { onChange(text.trim()); setEditing(false); }}>Done</Button>
      </div>
    </div> : <>
      {value && <p className="preference-note-preview">{value}</p>}
      <Button className="preference-note-trigger" type="button" size="small" variant="outlined" disabled={disabled}
        startIcon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></svg>}
        onClick={() => { setText(value); setEditing(true); }}>{value ? "Edit note" : "Add note"}</Button>
    </>}
  </div>;
}
export function Preferences({ student, ctx, readOnly = false, termId = "" }) {
  const draggedPreference = useRef(null);
  const [draggingIndex, setDraggingIndex] = useState(null);
  const terms = useTerms(ctx);
  const [term, setTerm] = useState("");
  const activeTerm =
    termId || term ||
    terms.terms.find((t) => t.isActive)?._id ||
    terms.terms[0]?._id ||
    "";
  const selectedTerm = terms.terms.find((t) => t._id === activeTerm);
  const [items, setItems] = useState(null);
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const resource = useResource(
    (signal) =>
      activeTerm
        ? ctx.api(
            `/students/${student._id}/scheduling-preferences?term=${encodeURIComponent(activeTerm)}`,
            { signal },
          )
        : Promise.resolve({ preferences: [], note: "" }),
    [ctx.api, student._id, activeTerm],
  );
  const preferences = items ?? resource.data?.preferences ?? [];
  const currentNote = note ?? resource.data?.note ?? "";
  const expired =
    selectedTerm?.advisingDeadline &&
    new Date(selectedTerm.advisingDeadline) < new Date();
  const update = (i, key, value) =>
    setItems(preferences.map((p, n) => (n === i ? { ...p, [key]: value } : p)));
  const movePreference = (from, to) => {
    if (readOnly || expired || busy || from === to || to < 0 || to >= preferences.length) return;
    setItems(current => {
      const next = [...(current ?? preferences)];
      next.splice(to, 0, next.splice(from, 1)[0]);
      return next;
    });
  };
  return (
    <section className="scheduling-preferences">
      <PageTitle
        title="Scheduling preferences"
        description={
          readOnly
            ? `${student.user?.fullName}'s latest preferences.`
            : "Rank your preferences. Academic and scheduling rules take priority."
        }
      />
      <ErrorBox
        error={terms.error || resource.error || error}
      />
      {!terms.loading && !activeTerm && (
        <Notice>
          No academic terms are available. Ask your administrator to configure
          the academic term before submitting preferences.
        </Notice>
      )}
      <div className="preferences-term-bar">
        <Select
          label="Academic term"
          disabled={!!termId}
          value={activeTerm}
          onChange={(v) => {
            setTerm(v);
            setItems(null);
            setNote(null);
            setError(null);
          }}
          options={terms.terms.map((t) => ({
            value: t._id,
            label: `${t.season} ${t.academicYear}`,
          }))}
        />
        <div className="deadline">
          <small>Advising deadline</small>
          <b>{date(selectedTerm?.advisingDeadline)}</b>
        </div>
      </div>
      {expired && !readOnly && (
        <Notice kind="error">
          The advising deadline has passed. Preferences cannot be changed.
        </Notice>
      )}
      {resource.loading || terms.loading ? (
        <Loading />
      ) : (
        <Panel
          className="preferences-list-panel"
          title={readOnly ? "Submitted preferences" : "Your priority list"}
        >
          {!readOnly && <p className="preferences-order-hint">Drag the handle to reorder. Most important first.</p>}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              try {
                await ctx.api(
                  `/students/${student._id}/scheduling-preferences`,
                  {
                    method: "PUT",
                    body: {
                      term: activeTerm,
                      preferences: preferences.map((p, i) => ({
                        ...p,
                        priority: i + 1,
                      })),
                      note: currentNote,
                    },
                  },
                );
                ctx.notify("Scheduling preferences saved.");
                setItems(null);
                setNote(null);
                resource.reload();
              } catch (e) {
                setError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            {!readOnly && <div className="preferences-action-bar">
              <Button className="preferences-add-action" variant="outlined" type="button"
                disabled={busy || expired || !activeTerm}
                onClick={() => setItems([...preferences, { type: "preferred_day", day: "Sunday", priority: preferences.length + 1 }])}>+ Add preference</Button>
              <Button className="preferences-save-action" variant="contained" type="submit" disabled={busy || expired || !activeTerm}>
                {busy ? "Saving…" : "Save preferences"}
              </Button>
            </div>}
            {preferences.map((p, i) => readOnly ? (
              <article className="preference-summary" key={i}>
                <span className="preference-rank" aria-label={`Priority ${i + 1}`}>{i + 1}</span>
                <div className="preference-summary-copy">
                  <h3>{pretty(p.type)}</h3>
                  <p>{["preferred_time", "avoided_time"].includes(p.type)
                    ? `${p.startTime || "—"}–${p.endTime || "—"}`
                    : p.type === "preferred_group" ? `Group ${p.groupNumber || "—"}` : p.day || "—"}</p>
                  {p.note && <p className="preference-summary-note">{p.note}</p>}
                </div>
              </article>
            ) : (
              <div className={`preference-row${draggingIndex === i ? " is-dragging" : ""}`} data-preference-index={i} key={i}>
                <button type="button" className="preference-drag-handle" disabled={expired || busy}
                  aria-label={`Reorder preference ${i + 1}. Use arrow up or arrow down to move.`}
                  title="Drag to reorder, or use the up and down arrow keys"
                  onKeyDown={event => {
                    if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
                    event.preventDefault();
                    const target = i + (event.key === "ArrowUp" ? -1 : 1);
                    movePreference(i, target);
                    if (target >= 0 && target < preferences.length) event.currentTarget.closest("form").querySelector(`[data-preference-index="${target}"] .preference-drag-handle`)?.focus();
                  }}
                  onPointerDown={event => {
                    if (event.button !== 0) return;
                    draggedPreference.current = i; setDraggingIndex(i);
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onPointerMove={event => {
                    if (draggedPreference.current == null) return;
                    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-preference-index]");
                    if (!row || row.closest("form") !== event.currentTarget.closest("form")) return;
                    const target = Number(row.dataset.preferenceIndex);
                    movePreference(draggedPreference.current, target);
                    draggedPreference.current = target; setDraggingIndex(target);
                  }}
                  onPointerUp={() => { draggedPreference.current = null; setDraggingIndex(null); }}
                  onPointerCancel={() => { draggedPreference.current = null; setDraggingIndex(null); }}
                  onLostPointerCapture={() => { draggedPreference.current = null; setDraggingIndex(null); }}>
                  <span aria-hidden="true">⠿</span><small>{i + 1}</small>
                </button>
                <div className={`preference-edit-fields${["preferred_time", "avoided_time"].includes(p.type) ? " has-time-range" : ""}`}>
                <Select
                  label="Preference"
                  disabled={readOnly || expired}
                  required
                  value={p.type}
                  onChange={(v) => update(i, "type", v)}
                  options={preferenceTypes}
                />
                {["preferred_day", "avoided_day", "desired_day_off"].includes(
                  p.type,
                ) && (
                  <Select
                    label="Day"
                    disabled={readOnly || expired}
                    required
                    value={p.day || ""}
                    onChange={(v) => update(i, "day", v)}
                    options={DAYS}
                  />
                )}{" "}
                {["preferred_time", "avoided_time"].includes(p.type) && (
                  <>
                    <Field label="Start time">
                      <input
                        type="time"
                        required
                        disabled={readOnly || expired}
                        value={p.startTime || ""}
                        onChange={(e) => update(i, "startTime", e.target.value)}
                      />
                    </Field>
                    <Field label="End time">
                      <input
                        type="time"
                        required
                        disabled={readOnly || expired}
                        value={p.endTime || ""}
                        min={p.startTime || undefined}
                        onChange={(e) => update(i, "endTime", e.target.value)}
                      />
                    </Field>
                  </>
                )}
                {p.type === "preferred_group" && (
                  <Field label="Group number">
                    <input
                      required
                      disabled={readOnly || expired}
                      value={p.groupNumber || ""}
                      onChange={(e) => update(i, "groupNumber", e.target.value)}
                    />
                  </Field>
                )}
                </div>
                <PreferenceNoteEditor key={`note-${activeTerm}-${i}`} value={p.note || ""}
                  disabled={expired || busy} onChange={value => update(i, "note", value)} />
                {!readOnly && (
                  <div className="inline-actions">
                    <Button className="preferences-remove-action" size="small" variant="outlined" color="error"
                      type="button"
                      disabled={expired || busy}
                      onClick={() =>
                        setItems(preferences.filter((_, n) => n !== i))
                      }
                    >
                      Remove
                    </Button>
                  </div>
                )}
              </div>
            ))}
            {!preferences.length && (
              <Empty title="No preferences submitted">
                A student can receive a schedule without submitting preferences.
              </Empty>
            )}
            {currentNote && <details className="preference-note"><summary>Previously submitted general note</summary><p>{currentNote}</p></details>}
            {readOnly && (
              <small>Last updated: {date(resource.data?.lastUpdatedAt)}</small>
            )}
          </form>
        </Panel>
      )}
    </section>
  );
}
function Mandatory({ student, ctx }) {
  const r = useResource(
    (signal) =>
      ctx.api(`/students/${student._id}/mandatory-course-candidates`, {
        signal,
      }),
    [ctx.api, student._id],
  );
  return (
    <>
      <PageTitle
        title="Mandatory course candidates"
        description="Failed and unattended courses, excluding approved removals and completed courses."
      />
      <ErrorBox error={r.error} />
      {r.loading ? (
        <Loading />
      ) : (
        <Panel title="">
          <Table
            rows={r.data?.mandatoryCourseCandidates || []}
            rowKey="courseCode"
            columns={[
              {
                label: "Course",
                render: (c) => (
                  <>
                    <b>{c.courseCode}</b>
                    <small>{c.courseName}</small>
                  </>
                ),
              },
              { label: "Credit hours", key: "creditHours" },
              {
                label: "Academic status",
                render: (c) =>
                  (c.academicStatuses || []).map(pretty).join(", "),
              },
            ]}
          />
        </Panel>
      )}
    </>
  );
}
