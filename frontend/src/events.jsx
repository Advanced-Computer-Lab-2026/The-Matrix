import { Button, IconButton, TextField } from "@mui/material";
import React, { useRef, useState } from "react";
import { PageTitle } from "./App.jsx";
import {
  Badge, Confirm, DetailScreen, Empty, ErrorBox, Field, Loading, Notice, Panel, Select, Table, Tabs,
  useDetailSelection, useResource,
} from "./components.jsx";
import { Editor } from "./management.jsx";
import { JobEditor } from "./jobs.jsx";
import { EventPoster, usePosterPreview } from "./EventPoster.jsx";
import "./eventPosters.css";

const publisherRoles = new Set(["administrator", "coordinator"]);
const audiences = [
  { value: "everyone", label: "Everyone" },
  { value: "students", label: "Students only" },
];
const postLayouts = [
  { value: "poster_first", label: "Poster first" },
  { value: "description_first", label: "Description first" },
];
const audienceLabel = (value) => audiences.find((option) => option.value === value)?.label;
const timeZone = "Africa/Cairo";
const eventClock = new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "medium", timeStyle: "short" });
const eventDay = new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short" });
const inputClock = new Intl.DateTimeFormat("sv-SE", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const toEventInput = (instant) => instant ? inputClock.format(new Date(instant)).replace(" ", "T") : "";
const locationLabel = (event) => event.location || "Online";
const views = {
  upcoming: { label: "Upcoming", empty: "There are no upcoming events." },
  past: { label: "Past", empty: "There are no past events." },
  favorites: { label: "Favorites", title: "Favorite events", empty: "No favorite events yet." },
  manage: { label: "Manage events", empty: "No event drafts or posts yet." },
};

export function Events({ ctx, onOpenJob, initialEventId = "" }) {
  const canPublish = !ctx.demo && publisherRoles.has(ctx.role);
  const canFavorite = ["normal_student", "advising_student"].includes(ctx.role);
  const [view, setView] = useState("upcoming");
  const [selected, setSelected] = useDetailSelection(initialEventId);
  const [editing, setEditing] = useState(null);
  const [changing, setChanging] = useState(null);
  const [postingJob, setPostingJob] = useState(null);
  const [favoriteChanges, setFavoriteChanges] = useState({});
  const [favoriteError, setFavoriteError] = useState(null);
  const pendingFavorites = useRef(new Set());
  const [savingFavorites, setSavingFavorites] = useState(new Set());
  const list = useResource((signal) => ctx.api(`/events?view=${view}`, { signal }), [ctx.api, view]);
  const detail = useResource(
    (signal) => selected ? ctx.api(`/events/${selected}`, { signal }) : Promise.resolve(null),
    [ctx.api, selected],
  );
  const event = detail.data?.event;
  const managing = view === "manage";
  const listedEvents = list.data?.events || [];
  const eventsById = new Map(listedEvents.map((item) => [item._id, item]));
  // Include optimistic saves even when a Favorites request raced the database write.
  if (view === "favorites") {
    Object.values(favoriteChanges).forEach(({ event, isFavorite }) => {
      if (isFavorite && !eventsById.has(event._id)) eventsById.set(event._id, event);
    });
  }
  const events = [...eventsById.values()]
    .map((item) => ({ ...item, isFavorite: favoriteChanges[item._id]?.isFavorite ?? item.isFavorite }))
    .filter((item) => view !== "favorites" || item.isFavorite);

  async function toggleFavorite(item) {
    if (pendingFavorites.current.has(item._id)) return;
    const isFavorite = !item.isFavorite;
    const update = (saved) => setFavoriteChanges((current) => ({
      ...current, [item._id]: { event: item, isFavorite: saved },
    }));
    pendingFavorites.current.add(item._id);
    setSavingFavorites(new Set(pendingFavorites.current));
    setFavoriteError(null);
    update(isFavorite);
    try {
      await ctx.api(`/events/${item._id}/favorite`, { method: isFavorite ? "PUT" : "DELETE" });
      ctx.notify(isFavorite ? "Event saved to favorites." : "Event removed from favorites.");
    } catch (error) {
      update(Boolean(item.isFavorite));
      setFavoriteError(new Error(`Your favorite change could not be saved. ${error.message}`));
    } finally {
      pendingFavorites.current.delete(item._id);
      setSavingFavorites(new Set(pendingFavorites.current));
    }
  }

  async function save(body) {
    const id = editing._id;
    const result = await ctx.api(id ? `/events/${id}` : "/events", { method: id ? "PUT" : "POST", body });
    ctx.notify(result.message);
    if (!id) {
      setView("manage");
      setSelected(result.eventId);
    }
    list.reload();
    if (selected) detail.reload();
  }

  async function postJob(body) {
    const result = await ctx.api(`/events/${postingJob._id}/usher-job`, { method: "POST", body });
    ctx.notify(result.message);
    list.reload();
    detail.reload();
  }

  async function changeStatus() {
    const result = await ctx.api(`/events/${event._id}/status`, {
      method: "PATCH", body: { status: changing.status },
    });
    ctx.notify(result.message);
    list.reload();
    detail.reload();
  }

  const tabs = Object.entries(views)
    .filter(([key]) => canPublish || key !== "manage")
    .filter(([key]) => canFavorite || key !== "favorites")
    .map(([key, { label }]) => [key, label]);

  const columns = [
    {
      label: "Event", render: (row) => <div className="event-list-entry">
        <EventPoster event={row} api={ctx.api} />
        <div>
          <b>{row.title}</b><small>{row.organizer}</small>
        </div>
      </div>,
    },
    { label: "Starts (Cairo)", render: (row) => eventClock.format(new Date(row.startsAt)) },
    { label: "Location", hideOnMobile: true, render: locationLabel },
  ];
  columns.push(
    { label: "Audience", hideOnMobile: true, render: (row) => audienceLabel(row.audience) },
    { label: "Status", render: (row) => <Badge>{row.status}</Badge> },
  );

  return <>
    <div hidden={Boolean(selected)}>
      <PageTitle title="Events"
        description="Find campus events, registration details, and usher jobs."
        action={canPublish && <button type="button" className="primary" aria-haspopup="dialog" onClick={() => setEditing({})}>New event</button>} />
      <Tabs label="Events sections" value={view} onChange={setView} tabs={tabs} />
      <ErrorBox error={list.error} />
      <ErrorBox error={favoriteError} />
      {list.loading ? <Loading /> : !list.error && (managing
        ? <Panel title="Event posts">
            <Table label="Event posts" rows={list.data?.events || []} columns={columns} empty={views.manage.empty}
              onOpenRow={(row) => setSelected(row._id)} />
          </Panel>
        : <Panel title={views[view].title || `${views[view].label} events`}
            action={view === "favorites" && <span className="event-saved-count" role="status">
              {events.length} saved {events.length === 1 ? "event" : "events"}
            </span>}>
            <EventFeed events={events} view={views[view]} api={ctx.api}
              onSelect={setSelected} onOpenJob={onOpenJob} onFavorite={canFavorite ? toggleFavorite : undefined}
              savingFavorites={savingFavorites} />
          </Panel>)}
    </div>
    {selected && <div className="event-detail-shell">
      <DetailScreen title={event?.title || "Event"} backLabel="Back to events" onBack={() => setSelected("")}>
        {detail.loading ? <Loading /> : detail.error ? <ErrorBox error={detail.error} /> : event &&
          <EventDetail event={event} api={ctx.api} onOpenJob={onOpenJob} managing={managing}
            onEdit={() => setEditing(event)} onPostJob={() => setPostingJob(event)} onChangeStatus={setChanging} />}
      </DetailScreen>
    </div>}
    {editing && <EventEditor ctx={ctx} event={editing} onSave={save} onClose={() => setEditing(null)} />}
    {postingJob && <JobEditor ctx={ctx} linkedEvent record={{
      type: "event_usher", title: `Ushers for ${postingJob.title}`.slice(0, 120),
      eventName: postingJob.title, eventDate: toEventInput(postingJob.startsAt).slice(0, 10),
      eventLocation: locationLabel(postingJob).slice(0, 120),
    }} onSave={postJob} onClose={() => setPostingJob(null)} />}
    {changing && event && <Confirm title={changing.title} text={changing.text} confirmLabel={changing.label}
      color={changing.status === "Published" ? "primary" : "error"}
      onConfirm={changeStatus} onClose={() => setChanging(null)} />}
  </>;
}

function EventFeed({ events, view, api, onSelect, onOpenJob, onFavorite, savingFavorites }) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const matchingEvents = events.filter((event) =>
    [event.title, event.organizer, locationLabel(event)].some((value) => value.toLowerCase().includes(query)),
  );

  if (!events.length) return <Empty title={view.empty}>
    {view === views.favorites && "Tap the heart on an event in Upcoming or Past to keep it here for later."}
  </Empty>;
  return <>
    <div className="event-feed-search">
      <TextField label="Search events" placeholder="Title, organizer, or location" type="search"
        fullWidth value={search} onChange={(event) => setSearch(event.target.value)} />
    </div>
    {matchingEvents.length ? <div className="event-feed-layout">
      <div className="event-feed">
        {matchingEvents.map((event) => <EventPost key={event._id} event={event} api={api}
          onSelect={onSelect} onOpenJob={onOpenJob} onFavorite={onFavorite}
          savingFavorite={savingFavorites.has(event._id)} />)}
      </div>
      <EventIndex events={matchingEvents} title={`${view.label} dates`} />
    </div> : <div role="status"><Empty title="No matching events." /></div>}
  </>;
}

