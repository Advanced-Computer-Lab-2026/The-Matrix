import { StudentAppointments } from './StudentAppointments.jsx';
import React, { useEffect, useState } from 'react';
import { Button } from '@mui/material';
import { PageTitle } from './App.jsx';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, Notice, Panel, Select, Table, Tabs, useResource } from './components.jsx';
import { AdvisorCalendar } from './AdvisorCalendar.jsx';
import { AddToCalendar } from './personalCalendar.jsx';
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
  return ctx.role === 'advisor' ? <AdvisorCalendar ctx={ctx} /> : <StudentAppointments ctx={ctx} />;
}

export function AppointmentEditor({ editor: { kind, record }, timeZone, today, onSave, onClose }) {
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
