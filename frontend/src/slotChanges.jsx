import { Button } from "@mui/material";
import React, { useEffect, useState } from "react";
import {
  FilterBar,
  Badge,
  Confirm,
  DetailScreen,
  Empty,
  ErrorBox,
  Field,
  Loading,
  Notice,
  Pagination,
  Panel,
  Select,
  Table,
  date,
  idOf,
  pretty,
  useDetailSelection,
  useResource,
} from "./components.jsx";

const root = "/slot-change-requests";
const statusOptions = ["Pending", "Approved", "Rejected", "Withdrawn"];

function formatSlotSummary(slot, fallbackType) {
  if (!slot) return fallbackType ? `${pretty(fallbackType)} slot` : "—";
  return `${pretty(slot.type || fallbackType)} · G${slot.groupNumber} · ${slot.day} ${slot.startTime}–${slot.endTime} · ${slot.room}`;
}

export function SlotChangeRequests({ ctx, student, embedded = false, onScheduleUpdated }) {
  const isStudent = ctx.role === "advising_student";
  const isStaff = ["advisor", "coordinator"].includes(ctx.role);
  const targetStudentId = student?.studentId || (isStudent ? ctx.own?.studentId : "");

  const [filters, setFilters] = useState({
    search: "",
    status: "",
    advisor: "",
    course: "",
    date: "",
    from: "",
    to: "",
  });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useDetailSelection("");
  const [replacementSlot, setReplacementSlot] = useState("");
  const [responseNote, setResponseNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [studentTab, setStudentTab] = useState("new");
  const [withdrawingId, setWithdrawingId] = useState(null);
  useEffect(() => {
    if (isStudent && ctx.notificationTarget &&
        (ctx.notificationTarget.relatedEntityType === "SlotChangeRequest" ||
         ctx.notificationTarget.type?.startsWith("slot_change_"))) setStudentTab("history");
  }, [isStudent, ctx.notificationTarget]);

  const query = new URLSearchParams(
    Object.entries({
      ...filters,
      ...(student && !isStudent ? { studentId: student.studentId } : {}),
      page,
    }).filter(([, value]) => value),
  ).toString();

  const list = useResource(
    (signal) =>
      ctx.demo
        ? Promise.resolve({
            requests: [],
            total: 0,
            advisors: [],
            courses: [],
            activeSchedule: null,
          })
        : ctx.api(`${root}?${query}`, { signal }),
    [ctx.api, ctx.demo, query],
  );

  const detail = useResource(
    (signal) =>
      selected && !ctx.demo
        ? ctx.api(`${root}/${selected}`, { signal })
        : Promise.resolve(null),
    [ctx.api, ctx.demo, selected],
  );

  const request = detail.data?.request?._id === selected ? detail.data.request : null;
  const comparison = detail.data?.request?._id === selected ? detail.data.comparison : null;
  const alternatives = comparison?.alternatives || [];
  const eligibleAlternatives = alternatives.filter((alt) => alt.eligible);

  useEffect(() => {
    setResponseNote("");
    setError(null);
    setReplacementSlot("");
  }, [selected]);

  useEffect(() => {
    if (!replacementSlot && eligibleAlternatives.length === 1) {
      setReplacementSlot(String(eligibleAlternatives[0]._id));
    }
  }, [eligibleAlternatives, replacementSlot]);

  const changeFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  };

  const clearFilters = () => {
    setFilters({
      search: "",
      status: "",
      advisor: "",
      course: "",
      date: "",
      from: "",
      to: "",
    });
    setPage(1);
  };


  async function withdrawRequest(requestId) {
    setBusy(true);
    setError(null);
    try {
      await ctx.api(`${root}/${requestId}/withdraw`, { method: "PATCH" });
      list.reload();
      if (selected === requestId) detail.reload();
      ctx.reloadStudents?.();
      onScheduleUpdated?.();
      ctx.notify("Slot-change request withdrawn.");
    } finally {
      setBusy(false);
    }
  }

  const withdrawalConfirmation = withdrawingId && (
    <Confirm
      title="Withdraw slot-change request?"
      confirmLabel="Withdraw request"
      text="Are you sure you want to withdraw this slot-change request? Your advisor will no longer review it."
      onClose={() => setWithdrawingId(null)}
      onConfirm={() => withdrawRequest(withdrawingId)}
    />
  );

  async function decideRequest(status) {
    setBusy(true);
    setError(null);
    try {
      const body = {
        status,
        responseNote,
        ...(status === "Approved" ? { replacementSlot } : {}),
      };
      await ctx.api(`${root}/${selected}`, { method: "PATCH", body });
      detail.reload();
      list.reload();
      ctx.reloadStudents?.();
      onScheduleUpdated?.();
      ctx.notify(
        status === "Approved"
          ? "Slot-change request approved and schedule updated."
          : "Slot-change request rejected.",
      );
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (embedded && isStudent && !selected) {
    const requests = list.data?.requests || [];
    return (
      <div className="slot-change-workspace">
        <p className="slot-change-description">Choose an assigned session to change. Your advisor will review your request.</p>
        <div className="slot-change-tabs" role="tablist" aria-label="Slot-change requests">
          <button type="button" role="tab" id="slot-change-new-tab" aria-controls="slot-change-tab-panel"
            aria-selected={studentTab === "new"} onClick={() => setStudentTab("new")}>New request</button>
          <button type="button" role="tab" id="slot-change-history-tab" aria-controls="slot-change-tab-panel"
            aria-selected={studentTab === "history"} onClick={() => setStudentTab("history")}>My requests <span>{list.data?.total || 0}</span></button>
        </div>
        <div id="slot-change-tab-panel" role="tabpanel" aria-labelledby={studentTab === "new" ? "slot-change-new-tab" : "slot-change-history-tab"}>
          <ErrorBox error={list.error || error} retry={list.reload} />
          {list.loading ? <Loading /> : !list.error && (studentTab === "new" ? (
            <SlotChangeRequestForm compact ctx={ctx} studentId={targetStudentId}
              activeSchedule={list.data?.activeSchedule} requests={requests} onCreated={() => {
                list.reload();
                ctx.reloadStudents?.();
                onScheduleUpdated?.();
                setStudentTab("history");
              }} />
          ) : (
            <>
              {requests.length ? <div className="slot-change-request-list">
                {requests.map(request => <article key={request._id} className="slot-change-request-item">
                  <div className="slot-change-request-heading"><strong>{request.course?.code || "Course"}</strong><Badge>{request.status}</Badge></div>
                  <p>{request.course?.name}</p>
                  <p className="slot-change-request-slot">{formatSlotSummary(request.currentSlotDetails, request.componentType)}</p>
                  {request.responseNote && <p>{request.responseNote}</p>}
                  <div className="slot-change-request-footer"><small>{date(request.submittedAt)}</small>
                    <div className="inline-actions">
                      <Button type="button" size="small" disabled={busy} onClick={() => setSelected(request._id)}>View details</Button>
                      {request.status === "Pending" && <Button type="button" size="small" variant="contained" color="error" disabled={busy} onClick={() => setWithdrawingId(request._id)}>Withdraw</Button>}
                    </div>
                  </div>
                </article>)}
              </div> : <div className="slot-change-empty"><h3>No requests yet</h3><p>Your slot-change requests and your advisor’s decisions will appear here.</p>
                <Button type="button" variant="outlined" onClick={() => setStudentTab("new")}>Create a request</Button></div>}
              <div className="slot-change-pagination">
                <Button type="button" variant="outlined" onClick={list.reload}>Refresh requests</Button>
              </div>
              <Pagination page={page} total={list.data?.total || 0} pageSize={list.data?.pageSize || 10}
                onPageChange={setPage} loading={list.loading} />
            </>
          ))}
        </div>
        {withdrawalConfirmation}
      </div>
    );
  }

  return (
    <>
      {withdrawalConfirmation}
      <div hidden={Boolean(selected)}>
        {isStudent && targetStudentId && (
          <SlotChangeRequestForm
            ctx={ctx}
            studentId={targetStudentId}
            activeSchedule={list.data?.activeSchedule}
            requests={list.data?.requests || []}
            onCreated={(created) => {
              list.reload();
              ctx.reloadStudents?.();
              onScheduleUpdated?.();
              if (created?._id && !embedded) setSelected(created._id);
            }}
          />
        )}

        <Panel
          className="request-list-panel"
          action={<Button type="button" variant="outlined" size="small" disabled={list.loading} onClick={list.reload}>Refresh</Button>}
          title={
            isStudent
              ? "My slot-change requests"
              : student
                ? `Slot-change requests · ${student.studentId}`
                : "Advising-student slot-change requests"
          }
        >
          {ctx.demo && <Notice>Sign in to manage slot-change requests.</Notice>}

          {isStaff && (
            <>
              <FilterBar label="Slot-change request filters" activeCount={Object.values(filters).filter(Boolean).length}
                moreCount={[filters.advisor, filters.course, filters.date, filters.from, filters.to].filter(Boolean).length}
                onClear={clearFilters} more={<>
                <Select
                  label="Advisor"
                  empty="All advisors"
                  value={filters.advisor}
                  onChange={(v) => changeFilter("advisor", v)}
                  options={(list.data?.advisors || []).map((a) => ({
                    value: a._id,
                    label: `${a.fullName} · ${a.email}`,
                  }))}
                />
                <Select
                  label="Course"
                  empty="All courses"
                  value={filters.course}
                  onChange={(v) => changeFilter("course", v)}
                  options={(list.data?.courses || []).map((c) => ({
                    value: c._id,
                    label: `${c.code} · ${c.name}`,
                  }))}
                />
                <Field label="Submission date (UTC)">
                  <input
                    type="date"
                    value={filters.date}
                    onChange={(e) => changeFilter("date", e.target.value)}
                  />
                </Field>
                <Field label="Submitted from (UTC)">
                  <input
                    type="date"
                    value={filters.from}
                    onChange={(e) => changeFilter("from", e.target.value)}
                  />
                </Field>
                <Field label="Submitted through (UTC)">
                  <input
                    type="date"
                    value={filters.to}
                    onChange={(e) => changeFilter("to", e.target.value)}
                  />
                </Field>
                </>}>
                {!student && (
                  <Field label="Search student ID, student name, or course code">
                    <input
                      type="search"
                      maxLength={200}
                      value={filters.search}
                      onChange={(e) => changeFilter("search", e.target.value)}
                      placeholder="e.g. 52-1234, Mariam, or CSEN"
                    />
                  </Field>
                )}
                <Select
                  label="Request status"
                  empty="All statuses"
                  value={filters.status}
                  onChange={(v) => changeFilter("status", v)}
                  options={statusOptions}
                />
              </FilterBar>
            </>
          )}

          <ErrorBox error={list.error || error} retry={list.reload} />

          {list.loading ? (
            <Loading />
          ) : !list.error && (
            <Table paginate={false} label="Slot-change requests"
              onOpenRow={busy ? undefined : row => setSelected(row._id)}
              rows={list.data?.requests || []}
              columns={[
                ...(!isStudent
                  ? [
                      {
                        label: "Student",
                        render: (r) => (
                          <>
                            <b>{r.student?.studentId || "Unavailable"}</b>
                            <small>{r.student?.user?.fullName || ""}</small>
                          </>
                        ),
                      },
                      {
                        label: "Advisor",
                        render: (r) => r.advisor?.fullName || r.student?.assignedAdvisor?.fullName || "Unassigned",
                      },
                    ]
                  : []),
                {
                  label: "Course",
                  render: (r) => (
                    <>
                      <b>{r.course?.code || "Unavailable"}</b>
                      <small>{r.course?.name || ""}</small>
                    </>
                  ),
                },
                {
                  label: "Component",
                  render: (r) => pretty(r.componentType),
                },
                {
                  label: "Current slot",
                  render: (r) => formatSlotSummary(r.currentSlotDetails, r.componentType),
                },
                {
                  label: "Status",
                  render: (r) => <Badge>{r.status}</Badge>,
                },
                {
                  label: "Response / Replacement",
                  render: (r) => (
                    <>
                      {r.replacementSlotDetails && (
                        <div>
                          <b>Approved slot:</b> {formatSlotSummary(r.replacementSlotDetails, r.componentType)}
                        </div>
                      )}
                      <small>
                        {r.responseNote
                          ? r.responseNote
                          : r.status === "Pending"
                            ? "Awaiting advisor or coordinator review"
                            : "No response note"}
                      </small>
                    </>
                  ),
                },
                {
                  label: "Submitted",
                  render: (r) => date(r.submittedAt),
                },
                {
                  label: "Actions",
                  render: (r) => (
                    <div className="inline-actions">
                      <button type="button" disabled={busy} onClick={() => setSelected(r._id)}>
                        Open request
                      </button>
                      {isStudent && r.status === "Pending" && (
                        <Button
                          variant="contained"
                          color="error"
                          type="button"
                          disabled={busy}
                          onClick={() => setWithdrawingId(r._id)}
                        >
                          Withdraw
                        </Button>
                      )}
                    </div>
                  ),
                },
              ]}
              empty={
                isStudent
                  ? "You have not submitted any slot-change requests yet."
                  : "No slot-change requests match the current search or filters."
              }
            />
          )}

          {!list.error && <Pagination page={page} total={list.data?.total || 0} pageSize={list.data?.pageSize || 10} onPageChange={setPage} loading={list.loading} />}
        </Panel>
      </div>

      {selected && (
        <DetailScreen
          title="Slot-change request details"
          backLabel="Back to slot-change requests"
          busy={busy}
          onBack={() => setSelected("")}
        >
          <Panel title="Slot-change request details">
            <ErrorBox error={detail.error || error} retry={detail.reload} />
            {detail.loading ? (
              <Loading />
            ) : request ? (
              <>
                <div className="detail-grid">
                  <div>
                    <small>Student</small>
                    <b>
                      {request.student?.studentId} · {request.student?.user?.fullName || "Unnamed"}
                    </b>
                  </div>
                  <div>
                    <small>Assigned advisor</small>
                    <b>
                      {request.advisor?.fullName ||
                        request.student?.assignedAdvisor?.fullName ||
                        "Unassigned"}
                    </b>
                  </div>
                  <div>
                    <small>Term</small>
                    <b>
                      {request.term?.season} {request.term?.academicYear}
                    </b>
                  </div>
                  <div>
                    <small>Course & Component</small>
                    <b>
                      {request.course?.code} · {request.course?.name} ({pretty(request.componentType)})
                    </b>
                  </div>
                  <div>
                    <small>Current slot</small>
                    <b>{formatSlotSummary(request.currentSlotDetails, request.componentType)}</b>
                  </div>
                  <div>
                    <small>Request status</small>
                    <b>
                      <Badge>{request.status}</Badge>
                    </b>
                  </div>
                  <div>
                    <small>Submitted at</small>
                    <b>{date(request.submittedAt)}</b>
                  </div>
                  <div>
                    <small>Preference note</small>
                    <b>{request.preferenceNote || "No preference note provided"}</b>
                  </div>
                  {request.replacementSlotDetails && (
                    <div>
                      <small>Approved replacement slot</small>
                      <b>{formatSlotSummary(request.replacementSlotDetails, request.componentType)}</b>
                    </div>
                  )}
                  {request.decidedBy && (
                    <div>
                      <small>Decided by</small>
                      <b>
                        {request.decidedBy.fullName} ({pretty(request.decidedBy.role)}) ·{" "}
                        {date(request.decidedAt)}
                      </b>
                    </div>
                  )}
                  {request.withdrawnAt && (
                    <div>
                      <small>Withdrawn at</small>
                      <b>{date(request.withdrawnAt)}</b>
                    </div>
                  )}
                  {request.responseNote && (
                    <div>
                      <small>Advisor / Coordinator response</small>
                      <b>{request.responseNote}</b>
                    </div>
                  )}
                </div>

                {isStudent && request.status === "Pending" && (
                  <div className="form-actions" style={{ marginTop: "16px" }}>
                    <Button
                      variant="contained"
                      color="error"
                      type="button"
                      disabled={busy}
                      onClick={() => setWithdrawingId(request._id)}
                    >
                      Withdraw pending request
                    </Button>
                  </div>
                )}

                {comparison && (
                  <div style={{ marginTop: "24px" }}>
                    <h3>Current slot & available alternatives comparison</h3>
                    {comparison.currentSlot && (
                      <p>
                        <strong>Current slot:</strong>{" "}
                        {formatSlotSummary(comparison.currentSlot, request.componentType)} ·{" "}
                        {comparison.currentSlot.assignedStudentCount} /{" "}
                        {comparison.currentSlot.maximumCapacity} enrolled (
                        {comparison.currentSlot.remainingCapacity} remaining seats)
                      </p>
                    )}
                    <Table
                      rows={alternatives}
                      rowKey="_id"
                      columns={[
                        {
                          label: "Group",
                          render: (alt) => `G${alt.groupNumber}`,
                        },
                        {
                          label: "Type",
                          render: (alt) => pretty(alt.type),
                        },
                        {
                          label: "Day & Time",
                          render: (alt) => `${alt.day} ${alt.startTime}–${alt.endTime}`,
                        },
                        {
                          label: "Room",
                          key: "room",
                        },
                        {
                          label: "Enrolled / Capacity",
                          render: (alt) => `${alt.assignedStudentCount} / ${alt.maximumCapacity}`,
                        },
                        {
                          label: "Remaining seats",
                          render: (alt) => (
                            <>
                              <b>{alt.remainingCapacity}</b>{" "}
                              <Badge>{alt.available ? "Available" : "Full"}</Badge>
                            </>
                          ),
                        },
                        {
                          label: "Timetable clashes",
                          render: (alt) =>
                            alt.hasClash ? (
                              <span style={{ color: "#b42318" }}>
                                {alt.clashes
                                  .map(
                                    (c) =>
                                      `${c.courseCode} ${pretty(c.type)} G${c.groupNumber} (${c.day} ${c.startTime}–${c.endTime})`,
                                  )
                                  .join(", ")}
                              </span>
                            ) : (
                              "No clash"
                            ),
                        },
                        {
                          label: "Eligibility",
                          render: (alt) => (
                            <Badge>
                              {alt.eligible
                                ? "Eligible"
                                : !alt.available
                                  ? "No seats"
                                  : "Timetable clash"}
                            </Badge>
                          ),
                        },
                        ...(isStaff && request.status === "Pending"
                          ? [
                              {
                                label: "Select",
                                render: (alt) => (
                                  <button
                                    type="button"
                                    disabled={busy || !alt.eligible}
                                    onClick={() => setReplacementSlot(String(alt._id))}
                                  >
                                    {String(replacementSlot) === String(alt._id)
                                      ? "Selected"
                                      : "Choose slot"}
                                  </button>
                                ),
                              },
                            ]
                          : []),
                      ]}
                      empty="No alternative slots exist in this course offering for this component type."
                    />
                  </div>
                )}

                {isStaff && request.status === "Pending" && (
                  <div style={{ marginTop: "24px" }}>
                    <h3>Approve or reject request</h3>
                    {!eligibleAlternatives.length && (
                      <Notice>
                        No clash-free alternative slots with remaining seats are currently available
                        for approval. You may still reject the request with an explanation.
                      </Notice>
                    )}
                    <Select
                      label="Replacement slot (required for approval)"
                      empty="Select an eligible replacement slot"
                      value={replacementSlot}
                      onChange={setReplacementSlot}
                      disabled={busy || !eligibleAlternatives.length}
                      options={eligibleAlternatives.map((alt) => ({
                        value: String(alt._id),
                        label: `G${alt.groupNumber} · ${alt.day} ${alt.startTime}–${alt.endTime} · ${alt.room} (${alt.remainingCapacity} remaining seats)`,
                      }))}
                    />
                    <Field label="Response note (optional)">
                      <textarea
                        maxLength={2000}
                        rows={3}
                        value={responseNote}
                        onChange={(e) => setResponseNote(e.target.value)}
                        disabled={busy}
                        placeholder="Optional note explaining the decision or replacement slot selection"
                      />
                    </Field>
                    <div className="form-actions">
                      <Button
                        variant="contained"
                        type="button"
                        disabled={busy || !replacementSlot}
                        onClick={() => decideRequest("Approved")}
                      >
                        {busy ? "Saving…" : "Approve & update schedule"}
                      </Button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => decideRequest("Rejected")}
                      >
                        Reject request
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <Empty title="Slot-change request not found">
                Return to the list and refresh your requests.
              </Empty>
            )}
          </Panel>
        </DetailScreen>
      )}
    </>
  );
}

function SlotChangeRequestForm({ ctx, studentId, activeSchedule, requests = [], onCreated, compact = false }) {
  const [offeringId, setOfferingId] = useState("");
  const [slotId, setSlotId] = useState("");
  const [preferenceNote, setPreferenceNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const courses = activeSchedule?.courses || [];
  const selectedCourse = courses.find((c) => String(c.offeringId) === String(offeringId)) || null;
  const slots = selectedCourse?.slots || [];
  const selectedSlot = slots.find((s) => String(s._id) === String(slotId)) || null;

  useEffect(() => {
    if (!offeringId && courses.length === 1) {
      setOfferingId(String(courses[0].offeringId));
    }
  }, [courses, offeringId]);

  useEffect(() => {
    setSlotId("");
  }, [offeringId]);

  const deadlinePassed =
    activeSchedule?.term?.advisingDeadline &&
    new Date(activeSchedule.term.advisingDeadline) < new Date();
  const canSubmitSchedule =
    activeSchedule?.status === "Ready for Student Review" && !deadlinePassed;

  const pendingSlotIds = new Set(
    requests
      .filter((r) => r.status === "Pending")
      .map((r) => String(idOf(r.currentSlot))),
  );

  const Container = compact ? "section" : Panel;
  return (
    <Container {...(compact ? { className: "slot-change-form" } : { title: "Request a slot change" })}>
      {!activeSchedule ? (
        <Notice>
          You can submit a slot-change request once your advisor marks your completed schedule as{" "}
          <b>Ready for Student Review</b>.
        </Notice>
      ) : activeSchedule.status !== "Ready for Student Review" ? (
        <Notice>
          Your schedule status is currently <b>{activeSchedule.status}</b>. Slot-change requests can
          only be submitted while your schedule is <b>Ready for Student Review</b> and before the
          advising deadline.
        </Notice>
      ) : deadlinePassed ? (
        <Notice kind="error">
          The advising deadline ({date(activeSchedule.term?.advisingDeadline)}) has passed.
          Slot-change requests can no longer be submitted.
        </Notice>
      ) : (
        <>
          <Notice>
            Submit your request by {date(activeSchedule.term?.advisingDeadline)}.
          </Notice>
          <ErrorBox error={error} />
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!selectedCourse || !selectedSlot) return;
              setBusy(true);
              setError(null);
              try {
                const result = await ctx.api(
                  `${root}/${encodeURIComponent(studentId)}`,
                  {
                    method: "POST",
                    body: {
                      courseOffering: selectedCourse.offeringId,
                      componentType: selectedSlot.type,
                      currentSlot: selectedSlot._id,
                      preferenceNote,
                    },
                  },
                );
                setPreferenceNote("");
                setSlotId("");
                ctx.notify("Slot-change request submitted.");
                onCreated?.(result.request);
              } catch (err) {
                setError(err);
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="form-grid">
              <Select
                required
                label="Scheduled course"
                empty="Select a course"
                value={offeringId}
                onChange={setOfferingId}
                disabled={busy || !canSubmitSchedule}
                options={courses.map((c) => ({
                  value: String(c.offeringId),
                  label: `${c.courseCode} · ${c.courseName} (Section ${c.sectionNumber})`,
                }))}
              />
              <Select
                required
                label="Assigned lecture, tutorial, or lab slot"
                empty={selectedCourse ? "Select an assigned slot" : "Select a course first"}
                value={slotId}
                onChange={setSlotId}
                disabled={busy || !selectedCourse || !canSubmitSchedule}
                options={slots.map((s) => {
                  const alreadyPending = pendingSlotIds.has(String(s._id));
                  return {
                    value: String(s._id),
                    label: `${pretty(s.type)} · G${s.groupNumber} · ${s.day} ${s.startTime}–${s.endTime} · ${s.room}${alreadyPending ? " (Pending request exists)" : ""}`,
                  };
                })}
              />
            </div>
            <Field label="Preference note (optional)">
              <textarea
                maxLength={2000}
                rows={3}
                value={preferenceNote}
                onChange={(e) => setPreferenceNote(e.target.value)}
                disabled={busy || !canSubmitSchedule}
                placeholder="Optional: describe your preferred group, day, or time slot"
              />
            </Field>
            <div className="form-actions">
              <Button
                variant="contained"
                type="submit"
                disabled={
                  busy ||
                  !canSubmitSchedule ||
                  !selectedCourse ||
                  !selectedSlot ||
                  pendingSlotIds.has(String(selectedSlot._id))
                }
              >
                {busy ? "Submitting…" : "Submit slot-change request"}
              </Button>
            </div>
          </form>
        </>
      )}
    </Container>
  );
}