function EventPost({ event, api, onSelect, onOpenJob, onFavorite, savingFavorite }) {
  const hasPoster = Boolean(event.hasPoster || event.posterSrc);
  const posterFirst = event.postLayout !== "description_first";
  const poster = hasPoster && <div className="event-post-poster">
    <EventPoster event={event} api={api} variant="post" />
  </div>;
  return (
    <article id={`event-post-${event._id}`} tabIndex={0} role="link"
      aria-labelledby={`event-title-${event._id}`} className="event-post"
      onClick={(click) => {
        if (click.target.closest("button, a")) return;
        click.currentTarget.focus({ preventScroll: true });
        onSelect(event._id);
      }}
      onKeyDown={(key) => {
        if (key.target !== key.currentTarget || !["Enter", " "].includes(key.key)) return;
        key.preventDefault();
        onSelect(event._id);
      }}
      data-layout={hasPoster ? (posterFirst ? "poster_first" : "description_first") : "text_only"}>
      {onFavorite && <IconButton type="button" className="event-favorite"
        aria-label={`${event.isFavorite ? "Remove from" : "Add to"} favorites: ${event.title}`}
        aria-pressed={Boolean(event.isFavorite)} aria-disabled={savingFavorite}
        onClick={(click) => { click.stopPropagation(); onFavorite(event); }}>
        <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true" focusable="false"
          fill={event.isFavorite ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round">
          <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />
        </svg>
      </IconButton>}
      {posterFirst && poster}
      <div className="event-post-content">
        <header className="event-post-header">
          <div>
            <p className="event-post-organizer">{event.organizer}</p>
            <h3 id={`event-title-${event._id}`}>{event.title}</h3>
            <div className="event-post-meta">
              <time dateTime={event.startsAt}>{eventClock.format(new Date(event.startsAt))} (Cairo)</time>
              <span>{locationLabel(event)}</span>
              {event.status === "Cancelled" && <Badge>Cancelled</Badge>}
            </div>
          </div>
        </header>
        <EventCaption event={event} />
        {event.status === "Published" && (event.registrationUrl || event.meetingUrl || event.usherHiring) && <div className="event-post-actions">
          <EventActions event={event} onOpenJob={onOpenJob} />
        </div>}
      </div>
      {!posterFirst && poster}
    </article>
  );
}

function EventDate({ startsAt }) {
  const date = new Date(startsAt);
  const parts = eventDay.formatToParts(date);
  return <time className="event-date-badge" dateTime={startsAt} aria-label={eventDay.format(date)}>
    <strong>{parts.find((part) => part.type === "day")?.value}</strong>
    <span>{parts.find((part) => part.type === "month")?.value}</span>
  </time>;
}

function EventIndex({ events, title }) {
  return <nav className="event-index" aria-label={title}>
    <h3>{title}</h3>
    <ol>
      {events.map((event) => {
        return <li key={event._id}>
          <a href={`#event-post-${event._id}`}>
            <EventDate startsAt={event.startsAt} />
            <span className="event-index-info">
              <strong>{event.title}</strong>
              <small>{event.status === "Cancelled" ? "Cancelled" : locationLabel(event)}</small>
            </span>
          </a>
        </li>;
      })}
    </ol>
  </nav>;
}

function EventDescription({ text }) {
  return <div className="event-post-description">
    {text.split(/\n\s*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
  </div>;
}

function EventCaption({ event }) {
  const [expanded, setExpanded] = useState(false);
  const firstParagraph = event.description.split(/\n\s*\n/, 1)[0];
  const excerpt = firstParagraph.length > 240
    ? firstParagraph.slice(0, 241).replace(/\s+\S*$/, "").trimEnd() + "…"
    : firstParagraph;
  const hasMore = excerpt !== event.description;

  return <div className="event-caption">
    <div id={`event-caption-${event._id}`}>
      <EventDescription text={expanded ? event.description : excerpt} />
    </div>
    {hasMore && <Button size="small" variant="text" aria-expanded={expanded}
      aria-controls={`event-caption-${event._id}`}
      onClick={(click) => { click.stopPropagation(); setExpanded(!expanded); }}>{expanded ? "Show less" : "Read more"}</Button>}
  </div>;
}

function EventActions({ event, onOpenJob }) {
  if (event.status !== "Published") return null;
  const hiring = event.usherHiring;
  return <>
    {event.registrationUrl && <Button size="small" variant="contained" href={event.registrationUrl} target="_blank" rel="noreferrer">Register</Button>}
    {event.meetingUrl && <Button size="small" variant="outlined" href={event.meetingUrl} target="_blank" rel="noreferrer">Join online</Button>}
    {hiring?.open && <Button size="small" variant="contained" className="event-usher-action"
      startIcon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <rect x="3" y="7" width="18" height="14" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12a20 20 0 0 0 18 0M12 11v4" />
      </svg>}
      onClick={(click) => { click.stopPropagation(); onOpenJob(hiring.jobId); }}>View usher opportunity</Button>}
    {hiring && !hiring.open && <Badge>Usher applications closed</Badge>}
  </>;
}

function EventDetail({ event, api, onOpenJob, managing, onEdit, onPostJob, onChangeStatus }) {
  const cancelled = event.status === "Cancelled";
  const published = event.status === "Published";
  const hiring = event.usherHiring;
  const audience = audienceLabel(event.audience);
  return <>
    <PageTitle title={event.title} description={event.organizer}
      action={managing && event.status !== "Archived" &&
        <Button variant="outlined" aria-haspopup="dialog" onClick={onEdit}>Edit event</Button>}
    />
    {cancelled && <Notice kind="warning">This event has been cancelled.</Notice>}
    <div className="event-detail-main"
      data-layout={event.hasPoster ? event.postLayout || "poster_first" : "text_only"}>
      {event.postLayout !== "description_first" && <EventPoster event={event} api={api} variant="detail" />}
      <Panel title="Event details" className="event-detail-card">
        <dl className="event-detail-facts">
          <div><dt>Starts (Cairo)</dt><dd>{eventClock.format(new Date(event.startsAt))}</dd></div>
          <div><dt>Ends (Cairo)</dt><dd>{eventClock.format(new Date(event.endsAt))}</dd></div>
          <div><dt>Location</dt><dd>{locationLabel(event)}</dd></div>
          {managing && <>
            <div><dt>Audience</dt><dd>{audience}</dd></div>
            <div><dt>Status</dt><dd><Badge>{event.status}</Badge></dd></div>
          </>}
        </dl>
        <EventDescription text={event.description} />
        {published && (event.registrationUrl || event.meetingUrl || hiring) && <div className="event-post-actions">
          <EventActions event={event} onOpenJob={onOpenJob} />
        </div>}
      </Panel>
      {event.postLayout === "description_first" && <EventPoster event={event} api={api} variant="detail" />}
    </div>
    {managing && event.status !== "Archived" && <Panel title="Manage event">
      {hiring?.jobId && <p>
        <Button variant="outlined" onClick={() => onOpenJob(hiring.jobId)}>View linked job</Button>
      </p>}
      {hiring && !hiring.jobId && <Notice kind="warning">The linked usher job is unavailable. Edit the event to update the link.</Notice>}
      <div className="inline-actions">
        {!event.usherJob && (published || event.status === "Draft") &&
          <Button variant="outlined" aria-haspopup="dialog" onClick={onPostJob}>Post usher job</Button>}
        {event.status === "Draft" && <Button variant="contained" aria-haspopup="dialog" onClick={() => onChangeStatus({
          status: "Published", title: "Publish this event?", label: "Publish event",
          text: "This post will appear in Events for the selected audience (" + audience + ").",
        })}>Publish event</Button>}
        {published && <Button variant="outlined" color="error" aria-haspopup="dialog" onClick={() => onChangeStatus({
          status: "Cancelled", title: "Cancel this event?", label: "Cancel event",
          text: "The post will stay visible to its audience with a Cancelled label.",
        })}>Cancel event</Button>}
        <Button variant="outlined" aria-haspopup="dialog" onClick={() => onChangeStatus({
          status: "Archived", title: "Archive this event?", label: "Archive event",
          text: "Only coordinators and administrators will be able to see this event in Manage events.",
        })}>Archive event</Button>
      </div>
    </Panel>}
  </>;
}

function EventEditor({ ctx, event, onSave, onClose }) {
  const [form, setForm] = useState({
    title: event.title || "",
    organizer: event.organizer || "",
    description: event.description || "",
    location: event.location || "",
    startsAtLocal: toEventInput(event.startsAt),
    endsAtLocal: toEventInput(event.endsAt),
    meetingUrl: event.meetingUrl || "",
    registrationUrl: event.registrationUrl || "",
    audience: event.audience || "everyone",
    postLayout: event.postLayout || "poster_first",
    usherJob: event.usherJob || "",
  });
  const [poster, setPoster] = useState(null);
  const [fileInputKey, resetFileInput] = useState(0);
  const [removePoster, setRemovePoster] = useState(false);
  const [posterError, setPosterError] = useState(null);
  const previewUrl = usePosterPreview(poster);
  const jobs = useResource((signal) => ctx.api("/jobs?type=event_usher", { signal }), [ctx.api]);
  const jobOptions = (jobs.data?.jobs || []).map((job) => ({
    value: job._id, label: job.title + (job.status === "Closed" ? " (closed)" : ""),
  }));
  if (form.usherJob && !jobOptions.some((option) => option.value === form.usherJob)) {
    jobOptions.push({ value: form.usherJob, label: "Previously linked job" });
  }
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const locationReady = form.location.trim() || form.meetingUrl.trim();
  const hasPoster = !removePoster && Boolean(poster || event.hasPoster);
  return <Editor title={event._id ? "Edit event" : "New event"}
    description={event._id ? undefined : "Drafts are visible to coordinators and administrators in Manage events."}
    valid={Boolean(form.audience && locationReady && !posterError && (!hasPoster || form.postLayout))}
    onSave={() => {
      const body = { ...form, postLayout: form.postLayout || "poster_first" };
      if (event._id && body.usherJob === (event.usherJob || "")) delete body.usherJob;
      if (removePoster) body.removePoster = true;
      if (!poster) return onSave(body);
      const upload = new FormData();
      for (const [key, value] of Object.entries(body)) upload.append(key, value);
      upload.append("poster", poster);
      return onSave(upload);
    }} onClose={onClose}>
    <div className="form-grid">
      <Field label="Event title">
        <input required maxLength={120} value={form.title} onChange={(e) => set("title", e.target.value)} />
      </Field>
      <Field label="Organizer">
        <input required maxLength={120} value={form.organizer} onChange={(e) => set("organizer", e.target.value)} />
      </Field>
      <Field label="Starts (Cairo)">
        <input type="datetime-local" required value={form.startsAtLocal} onChange={(e) => set("startsAtLocal", e.target.value)} />
      </Field>
      <Field label="Ends (Cairo)">
        <input type="datetime-local" required value={form.endsAtLocal} onChange={(e) => set("endsAtLocal", e.target.value)} />
      </Field>
      <Field label="Location" hint="Enter a venue or provide a meeting link.">
        <input maxLength={160} value={form.location} onChange={(e) => set("location", e.target.value)} />
      </Field>
      <Field label="Meeting link">
        <input type="url" maxLength={2048} value={form.meetingUrl} onChange={(e) => set("meetingUrl", e.target.value)} />
      </Field>
      <Field label="Registration link">
        <input type="url" maxLength={2048} value={form.registrationUrl} onChange={(e) => set("registrationUrl", e.target.value)} />
      </Field>
      <Select label="Audience" value={form.audience} onChange={(value) => set("audience", value)} options={audiences} required />
    </div>
    <Select label="Usher job" value={form.usherJob} onChange={(value) => set("usherJob", value)}
      options={jobOptions} empty="No usher job" helperText="Select an Event usher posting from Jobs." />
    <ErrorBox error={jobs.error} />
    <Field label="Description" hint="Describe what to expect, who can attend, and what to bring. Use a blank line to start a new paragraph.">
      <textarea rows={7} required maxLength={4000} value={form.description} onChange={(e) => set("description", e.target.value)} />
    </Field>
    <label className="field">
      <span>Poster (optional)</span>
      <input key={fileInputKey} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => {
        const file = e.target.files[0];
        if (!file) return;
        if (file.size > 4 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
          setPosterError(new Error("Choose a PNG, JPEG, or WebP image up to 4 MB."));
          setPoster(null);
          e.target.value = "";
          return;
        }
        setPosterError(null);
        setPoster(file);
        setRemovePoster(false);
      }} />
      <small>PNG, JPEG, or WebP. Up to 4 MB.</small>
    </label>
    <ErrorBox error={posterError} />
    {hasPoster &&
      <Select label="Post layout" value={form.postLayout} onChange={(value) => set("postLayout", value)}
        options={postLayouts} required />}
    {!removePoster && (previewUrl
      ? <div className="event-poster event-poster-preview"><img src={previewUrl} alt="Selected poster preview" /></div>
      : <EventPoster event={event} api={ctx.api} variant="preview" />)}
    {!removePoster && (event.hasPoster || poster) && <Button type="button" variant="outlined" onClick={() => {
      setPoster(null);
      setPosterError(null);
      resetFileInput((key) => key + 1);
      setRemovePoster(Boolean(event.hasPoster));
    }}>Remove poster</Button>}
    {removePoster && <Button type="button" variant="outlined" onClick={() => setRemovePoster(false)}>Keep current poster</Button>}
  </Editor>;
}
