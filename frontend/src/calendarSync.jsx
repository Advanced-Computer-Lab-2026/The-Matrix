import React, { useEffect, useRef, useState } from "react";
import { Badge, ErrorBox, Loading, Modal, Notice, Panel, date, useResource } from "./components.jsx";

// Requirement 116: connect Google Calendar with OAuth and synchronize the processed schedule.
export function CalendarSync({ ctx, scheduleStatus }) {
  const status = useResource(
    (signal) => (ctx.demo ? Promise.resolve(null) : ctx.api("/calendar/status", { signal })),
    [ctx.api, ctx.demo],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [blockedUrl, setBlockedUrl] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const watcher = useRef(null);
  const reload = useRef(status.reload);
  reload.current = status.reload;

  useEffect(() => {
    const listener = (event) => {
      if (event.data?.type !== "matrix-calendar") return;
      reload.current();
      if (event.data.outcome === "synced") ctx.notify("Google Calendar connected and your schedule was synchronized.");
      else if (event.data.outcome === "connected") ctx.notify("Google Calendar connected. Select Sync now once your schedule is processed.");
    };
    window.addEventListener("message", listener);
    return () => {
      window.removeEventListener("message", listener);
      clearInterval(watcher.current);
    };
  }, []);

  if (ctx.demo) return <Notice>Sign in to connect your calendar.</Notice>;
  const data = status.data;
  const processed = scheduleStatus === "Processed";

  async function connect() {
    // Open the window first (inside the click) so the browser does not block it.
    const popup = window.open("", "matrix-calendar", "width=520,height=700");
    setBusy(true);
    setError(null);
    setBlockedUrl("");
    try {
      const { authorizationUrl } = await ctx.api("/calendar/google/connect", { method: "POST" });
      if (popup && !popup.closed) {
        popup.location.href = authorizationUrl;
        clearInterval(watcher.current);
        watcher.current = setInterval(() => {
          if (popup.closed) {
            clearInterval(watcher.current);
            reload.current();
          }
        }, 1000);
      } else {
        setBlockedUrl(authorizationUrl);
      }
    } catch (failure) {
      popup?.close();
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function act(work) {
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      ctx.notify(result.message);
      status.reload();
    } catch (failure) {
      setError(failure);
      status.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Calendar sync" id="calendar-sync" action={data?.connected ? <Badge>Connected</Badge> : null}>
      <ErrorBox error={error || (status.error && !data ? status.error : null)} retry={status.error ? status.reload : undefined} />
      {status.loading && !data ? <Loading /> : data && (
        <>
          {!data.configured ? (
            <Notice kind="warning">
              Google Calendar is not set up on this server yet. An administrator must add the Google OAuth client to the backend configuration.
            </Notice>
          ) : data.connected ? (
            <>
              <div className="detail-grid">
                <div><small>Provider</small><b>{data.providerName}</b></div>
                <div><small>Calendar</small><b>{data.calendarName || "Created on first sync"}</b></div>
                <div><small>Last synchronized</small><b>{data.lastSyncedAt ? date(data.lastSyncedAt) : "Not yet"}</b></div>
                <div><small>Weekly classes</small><b>{data.syncedEventCount}</b></div>
                <div><small>Timezone</small><b>{data.timeZone}</b></div>
              </div>
              {!processed && <Notice>Your schedule is not processed yet. Synchronization is available once it is processed.</Notice>}
              <div className="form-actions">
                <button type="button" disabled={busy} onClick={() => setConfirmDisconnect(true)}>Disconnect</button>
                <button type="button" className="primary" disabled={busy || !processed}
                  onClick={() => act(() => ctx.api("/calendar/sync", { method: "POST" }))}>
                  {busy ? "Synchronizing…" : "Sync now"}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="muted-text">
                Add every lecture, tutorial and lab to your Google Calendar as weekly events for the teaching period, with
                course, type, time, room and instructor. You sign in on Google's own page; this portal never asks for your
                Google password and only manages the separate “GUC schedule” calendar it creates.
              </p>
              {!processed && <Notice>You can connect now; classes are added once your schedule is processed.</Notice>}
              {blockedUrl && (
                <Notice kind="warning">
                  Your browser blocked the sign-in window.{" "}
                  <a href={blockedUrl} target="_blank" rel="noopener noreferrer">Open Google sign-in</a>, then return here.
                </Notice>
              )}
              <div className="form-actions">
                <button type="button" disabled={busy} onClick={status.reload}>Refresh status</button>
                <button type="button" className="primary" disabled={busy} onClick={connect}>
                  {busy ? "Opening Google…" : "Connect Google Calendar"}
                </button>
              </div>
            </>
          )}
        </>
      )}
      {confirmDisconnect && (
        <Modal title="Disconnect Google Calendar?" onClose={() => !busy && setConfirmDisconnect(false)}>
          <p>The portal will lose access to your Google Calendar and stop synchronizing. Classes already added stay in your “GUC schedule” calendar until you delete it in Google Calendar.</p>
          <div className="form-actions">
            <button type="button" autoFocus disabled={busy} onClick={() => setConfirmDisconnect(false)}>Keep connected</button>
            <button type="button" className="danger" disabled={busy} onClick={async () => {
              await act(() => ctx.api("/calendar", { method: "DELETE" }));
              setConfirmDisconnect(false);
            }}>{busy ? "Disconnecting…" : "Disconnect"}</button>
          </div>
        </Modal>
      )}
    </Panel>
  );
}
