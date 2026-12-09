import React, { useEffect, useState } from 'react';
import { Button } from '@mui/material';
import { PageTitle } from './App.jsx';
import { Badge, Confirm, Empty, ErrorBox, Field, Loading, Modal, Notice, Panel, Select, Table, Tabs, useResource } from './components.jsx';
import './appointments.css';

const base = '/advising-appointments';
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const when = item => new Date(item.startsAt).toLocaleString('en-GB', { timeZone: item.timeZone, dateStyle: 'medium', timeStyle: 'short' });
const endTime = item => new Date(item.endsAt).toLocaleTimeString('en-GB', { timeZone: item.timeZone, hour: '2-digit', minute: '2-digit' });
const localInput = (value, timeZone) => new Intl.DateTimeFormat('sv-SE', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(new Date(value)).replace(' ', 'T');
const rangeQuery = range => new URLSearchParams(Object.entries(range).filter(([, value]) => value)).toString();

export function AdvisingAppointments({ ctx }) {
  const advisor = ctx.role === 'advisor';
  const [tab, setTab] = useState(advisor ? 'appointments' : 'available');
  const [view, setView] = useState('upcoming');
  const [status, setStatus] = useState('');
  const [date, setDate] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState(null);
  const [removing, setRemoving] = useState(null);
  const refresh = () => setRevision(value => value + 1);
  useEffect(() => {
    const timer = setInterval(() => setRevision(value => value + 1), 30000);
    return () => clearInterval(timer);
  }, []);
  const availability = useResource(signal => ctx.api(`${base}/availability?${rangeQuery(range)}`, { signal }),
    [ctx.api, range.from, range.to, revision]);
  const history = useResource(signal => ctx.api(`${base}?${rangeQuery({ view, status, date })}`, { signal }),
    [ctx.api, view, status, date, revision]);
  const timeZone = availability.data?.timeZone || history.data?.timeZone || 'Africa/Cairo';
  const today = localInput(new Date(), timeZone).slice(0, 10);
  async function mutate(path, method, body) {
    try {
      const result = await ctx.api(base + path, { method, ...(body ? { body } : {}) });
      ctx.notify(result.message);
      refresh();
      return result;
    } catch (error) {
      refresh();
      throw error;
    }
  }
  const slots = availability.data?.slots || [];
  const rows = history.data?.appointments || [];
  const slotActions = row => advisor
    ? row.available ? <div className="appointment-actions"><Button onClick={() => setEditor({ kind: 'slot', record: row })}>Edit slot</Button>
      <Button color="error" onClick={() => setRemoving({ kind: 'slot', record: row })}>Remove slot</Button></div> : <Badge>Booked</Badge>
    : <Button variant="contained" onClick={() => setEditor({ kind: 'book', record: row })}>Book Appointment</Button>;
  return <>
    <PageTitle title="Advising appointments" description={advisor
      ? 'Manage your office hours and meetings with your assigned students.'
      : 'Book a meeting with your assigned academic advisor and keep track of your appointments.'} />
    <Tabs label="Advising appointments sections" value={tab} onChange={setTab}
      tabs={advisor ? [['appointments', 'Booked appointments'], ['hours', 'Office hours'], ['available', 'Appointment slots']]
        : [['available', 'Book an appointment'], ['appointments', 'My appointments']]} />
    <p className="muted">Times are shown in the university timezone: {timeZone}.</p>
    {tab === 'appointments' ? <>
      <div className="appointment-filters">
        <Select label="Show" value={view} onChange={setView} empty={null} options={[
          { value: 'upcoming', label: 'Upcoming' }, { value: 'previous', label: 'Previous' }, { value: 'all', label: 'All appointments' },
        ]} />
        <Select label="Status" value={status} onChange={setStatus} empty="All statuses" options={['Confirmed', 'Cancelled', 'Completed']} />
        <Field label="Meeting date"><input type="date" value={date} onChange={event => setDate(event.target.value)} /></Field>
        {(date || status) && <Button onClick={() => { setDate(''); setStatus(''); }}>Clear filters</Button>}
      </div>
      <ErrorBox error={history.error} />
      {history.loading ? <Loading /> : !history.error && <Panel title={advisor ? 'Appointments with your students' : 'Your appointments'}>
        <Table label="Advising appointments" rows={rows} empty="No appointments match these filters." columns={[
          { label: advisor ? 'Student' : 'Advisor', render: row => advisor ? <><b>{row.studentName}</b><small>{row.studentId}</small></> : row.advisorName },
          { label: 'Meeting', render: row => <><b>{when(row)} – {endTime(row)}</b><small>{row.duration} minutes · {row.timeZone}</small><small>{row.location || 'Location to be arranged'}</small></> },
          { label: 'Reason', render: row => <div className="appointment-reason">{row.reason}</div> },
          { label: 'Status', render: row => <><Badge>{row.status}</Badge>{row.cancellationReason && <p className="appointment-reason"><b>Cancellation reason:</b> {row.cancellationReason}</p>}</> },
          ...(advisor ? [{ label: 'Actions', render: row => row.status === 'Confirmed' && new Date(row.startsAt) > new Date()
            ? <Button color="error" onClick={() => setEditor({ kind: 'cancel', record: row })}>Cancel appointment</Button> : '—' }] : []),
        ]} />
      </Panel>}
    </> : <>
      <ErrorBox error={availability.error} />
      {availability.loading ? <Loading /> : !availability.error && (tab === 'hours' ? <Panel title="Weekly office hours"
        action={<Button variant="contained" onClick={() => setEditor({ kind: 'hours', record: {} })}>Add office hours</Button>}>
        <Notice>Office hours repeat weekly during the selected date range. Editing or removing hours keeps confirmed appointments at their original times. Changes regenerate unbooked slots for that entry.</Notice>
        <Table label="Weekly office hours" rows={availability.data?.hours || []} empty="Add office hours so your assigned students can book meetings." columns={[
          { label: 'Day and time', render: row => <><b>{days[row.day]} · {row.startTime}–{row.endTime}</b><small>{row.timeZone}</small></> },
          { label: 'Date range', render: row => `${row.startDate} to ${row.endDate}` },
          { label: 'Slot duration', render: row => `${row.duration} minutes` },
          { label: 'Location', render: row => row.location || 'To be arranged' },
          { label: 'Actions', render: row => <div className="appointment-actions"><Button onClick={() => setEditor({ kind: 'hours', record: row })}>Edit</Button>
            <Button color="error" onClick={() => setRemoving({ kind: 'hours', record: row })}>Remove</Button></div> },
        ]} />
      </Panel> : <>
        <Panel title={advisor ? 'Your appointment slots' : `Your advisor: ${availability.data?.advisor?.fullName || ''}`}>
          <div className="appointment-filters">
            <Field label="From date"><input type="date" min={today} value={range.from} onChange={event => setRange({ ...range, from: event.target.value })} /></Field>
            <Field label="Through date"><input type="date" min={range.from || today} value={range.to} onChange={event => setRange({ ...range, to: event.target.value })} /></Field>
            {(range.from || range.to) && <Button onClick={() => setRange({ from: '', to: '' })}>Reset dates</Button>}
          </div>
          <p className="muted">Showing {availability.data?.from} through {availability.data?.to}.</p>
          {!advisor && <Notice>Select a time and enter your meeting reason. Your appointment is confirmed immediately.</Notice>}
          {!slots.length ? <Empty title="No available appointment slots">{advisor ? 'Add office hours or choose a different date range.' : 'Your advisor has no available slots in this date range. Try another range or check again later.'}</Empty>
            : <>
            <div className="appointment-slot-table"><Table label="Advising appointment slots" rows={slots} columns={[
              { label: 'Date and time', render: row => <><b>{when(row)} – {endTime(row)}</b><small>{row.timeZone}</small></> },
              { label: 'Duration', render: row => `${row.duration} minutes` },
              { label: 'Location', render: row => row.location || 'To be arranged' },
              { label: 'Actions', render: slotActions },
            ]} /></div>
            <div className="appointment-slot-cards" aria-label="Advising appointment slots">
              {slots.map(slot => <article key={slot._id}>
                <b>{when(slot)} – {endTime(slot)}</b>
                <p>{slot.duration} minutes · {slot.timeZone}</p>
                <p>{slot.location || 'Location to be arranged'}</p>
                {slotActions(slot)}
              </article>)}
            </div>
            </>}
        </Panel>
      </>)}
    </>}
    {editor && <AppointmentEditor key={`${editor.kind}:${editor.record._id || 'new'}`} editor={editor} timeZone={timeZone} today={today}
      onClose={() => setEditor(null)} onSave={async body => {
        const { kind, record } = editor;
        if (kind === 'hours') return mutate(`/office-hours${record._id ? `/${record._id}` : ''}`, record._id ? 'PUT' : 'POST', body);
        if (kind === 'slot') return mutate(`/slots/${record._id}`, 'PATCH', body);
        if (kind === 'cancel') return mutate(`/${record._id}/cancel`, 'POST', body);
        await mutate('', 'POST', { slotId: record._id, ...body });
        setTab('appointments'); setView('upcoming'); setDate(''); setStatus('');
      }} />}
    {removing && <Confirm title={removing.kind === 'hours' ? 'Remove office hours?' : 'Remove this slot?'}
      text={removing.kind === 'hours' ? 'Unbooked slots from this entry will be removed. Confirmed appointments will keep their original times and locations.' : 'Students will no longer be able to book this slot.'}
      confirmLabel="Remove" onClose={() => setRemoving(null)}
      onConfirm={() => mutate(`/${removing.kind === 'hours' ? 'office-hours' : 'slots'}/${removing.record._id}`, 'DELETE')} />}
  </>;
}

function AppointmentEditor({ editor: { kind, record }, timeZone, today, onSave, onClose }) {
  const slotStart = record.startsAt ? localInput(record.startsAt, record.timeZone) : '';
  const slotEnd = record.endsAt ? localInput(record.endsAt, record.timeZone) : '';
  const [form, setForm] = useState(kind === 'hours' ? {
    day: record.day ?? new Date(`${today}T12:00:00Z`).getUTCDay(), startDate: record.startDate || today,
    endDate: record.endDate || new Date(+new Date(`${today}T12:00:00Z`) + 28 * 86400000).toISOString().slice(0, 10),
    startTime: record.startTime || '09:00', endTime: record.endTime || '11:00', duration: record.duration || 20, location: record.location || '',
  } : kind === 'slot' ? { date: slotStart.slice(0, 10), startTime: slotStart.slice(11, 16), endTime: slotEnd.slice(11, 16), location: record.location || '' }
    : { reason: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const formId = React.useId();
  const title = kind === 'book' ? 'Book Appointment' : kind === 'cancel' ? 'Cancel appointment' : kind === 'slot' ? 'Edit appointment slot' : record._id ? 'Edit office hours' : 'Add office hours';
  const field = (label, key, type, props = {}) => <Field label={label}><input type={type} value={form[key]} required
    onChange={event => set(key, type === 'number' ? Number(event.target.value) : event.target.value)} {...props} /></Field>;
  return <Modal title={title} onClose={onClose} busy={busy} actions={<>
    <Button disabled={busy} onClick={onClose}>Back</Button>
    <Button type="submit" form={formId} variant="contained" color={kind === 'cancel' ? 'error' : 'primary'} loading={busy}>
      {kind === 'book' ? 'Book Appointment' : kind === 'cancel' ? 'Cancel appointment' : 'Save'}
    </Button>
  </>}>
    <form id={formId} onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      setBusy(true); setError(null);
      try { await onSave(form); onClose(); }
      catch (failure) { setError(failure); }
      finally { setBusy(false); }
    }}>
      <ErrorBox error={error} />
      <p className="muted">Times in {record.timeZone || timeZone}.</p>
      {kind === 'hours' ? <>
        <Select label="Weekday" value={form.day} onChange={value => set('day', Number(value))} empty={null}
          options={days.map((label, value) => ({ value, label }))} />
        <div className="appointment-form-grid">{field('Start date', 'startDate', 'date')}{field('End date', 'endDate', 'date', { min: form.startDate })}
          {field('Start time', 'startTime', 'time')}{field('End time', 'endTime', 'time')}</div>
        {field('Appointment duration (minutes)', 'duration', 'number', { min: 5, max: 240, step: 1 })}
        <p className="muted">The duration must divide the office hours evenly. For example, 09:00–11:00 allows six 20-minute appointments.</p>
        {field('Location (optional)', 'location', 'text', { required: false, maxLength: 200 })}
        {record._id && <Notice>Confirmed appointments keep their original times. Individually edited or removed unbooked slots for this entry will be regenerated.</Notice>}
      </> : kind === 'slot' ? <>
        {field('Date', 'date', 'date', { min: today })}
        <div className="appointment-form-grid">{field('Start time', 'startTime', 'time')}{field('End time', 'endTime', 'time')}</div>
        {field('Location (optional)', 'location', 'text', { required: false, maxLength: 200 })}
      </> : <>
        <p><b>{when(record)} – {endTime(record)}</b><br />{record.location || 'Location to be arranged'}</p>
        {kind === 'book' && <Notice>Your booking will be confirmed immediately. No advisor approval is required.</Notice>}
        <Field label={kind === 'cancel' ? 'Cancellation reason' : 'Reason for your appointment'}>
          <textarea required rows={4} maxLength={2000} value={form.reason} onChange={event => set('reason', event.target.value)} />
        </Field>
        {kind === 'cancel' && <p className="muted">The student will see your reason in their appointment history and receive a notification and email.</p>}
      </>}
    </form>
  </Modal>;
}
