import React, { useRef, useState } from "react";
import { Button } from "@mui/material";
import {
  Badge,
  Confirm,
  Empty,
  ErrorBox,
  Loading,
  Notice,
  Panel,
  Pagination,
  Table,
  date,
  useResource,
  usePagination,
} from "./components.jsx";
import { PageTitle } from "./App.jsx";
import { Calendar } from "./students.jsx";

const TABS = [
  ["open", "Requests I can complete"],
  ["mine", "My requests"],
  ["new", "New request"],
];

function deadlineText(deadline) {
  return deadline ? `Swap deadline: ${date(deadline)}` : "";
}

export function SwapCenter({ student, ctx }) {
  const [tab, setTab] = useState("open");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const base = `/student-schedules/${encodeURIComponent(student.studentId)}`;
  const done = (text, nextTab = "mine") => {
    setMessage(text);
    setRevision((value) => value + 1);
    setTab(nextTab);
  };

  if (ctx.demo) {
    return (
      <>
        <PageTitle title="Schedule swaps" />
        <Empty title="Not available in the sample preview">
          Sign in as a normal student to swap your whole schedule with another group.
        </Empty>
      </>
    );
  }

  return (
    <>
      <PageTitle
        title="Schedule swaps"
        description="Swap your whole schedule with a student in another group that has exactly the same courses."
      />
      {message && (
        <Notice kind="success" action={<Button color="inherit" onClick={() => setMessage("")}>Dismiss</Button>}>
          {message}
        </Notice>
      )}
      <div className="tabs" role="tablist" aria-label="Schedule swap sections">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? "active" : ""}
            onClick={() => { setTab(key); setMessage(""); }}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "open" && <OpenRequests base={base} ctx={ctx} revision={revision} onDone={done} />}
      {tab === "mine" && <MyRequests base={base} ctx={ctx} revision={revision} onDone={done} goNew={() => setTab("new")} />}
      {tab === "new" && <NewRequest base={base} student={student} ctx={ctx} revision={revision} onDone={done} />}
    </>
  );
}

function OpenRequests({ base, ctx, revision, onDone }) {
  const resource = useResource((signal) => ctx.api(`${base}/swaps/open`, { signal }), [ctx.api, base, revision]);
  const [confirming, setConfirming] = useState(null);
  const [preview, setPreview] = useState(null);
  const data = resource.data;
  const requests = data?.swapRequests || [];
  const pagination = usePagination(requests, { rowKey: "id" });

  if (resource.loading) return <Loading />;
  return (
    <>
      <ErrorBox error={resource.error} retry={resource.reload} />
      {data && (
        <p className="muted">
          {data.myGroup ? `You are in ${data.myGroup}. ` : ""}
          Only requests from students who want your group and have exactly your courses are shown. {deadlineText(data.swapDeadline)}
        </p>
      )}
      {data && !requests.length && (
        <Empty title="No swap requests for your group right now">
          {data.message && data.message !== "Open swap requests retrieved successfully" ? data.message : "You will get a notification when a student asks to swap into your group."}
        </Empty>
      )}
      {pagination.visibleItems.map((request) => (
        <Panel
          key={request.id}
          title={`Move to ${request.currentGroup?.studyGroup}`}
          action={
            <div className="inline-actions">
              <Button onClick={() => setPreview(preview === request.id ? null : request.id)}>
                {preview === request.id ? "Hide timetable" : "View timetable"}
              </Button>
              <Button variant="contained" onClick={() => setConfirming(request)}>
                Swap into {request.currentGroup?.studyGroup}
              </Button>
            </div>
          }
        >
          <p>
            A student in <b>{request.currentGroup?.studyGroup}</b> wants to move to{" "}
            <b>{request.desiredGroups.map((group) => group.studyGroup).join(", ")}</b>. Submitted {date(request.submittedAt)}.
          </p>
          {preview === request.id && <Calendar courses={request.currentGroup?.courses || []} />}
        </Panel>
      ))}
      <Pagination page={pagination.page} total={requests.length} pageSize={pagination.pageSize}
        onPageChange={pagination.setPage} noun="swap requests" />
      {confirming && (
        <Confirm
          title={`Swap into ${confirming.currentGroup?.studyGroup}?`}
          confirmLabel="Swap schedules"
          text={`Your whole timetable will be replaced by the ${confirming.currentGroup?.studyGroup} timetable, and the other student takes your current group. Your registered courses stay the same. This cannot be undone.`}
          onClose={() => setConfirming(null)}
          onConfirm={async () => {
            const result = await ctx.api(`${base}/swaps/${confirming.id}/complete`, { method: "POST" });
            onDone(
              result.message + (result.withdrawnOwnRequest ? ". Your own open request was withdrawn because your group changed." : ""),
              "mine",
            );
          }}
        />
      )}
    </>
  );
}

