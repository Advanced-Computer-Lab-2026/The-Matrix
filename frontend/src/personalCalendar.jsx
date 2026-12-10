import React, { useState } from "react";
import { Button } from "@mui/material";
import { baseUrl, saveBlob } from "./api.js";
import { ErrorBox, Field, Loading, Modal, Notice, useResource } from "./components.jsx";

const calendarApi = "/personal-calendar";

function providerLinks(event) {
  const { title, location, startsAt, endsAt, url, description } = event;
  const details = [description, url || window.location.origin].filter(Boolean).join("\n");
  const start = new Date(startsAt).toISOString();
  const end = new Date(endsAt).toISOString();
  const compact = value => value.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const google = new URLSearchParams({
    action: "TEMPLATE", text: title, dates: `${compact(start)}/${compact(end)}`, details, location: location || "",
  });
  const outlook = new URLSearchParams({
    rru: "addevent", subject: title, startdt: start, enddt: end, body: details, location: location || "",
  });
  return {
    google: `https://calendar.google.com/calendar/render?${google}`,
    outlook: `https://outlook.live.com/calendar/0/deeplink/compose?${outlook}`,
    outlookWork: `https://outlook.office.com/calendar/0/deeplink/compose?${outlook}`,
  };
}

export function AddToCalendar({ ctx, kind, id }) {
  const [open, setOpen] = useState(false);
  if (ctx.demo || !id) return null;
  return <>
    <Button size="small" variant="outlined" aria-haspopup="dialog" onClick={() => setOpen(true)}>Add to calendar</Button>
    {open && <CalendarExport api={ctx.api} path={`${calendarApi}/${kind}/${id}`} close={() => setOpen(false)} />}
  </>;
}

function CalendarExport({ api, path, close }) {
  const info = useResource(signal => api(path, { signal }), [api, path]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function download() {
    setBusy(true);
    setError(null);
    try { saveBlob(await api(`${path}?format=ics`, { binary: true }), "linear-event.ics"); }
    catch (failure) { setError(failure); }
    finally { setBusy(false); }
  }
  const links = info.data?.event && providerLinks(info.data.event);
  return <Modal title="Add to calendar" onClose={close}
    description="This adds a one-time copy. Use Sync calendar for future changes.">
    <ErrorBox error={info.error || error} />
    {info.loading && <Loading />}
    {links && <div className="personal-calendar-actions">
      <Button href={links.google} target="_blank" rel="noopener noreferrer" variant="outlined">Google Calendar</Button>
      <Button href={links.outlookWork} target="_blank" rel="noopener noreferrer" variant="outlined">Outlook (work or school)</Button>
      <Button href={links.outlook} target="_blank" rel="noopener noreferrer" variant="outlined">Outlook.com</Button>
      <Button onClick={download} loading={busy} variant="outlined">Apple Calendar / download .ics</Button>
    </div>}
  </Modal>;
}

export function SyncCalendar({ ctx }) {
  const [open, setOpen] = useState(false);
  if (ctx.demo) return null;
  return <>
    <Button size="small" variant="outlined" aria-haspopup="dialog" onClick={() => setOpen(true)}>Sync calendar</Button>
    {open && <CalendarSubscription api={ctx.api} advisor={ctx.role === "advisor"} close={() => setOpen(false)} />}
  </>;
}

function CalendarSubscription({ api, advisor, close }) {
  const path = `${calendarApi}/subscription`;
  const subscription = useResource(signal => api(path, { signal }), [api]);
  const [officeHours, setOfficeHours] = useState(null);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const enabled = Boolean(link || subscription.data?.enabled);
  const selection = officeHours ?? Boolean(subscription.data?.officeHours);

  async function change(method) {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      if (method === "DELETE") {
        await api(path, { method });
        setLink("");
      } else {
        const result = await api(path, { method, body: { officeHours: selection } });
        setLink(new URL(`${baseUrl}${result.path}`, window.location.origin).href);
      }
      subscription.reload();
    } catch (failure) { setError(failure); }
    finally { setBusy(false); }
  }

  return <Modal title="Sync calendar" onClose={close} busy={busy}
    description="Subscribe from your calendar app using a private link. Your calendar app controls how often it refreshes.">
    <ErrorBox error={error || subscription.error} />
    {subscription.loading && !link && <Loading />}
    {subscription.data && <>
      <p>{advisor ? "The feed includes your advising appointments." : "The feed includes your advising appointments, job interviews and scheduled work for accepted applications."}</p>
      {advisor && <label className="personal-calendar-option">
        <input type="checkbox" checked={selection} disabled={busy} onChange={event => setOfficeHours(event.target.checked)} />
        Include recurring office hours
      </label>}
      {enabled && !link && <p>Subscription active. Generate a new link if you need to set it up on a new device.</p>}
      {link && <>
        <Field label="Private subscription link">
          <input value={link} readOnly onFocus={event => event.currentTarget.select()} />
        </Field>
        <p className="muted">Save this link now. It is shown once. Anyone with the link can read the calendar.</p>
        {new URL(link).protocol !== "https:" &&
          <Notice kind="warning">Online calendar services need a link hosted on a reachable HTTPS server.</Notice>}
      </>}
      <div className="personal-calendar-actions">
        {link && <Button onClick={async () => {
          try { await navigator.clipboard.writeText(link); setCopied(true); }
          catch { setError(new Error("Select and copy the link from the field above.")); }
        }}>{copied ? "Copied" : "Copy link"}</Button>}
        <Button variant="contained" disabled={busy || subscription.loading} onClick={() => change("POST")}>
          {enabled ? "Replace link" : "Create subscription link"}
        </Button>
        {enabled && <Button color="error" disabled={busy} onClick={() => change("DELETE")}>Revoke link</Button>}
      </div>
      {enabled && <p className="muted">Replacing or revoking the link stops future updates for the old link.</p>}
    </>}
  </Modal>;
}
