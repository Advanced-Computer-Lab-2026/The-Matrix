import React, { useEffect, useState } from 'react';
import { Button } from '@mui/material';
import { PageTitle } from './App.jsx';
import { Badge, Empty, ErrorBox, Field, Loading, Select, Tabs, useResource } from './components.jsx';
import { AddToCalendar } from './personalCalendar.jsx';
const base = '/advising-appointments';
const categories = ['Course registration', 'Graduation planning', 'Academic progress', 'Schedule issues', 'Other'];
const dayKey = (value, zone) => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date(value));
const dateLabel = date => new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday:'long', day:'numeric', month:'long', year:'numeric', timeZone:'UTC' });
const time = row => new Date(row.startsAt).toLocaleTimeString('en-GB', { timeZone:row.timeZone, hour:'2-digit', minute:'2-digit' }) + ' – ' + new Date(row.endsAt).toLocaleTimeString('en-GB', { timeZone:row.timeZone, hour:'2-digit', minute:'2-digit' });
const monthMove = (month, offset) => new Date(Date.UTC(Number(month.slice(0,4)), Number(month.slice(5,7))-1+offset, 1)).toISOString().slice(0,7);
export function StudentAppointments({ ctx }) {
  const [tab,setTab] = useState(['history', 'past'].includes(ctx.appointmentView) ? 'appointments' : 'available');
  const [view,setView] = useState(ctx.appointmentView === 'past' ? 'previous' : 'upcoming');
  const [revision,setRevision] = useState(0), [date,setDate] = useState(''), [month,setMonth] = useState('');
  const [selected,setSelected] = useState(null), [step,setStep] = useState(1), [category,setCategory] = useState(categories[0]);
  const [description,setDescription] = useState(''), [busy,setBusy] = useState(false), [error,setError] = useState(null);
  const [confirmed,setConfirmed] = useState(null), [reschedule,setReschedule] = useState(null), [cancelling,setCancelling] = useState(null), [cancelReason,setCancelReason] = useState('');
  const refresh = () => setRevision(v=>v+1);
  useEffect(()=>{const timer=setInterval(refresh,30000);return ()=>clearInterval(timer);},[]);
  const forSupport = reschedule ? Boolean(reschedule.supportCase) : ctx.appointmentView === 'back-on-track';
  const availability = useResource(signal=>ctx.api(`${base}/availability?days=366${forSupport ? '&purpose=back-on-track' : ''}`,{signal}),[ctx.api,revision,forSupport]);
  const history = useResource(signal=>ctx.api(`${base}?view=${view}`,{signal}),[ctx.api,view,revision]);
  const zone = availability.data?.timeZone || history.data?.timeZone || 'Africa/Cairo';
  const today = dayKey(new Date(),zone);
  const slots = availability.data?.slots || [];
  const eligible = slot => slot.available !== false && !slot.conflicts?.length && new Date(slot.startsAt)>new Date();
  useEffect(()=>{
    if (!availability.data) return;
    const nearest=slots.find(eligible);
    if (!date && nearest) { const key=dayKey(nearest.startsAt,zone);setDate(key);setMonth(key.slice(0,7)); }
    if (!month && !nearest) setMonth(today.slice(0,7));
    if (selected && !slots.some(s=>s._id===selected._id && eligible(s))) {setSelected(null);setStep(1);}
  },[availability.data]);
  const shownMonth=month || today.slice(0,7);
  const monthStart=new Date(shownMonth+'-01T12:00:00Z');
  const count=new Date(Date.UTC(monthStart.getUTCFullYear(),monthStart.getUTCMonth()+1,0)).getUTCDate();
  const daily=slots.filter(s=>dayKey(s.startsAt,zone)===date);
  const advisor=availability.data?.advisor;
  async function submit(event) {
    event.preventDefault(); if(busy || !selected) return;setBusy(true);setError(null);
    try {const result=await ctx.api(reschedule ? `${base}/${reschedule._id}/reschedule` : base,{method:'POST',body:{slotId:selected._id,reason:category+(description.trim() ? ': '+description.trim() : ''),purpose:forSupport ? 'back-on-track' : undefined}});setConfirmed(result.appointment);setReschedule(null);setSelected(null);setStep(1);refresh();ctx.notify(result.message);}
    catch(e){setError(e);refresh();setStep(1);setSelected(null);}finally{setBusy(false);}
  }
  const details = row => <><b>{row.advisorName || advisor?.fullName}</b><p>{dateLabel(dayKey(row.startsAt,zone))} · {time(row)}</p><p>{row.duration} minutes · {row.location || 'Location to be arranged'}</p></>;
  return <div className="student-appointments">
    <PageTitle title="Advising appointments" description={forSupport ? "Book time with your Back on Track advisor." : "Make time for your next step. Connect with your academic advisor."} />
    <Tabs label="Advising appointments sections" value={tab} onChange={value=>{setTab(value);setConfirmed(null);setError(null);}} tabs={[["available","Book an appointment"],["appointments","My appointments"]]} />
    <ErrorBox error={error} />
    {tab==='appointments' ? <>
      <Tabs label="Appointment history" value={view} onChange={setView} tabs={[["upcoming","Upcoming"],["previous","Previous"]]} />
      <ErrorBox error={history.error}/>{history.loading ? <Loading/> : !history.error && <div className="booking-history">{!history.data?.appointments?.length ? <Empty title={view==='upcoming'?'Your next conversation starts here':'No previous appointments'}>{view==='upcoming'?'Choose a date and time to meet with your advisor.':'Your past meetings will appear here.'}{view==='upcoming' && <Button onClick={()=>setTab('available')}>Book an appointment</Button>}</Empty> : history.data.appointments.map(row=><article className="booking-summary" key={row._id}>
        <div className="booking-date"><span>{new Date(row.startsAt).toLocaleDateString('en-GB',{timeZone:zone,month:'short'})}</span><strong>{dayKey(row.startsAt,zone).slice(-2)}</strong></div>
        <div className="booking-summary-body">{details(row)}<p className="appointment-reason">{row.reason}</p>{row.cancellationReason && <p>Cancellation: {row.cancellationReason}</p>}
          {row.meetingSummary && <p>Meeting summary: {row.meetingSummary}</p>}{row.followUpActions && <p>Follow-up: {String(row.followUpActions)}</p>}
          {row.status==='Confirmed' && new Date(row.startsAt)>new Date() && <div className="appointment-actions"><AddToCalendar ctx={ctx} kind="appointment" id={row._id}/><Button onClick={()=>{setReschedule(row);setTab('available');setStep(1);setSelected(null);setConfirmed(null);}}>Reschedule</Button><Button color="error" onClick={()=>{setCancelling(row);setCancelReason('');}}>Cancel</Button></div>}
          {cancelling?._id===row._id && <form onSubmit={async e=>{e.preventDefault();setBusy(true);try{await ctx.api(`${base}/${row._id}/cancel`,{method:'POST',body:{reason:cancelReason}});setCancelling(null);refresh();}catch(e){setError(e);}finally{setBusy(false);}}}><Field label="Cancellation reason"><textarea required maxLength={2000} value={cancelReason} onChange={e=>setCancelReason(e.target.value)}/></Field><Button onClick={()=>setCancelling(null)}>Keep appointment</Button><Button type="submit" color="error" disabled={busy}>Confirm cancellation</Button></form>}
        </div><Badge>{row.status}</Badge></article>)}</div>}
    </> : confirmed ? <section className="booking-success" role="status"><span className="booking-check">&#10003;</span><h2>Appointment confirmed</h2><p>Your time with your advisor is reserved.</p><div>{details(confirmed)}<p className="appointment-reason">{confirmed.reason}</p></div><div className="appointment-actions"><AddToCalendar ctx={ctx} kind="appointment" id={confirmed._id}/><Button variant="contained" onClick={()=>{setTab('appointments');setView('upcoming');setConfirmed(null);}}>View my appointments</Button></div></section> : <>
      <ErrorBox error={availability.error}/>{availability.loading && !availability.data ? <Loading/> : !availability.error && <>
      <header className="booking-advisor"><span className="booking-avatar" aria-hidden="true">{advisor?.fullName?.split(' ').map(n=>n[0]).slice(0,2).join('')}</span><div><small>Your academic advisor</small><h2>{advisor?.fullName || 'Academic advisor'}</h2><span>{advisor?.roleLabel || 'Academic advisor'}</span></div>{selected && <div className="booking-meta">{selected.duration} minutes<br/>{selected.location || 'Location to be arranged'}</div>}</header>
      <p className="booking-steps"><span className={step===1?'active':''}>1 · Date & time</span><span className={step===2?'active':''}>2 · Meeting details</span></p>
      {reschedule && <p className="booking-hint">Rescheduling your appointment. Your original time stays reserved until the new booking is confirmed. <Button onClick={()=>setReschedule(null)}>Stop rescheduling</Button></p>}
      {step===1 ? <div className="booking-grid"><section aria-label="Select a date"><h2>Select a date</h2><div className="booking-month"><Button aria-label="Previous month" disabled={shownMonth<=today.slice(0,7)} onClick={()=>setMonth(monthMove(shownMonth,-1))}>‹</Button><b>{monthStart.toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'})}</b><Button aria-label="Next month" disabled={shownMonth>=availability.data?.to?.slice(0,7)} onClick={()=>setMonth(monthMove(shownMonth,1))}>›</Button></div><div className="booking-calendar">{['Su','Mo','Tu','We','Th','Fr','Sa'].map(d=><small key={d}>{d}</small>)}{Array.from({length:monthStart.getUTCDay()},(_,i)=><span key={'blank'+i}/>)}{Array.from({length:count},(_,i)=>{const key=shownMonth+'-'+String(i+1).padStart(2,'0');const available=key>=today && slots.some(s=>dayKey(s.startsAt,zone)===key && eligible(s));return <button type="button" key={key} disabled={!available} aria-label={dateLabel(key)+(available?', appointments available':' – no available appointments')} aria-pressed={date===key} className={date===key?'selected':available?'available':''} onClick={()=>{setDate(key);setSelected(null);}}>{i+1}</button>;})}</div><p className="booking-legend">&#9679; Available dates</p></section>
      <section className="booking-times" aria-label="Available appointment times"><h2>{date ? dateLabel(date) : 'Find your next appointment'}</h2><p className="muted">{daily.filter(eligible).length} available times · conflict-free times recommended</p><div className="booking-time-grid">{daily.map(slot=><button type="button" key={slot._id} aria-pressed={selected?._id===slot._id} disabled={!eligible(slot)} className={(selected?._id===slot._id?'selected ':'')+(slot.conflicts?.length?'conflict':'')} onClick={()=>setSelected(slot)}>{time(slot)}{slot.conflicts?.length ? <small>{slot.conflicts.join('; ')}</small> : slot.available===false ? <small>Unavailable</small> : <small>{slot.duration} min{selected?._id===slot._id?' · Selected':' · Fits your schedule'}</small>}</button>)}</div>{!daily.length && <Empty title="No times available">Select a highlighted date, or check another month.</Empty>}<Button fullWidth variant="contained" disabled={!selected || busy} onClick={()=>setStep(2)}>Continue &#8594;</Button></section></div> : <form className="booking-review" onSubmit={submit}><h2>Tell us about your meeting</h2><div className="booking-review-details">{details(selected)}</div><Select label="Meeting reason" value={category} onChange={setCategory} empty={null} options={categories}/><Field label="Additional details"><textarea rows={4} required={category==='Other'} maxLength={1900} placeholder="What would you like your advisor to know?" value={description} onChange={e=>setDescription(e.target.value)}/></Field><p className="muted">Your appointment will be confirmed immediately.</p><div className="appointment-actions"><Button disabled={busy} onClick={()=>setStep(1)}>Back</Button><Button type="submit" variant="contained" loading={busy}>Confirm appointment</Button></div></form>}
      <p className="booking-timezone">All times in {zone}</p></>}
    </>}
  </div>;
}