function MyRequests({ base, ctx, revision, onDone, goNew }) {
  const resource = useResource((signal) => ctx.api(`${base}/swaps`, { signal }), [ctx.api, base, revision]);
  const [withdrawing, setWithdrawing] = useState(null);
  const [selected, setSelected] = useState(null);
  const requests = resource.data?.swapRequests || [];
  const current = requests.find((request) => request.id === selected);

  if (resource.loading) return <Loading />;
  return (
    <>
      <ErrorBox error={resource.error} retry={resource.reload} />
      {resource.data && !requests.length && (
        <Empty title="No swap requests yet">
          <Button onClick={goNew}>Create a swap request</Button>
        </Empty>
      )}
      {requests.length > 0 && (
        <Panel title="Submitted and completed swaps">
          <Table
            rowKey="id"
            label="Your swap requests"
            onOpenRow={row => setSelected(row.id)}
            rows={requests}
            columns={[
              { label: "Date", render: (r) => date(r.submittedAt) },
              { label: "Your part", render: (r) => (r.myRole === "requester" ? "You requested" : "You completed") },
              {
                label: "Groups",
                render: (r) => r.status === "Completed"
                  ? `${r.movedFrom} → ${r.movedTo}`
                  : `${r.currentGroup?.studyGroup} → ${r.desiredGroups.map((g) => g?.studyGroup).join(" or ")}`,
              },
              { label: "Status", render: (r) => <Badge>{r.status}</Badge> },
              {
                label: "Actions",
                render: (r) => (
                  <div className="inline-actions">
                    <Button onClick={() => setSelected(selected === r.id ? null : r.id)}>
                      {selected === r.id ? "Hide details" : "Details"}
                    </Button>
                    {r.canWithdraw && (
                      <Button color="error" onClick={() => setWithdrawing(r)}>Withdraw</Button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </Panel>
      )}
      {current && (
        <Panel title="Request details" action={<Button onClick={() => setSelected(null)}>Close</Button>}>
          {current.withdrawalReason && <Notice>{current.withdrawalReason}</Notice>}
          {current.completedAt && <p>Completed {date(current.completedAt)}.</p>}
          {current.expiredAt && <p>Expired {date(current.expiredAt)} because the swap deadline passed.</p>}
          {current.withdrawnAt && !current.withdrawalReason && <p>Withdrawn {date(current.withdrawnAt)}.</p>}
          <h3>Requester's group: {current.currentGroup?.studyGroup}</h3>
          <Calendar courses={current.currentGroup?.courses || []} />
          {current.desiredGroups.map((group) => group && (
            <React.Fragment key={group.id}>
              <h3>Requested group: {group.studyGroup}</h3>
              <Calendar courses={group.courses || []} />
            </React.Fragment>
          ))}
        </Panel>
      )}
      {withdrawing && (
        <Confirm
          title="Withdraw swap request?"
          confirmLabel="Withdraw request"
          text="Other students will no longer see your request. You can submit a new one before the deadline."
          onClose={() => setWithdrawing(null)}
          onConfirm={async () => {
            await ctx.api(`${base}/swaps/${withdrawing.id}`, { method: "DELETE" });
            onDone("Swap request withdrawn.", "mine");
          }}
        />
      )}
    </>
  );
}

function NewRequest({ base, student, ctx, revision, onDone }) {
  const schedule = useResource((signal) => ctx.api(base, { signal }), [ctx.api, base, revision]);
  const groups = useResource((signal) => ctx.api(`${base}/alternatives`, { signal }), [ctx.api, base, revision]);
  const mine = useResource((signal) => ctx.api(`${base}/swaps`, { signal }), [ctx.api, base, revision]);
  const [chosen, setChosen] = useState([]);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const warningRef = useRef(null);
  const errorSoundRef = useRef(null);
  const [blockedAttempts, setBlockedAttempts] = useState(0);

  if (schedule.loading || groups.loading || mine.loading) return <Loading />;
  const options = groups.data?.alternativeGroups || [];
  const open = (mine.data?.swapRequests || []).find((r) => r.myRole === "requester" && r.status === "Open");
  const currentGroup = mine.data?.myGroup || (student.studyGroup ? `G${student.studyGroup}` : null);
  function warnOpenRequest() {
    setBlockedAttempts((attempts) => attempts + 1);
    warningRef.current?.focus({ preventScroll: true });
    warningRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    const sound = errorSoundRef.current;
    if (sound) {
      sound.currentTime = 0;
      sound.play()?.catch(() => {});
    }
  }

  const toggle = (id) => {
    if (open) {
      warnOpenRequest();
      return;
    }
    setChosen(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  };

  async function submit() {
    if (open) {
      warnOpenRequest();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await ctx.api(`${base}/swaps`, { method: "POST", body: { desiredGroups: chosen } });
      setChosen([]);
      onDone("Swap request submitted. Students in the groups you chose can now complete it.", "mine");
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ErrorBox error={schedule.error || groups.error || mine.error} />
      {open && (
        <div ref={warningRef} tabIndex={-1}>
          <audio ref={errorSoundRef} src={`${import.meta.env.BASE_URL}windows-10-error-sound.mp3`} preload="auto" />
          <Notice key={blockedAttempts} kind="error">
            You already have an open swap request ({open.currentGroup?.studyGroup} → {open.desiredGroups.map((g) => g?.studyGroup).join(" or ")}).
            Withdraw it from "My requests" before submitting a new one.
          </Notice>
        </div>
      )}
      <Panel title={`Your current schedule${currentGroup ? ` · ${currentGroup}` : ""}`}>
        <p className="muted">
          {currentGroup ? <>Current group: <b>{currentGroup}</b>. </> : null}
          Your assigned schedule cannot be edited here.
        </p>
        <Calendar courses={schedule.data?.courses || []} />
      </Panel>
      <Panel title="Choose the groups you want">
        {!options.length ? (
          <Empty title="No eligible groups">No other group has exactly the same courses as you this term.</Empty>
        ) : (
          <>
            {options.map((option) => (
              <div key={option.groupId} className="swap-option">
                <div className="swap-option-controls">
                <label>
                  <input
                    type="checkbox"
                    checked={chosen.includes(option.groupId)}
                    disabled={busy}
                    aria-disabled={!!open || busy}
                    onChange={() => toggle(option.groupId)}
                  />{" "}
                  <b>{option.group}</b>
                </label>
                <Button onClick={() => setPreview(preview === option.groupId ? null : option.groupId)}>
                  {preview === option.groupId ? "Hide timetable" : "View timetable"}
                </Button>
                </div>
                {preview === option.groupId && (
                  <div className="swap-option-schedule">
                    <Calendar courses={option.courses || []} />
                    {open && (
                      <button
                        type="button"
                        className="swap-option-overlay"
                        aria-label={`Switching to ${option.group} is blocked. Withdraw your open request from My requests first.`}
                        onClick={warnOpenRequest}
                      />
                    )}
                  </div>
                )}
              </div>
            ))}
            <ErrorBox error={error} />
            <div className="form-actions">
              <Button variant="contained" disabled={!chosen.length || !!open || busy} onClick={submit}>
                {busy ? "Submitting…" : `Submit request${chosen.length > 1 ? ` (${chosen.length} groups)` : ""}`}
              </Button>
            </div>
          </>
        )}
      </Panel>
    </>
  );
}
