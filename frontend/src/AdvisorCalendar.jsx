import React, { useEffect, useState } from 'react';
import { Button, Drawer } from '@mui/material';
import { AddToCalendar, SyncCalendar } from './personalCalendar.jsx';
import { ActionIconButton, Confirm, ErrorBox, Field, Loading, Modal, useResource } from './components.jsx';
import { AppointmentEditor } from './appointments.jsx';
import './advisorCalendar.css';

const base = '/advising-appointments';
const weekdays = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const dateValue = day => new Date(day + 'T12:00:00Z');
const iso = date => date.toISOString().slice(0, 10);
const shift = (day, n) => iso(new Date(+dateValue(day) + n * 86400000));
const monthStart = day => day.slice(0, 7) + '-01';
function moveMonth(day, n) {
  const date = dateValue(monthStart(day));
  date.setUTCMonth(date.getUTCMonth() + n);
  return iso(date);
}
const label = (day, options) => dateValue(day).toLocaleDateString('en-GB', { timeZone:'UTC', ...options });
const weekStart = day => shift(day, -dateValue(day).getUTCDay());
function monthDays(day) {
  const start = weekStart(monthStart(day)), end = moveMonth(day, 1), result = [];
  for (let d = start; d < end || result.length % 7; d = shift(d, 1)) result.push(d);
  return result;
}
const dateKey = (value, zone) => new Date(value).toLocaleDateString('sv-SE', {timeZone:zone});
const time = (value, zone) => new Date(value).toLocaleTimeString('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit'});
const minute = clock => Number(clock.slice(0,2))*60 + Number(clock.slice(3));
const initials = name => name?.split(/\s+/).slice(0,2).map(word => word[0]).join('');
const category = row => row.status || (row.blocked ? 'Blocked' : 'Available');
const rowName = row => row.studentName || category(row);
function MonthGrid({ day, selected, today, choose, entries, mini }) {
  return <div className={'ac-grid ' + (mini ? 'mini' : 'month')}>
    {weekdays.map(d => <small key={d}>{d}</small>)}
    {monthDays(day).map(d => {
      const items = entries.get(d) || [];
      return <button key={d} className={[d === selected && 'selected', d === today && 'today', d.slice(0,7) !== day.slice(0,7) && 'outside'].filter(Boolean).join(' ')}
        aria-label={d} aria-pressed={d === selected} onClick={() => choose(d)}>
        <span>{Number(d.slice(-2))}</span>{mini ? items.length > 0 && <i/> : <>
          {items.slice(0,2).map(r => <em key={r._id} data-kind={category(r)}>{rowName(r)}</em>)}
          {items.length > 2 && <small>+{items.length-2} more</small>}</>}
      </button>;
    })}
  </div>;
}
function Timeline({ dates, entries, zone, now, blocked, officeHours, open }) {
  const minutes = value => minute(time(value,zone));
  const all = dates.flatMap(d => entries.get(d) || []);
  const current = dates.includes(dateKey(now,zone)) ? minutes(now) : null;
  const recurring = d => officeHours.filter(h => h.startDate <= d && d <= h.endDate && h.day === dateValue(d).getUTCDay());
  const periods = dates.flatMap(recurring);
  const starts = [...all.map(r=>minutes(r.startsAt)), ...periods.map(h=>minute(h.startTime))];
  const ends = [...all.map(r=>minutes(r.endsAt)||1440), ...periods.map(h=>minute(h.endTime))];
  if(!starts.length){ starts.push(9*60); ends.push(15*60); }
  const first = Math.min(22,Math.floor(Math.min(...starts,current??1440)/60));
  const last = Math.min(24,Math.max(first+2, Math.ceil(Math.max(...ends,(current??0)+1)/60)));
  const hours = last-first, position = m => (m-first*60)/(hours*60)*100;
  const ticks = hours <= 5 ? hours*2 : hours;
  return <div className="ac-scroll" tabIndex={0} aria-label="Scrollable appointment timeline"><div className="ac-track" style={{minWidth:Math.max(320,ticks*106),'--hours':ticks}}>
    <div className="ac-ruler">{Array.from({length:ticks},(_,i)=><span key={i}>{String(Math.floor(first+i*hours/ticks)).padStart(2,'0')}:{i*hours%ticks?'30':'00'}</span>)}</div>
    {dates.map(d=>{
      const lanes=[];
      return <section key={d} className="ac-day"><h3 hidden={dates.length===1 && !blocked.includes(d)}>{label(d,{weekday:'short',day:'numeric',month:'short'})}{blocked.includes(d) && ' · Date blocked'}</h3>
        <div className="ac-lanes">{recurring(d).map(h=><div key={h._id} className="ac-band" style={{left:position(minute(h.startTime))+'%',width:(minute(h.endTime)-minute(h.startTime))/(hours*60)*100+'%'}}><small>Office hours &middot; {h.location||'Location to be arranged'}</small></div>)}{(entries.get(d)||[]).map(row=>{
          const start=minutes(row.startsAt), end=minutes(row.endsAt)||1440;
          let lane=lanes.findIndex(until=>until<=start);
          if(lane<0) lane=lanes.length;
          // Reserve space for readable labels even for a five-minute booking.
          lanes[lane]=Math.max(end,start+94);
          const width=position(end)-position(start);
          return <div key={row._id} className="ac-item" style={{left:position(start)+'%',width:width+'%','--remaining':(100-position(start))+'cqw',top:lane*86+37}} data-kind={category(row)}>
            <button title={[rowName(row),time(row.startsAt,zone)+'–'+time(row.endsAt,zone),row.reason||row.location].filter(Boolean).join(' · ')} onClick={()=>open(row)}>
              <b>{row.studentName && <i>{initials(row.studentName)}</i>}{rowName(row)}</b>
              <small>{time(row.startsAt,zone)}–{time(row.endsAt,zone)}</small><small>{row.status==='Cancelled'?'Cancelled':row.reason||row.location}</small>
            </button></div>;
        })}
        <div style={{height:Math.max(dates.length===1?390:105,lanes.length*86+55)}}/>
        {!lanes.length && <small className="ac-quiet">{blocked.includes(d)?'Availability blocked':'No meetings or slots'}</small>}
        {current!==null && d===dateKey(now,zone) && <div className="ac-now" style={{left:position(current)+'%'}} title={'Now · '+time(now,zone)}/>}
        </div></section>;
    })}
  </div></div>;
}

export function AdvisorCalendar({ctx}) {
  const [now,setNow]=useState(()=>new Date());
  const [picked,pick]=useState(''), [mode,setMode]=useState('Day'), [miniMonth,setMiniMonth]=useState('');
  const [revision,refresh]=useState(0), [active,setActive]=useState(null), [hoursOpen,setHoursOpen]=useState(false);
  const [editor,edit]=useState(null), [confirm,ask]=useState(null), [exception,setException]=useState('');
  const meetings=useResource(signal=>ctx.api(base+'?view=all',{signal}),[ctx.api,revision]);
  const zone=meetings.data?.timeZone || 'Africa/Cairo', today=dateKey(now,zone), day=picked||today;
  const month=miniMonth||day, dates=mode==='Week'?Array.from({length:7},(_,i)=>shift(weekStart(day),i)):mode==='Month'?monthDays(day):[day];
  const from=[dates[0],monthDays(month)[0]].sort()[0], to=[dates.at(-1),monthDays(month).at(-1)].sort().at(-1);
  const availability=useResource(signal=>ctx.api(base+'/availability?from='+from+'&to='+to,{signal}),[ctx.api,from,to,revision]);
  useEffect(()=>{const id=setInterval(()=>setNow(new Date()),30000);return ()=>clearInterval(id);},[]);
  useEffect(()=>{const id=setInterval(()=>refresh(n=>n+1),60000);return ()=>clearInterval(id);},[]);
  const rows=meetings.data?.appointments||[], data=availability.data||{}, blocked=data.blockedDates||[];
  const entries=new Map();
  const booked=new Set(rows.filter(r=>r.status==='Confirmed').map(r=>r.slotId));
  for(const row of [...rows,...(data.slots||[]).filter(r=>(r.available||r.blocked)&&!booked.has(r._id))].sort((a,b)=>new Date(a.startsAt)-new Date(b.startsAt))){
    const key=dateKey(row.startsAt,zone);
    if(!entries.has(key))entries.set(key,[]);
    entries.get(key).push(row);
  }
  function select(d){pick(d);setMiniMonth(d);}
  function go(d){select(d);setMode('Day');}
  function step(n){select(mode==='Month'?moveMonth(day,n):shift(day,n*(mode==='Week'?7:1)));}
  async function mutate(path,method,body){
    const result=await ctx.api(base+path,{method,...(body?{body}:{})});
    ctx.notify(result.message);refresh(n=>n+1);setActive(null);
  }
  const visibleRows = dates.flatMap(d => entries.get(d) || []);
  const meetingCount = visibleRows.filter(r => r.status).length;
  const slotCount = visibleRows.filter(r => r.available).length;
  const openHours=()=>{setException(day<today?today:day);setHoursOpen(true);};
  const agenda=rows.filter(r=>r.status==='Confirmed' && new Date(r.endsAt)>now);
  return <div className="ac-workspace">
    <header className="ac-title"><div><h1>Advising appointments</h1><small>Manage your availability and student meetings.</small></div>
      <div className="personal-calendar-actions"><SyncCalendar ctx={ctx} /><Button variant="contained" onClick={openHours}>Set availability</Button></div></header>
    <ErrorBox error={meetings.error||availability.error}/>
    <div className="ac-layout"><aside>
      <div className="ac-controls"><strong>{label(month,{month:'long',year:'numeric'})}</strong><button aria-label="Previous month" onClick={()=>select(moveMonth(month,-1))}>‹</button><button aria-label="Next month" onClick={()=>select(moveMonth(month,1))}>›</button></div>
      <MonthGrid mini day={month} selected={day} today={today} choose={go} entries={entries}/>
      <h2>Upcoming appointments</h2>
      <div className="ac-agenda">{agenda.map(r=><button key={r._id} onClick={()=>go(dateKey(r.startsAt,zone))}><i>{initials(r.studentName)}</i><span><b>{r.studentName}</b><small>{r.reason}</small><small>{label(dateKey(r.startsAt,zone),{day:'numeric',month:'short'})} · {time(r.startsAt,zone)}</small></span></button>)}
      {!agenda.length&&!meetings.loading&&<small>No upcoming appointments.</small>}</div>
    </aside><section className="ac-main">
      <div className="ac-toolbar"><div className="ac-controls"><button aria-label="Previous period" onClick={()=>step(-1)}>‹</button><button onClick={()=>select(today)}>Today</button><button aria-label="Next period" onClick={()=>step(1)}>›</button></div>
      <div className="ac-modes">{['Day','Week','Month'].map(m=><button key={m} aria-pressed={mode===m} onClick={()=>setMode(m)}>{m}</button>)}</div></div>
      <div className="ac-heading"><h2>{mode==='Month'?label(day,{month:'long',year:'numeric'}):mode==='Week'?label(dates[0],{day:'numeric',month:'short'})+' – '+label(dates[6],{day:'numeric',month:'short',year:'numeric'}):label(day,{weekday:'long',day:'numeric',month:'long'})}</h2><small>{zone}</small></div>
      <p className="ac-count">{meetingCount} {meetingCount === 1 ? 'appointment' : 'appointments'} &middot; {slotCount} available {slotCount === 1 ? 'slot' : 'slots'}</p>
      {availability.loading||meetings.loading?<Loading/>:mode==='Month'?<MonthGrid day={day} selected={day} today={today} choose={go} entries={entries}/>:<Timeline dates={dates} entries={entries} zone={zone} now={now} blocked={blocked} officeHours={data.hours||[]} open={setActive}/>}
      <div className="ac-legend">{['Confirmed','Available','Blocked','Completed','Cancelled'].map(s=><span key={s} data-kind={s}>{s==='Confirmed'?'Booked':s}</span>)}</div>
    </section></div>
    <Drawer anchor="right" open={!!active} onClose={()=>setActive(null)}>{active&&<div className="ac-drawer"><div className="ac-controls"><h2>{active.status?'Meeting details':'Appointment slot'}</h2><Button onClick={()=>setActive(null)}>Close</Button></div><h3>{rowName(active)}</h3><p>{active.studentId}</p>
    <dl>{Object.entries({Status:category(active),Date:dateKey(active.startsAt,zone),Time:time(active.startsAt,zone)+'–'+time(active.endsAt,zone)+' · '+zone,Location:active.location||'To be arranged',Reason:active.reason,'Cancellation reason':active.cancellationReason}).filter(([,v])=>v).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {active.status==='Confirmed'&&new Date(active.startsAt)>now&&<Button color="error" onClick={()=>edit({kind:'cancel',record:active})}>Cancel appointment</Button>}
    {active.status==='Confirmed'&&<AddToCalendar ctx={ctx} kind="appointment" id={active._id}/>}
    {!active.status&&<><Button onClick={()=>edit({kind:'slot',record:active})}>Edit slot</Button>
    {!blocked.includes(dateKey(active.startsAt,zone))&&<Button onClick={()=>ask({title:active.blocked?'Reopen slot':'Block slot',path:'/slots/'+active._id,method:'PATCH',body:{blocked:!active.blocked}})}>{active.blocked?'Reopen slot':'Block slot'}</Button>}
    <Button color="error" onClick={()=>ask({title:'Remove slot',path:'/slots/'+active._id,method:'DELETE'})}>Remove slot</Button></>}</div>}</Drawer>
    <Drawer anchor="right" open={hoursOpen} onClose={()=>setHoursOpen(false)}>
      <div className="ac-drawer ac-availability">
        <header><div><h2>Weekly availability</h2><small>Recurring office hours &middot; {zone}</small></div>
          <button className="ac-close" aria-label="Close weekly availability" title="Close" onClick={()=>setHoursOpen(false)}>&times;</button>
        </header>
        {weekdays.map((w,i)=>{
          const hours=(data.hours||[]).filter(h=>h.day===i).sort((a,b)=>a.startTime.localeCompare(b.startTime));
          return <section className="ac-hours" key={w}>
            <header><b>{w}</b>{!hours.length&&<small>No hours</small>}
              <button className="ac-add" aria-label={'Add office hours on '+w} onClick={()=>edit({kind:'hours',record:{day:i}})}>+ Add</button>
            </header>
            {hours.map(h=><article key={h._id}>
              <div><strong>{h.startTime}&ndash;{h.endTime}</strong><small>{h.duration} min{h.location && <> &middot; {h.location}</>}</small>
                <small>{label(h.startDate,{day:'numeric',month:'short',...(h.startDate.slice(0,4)!==h.endDate.slice(0,4)?{year:'numeric'}:{})})} &ndash; {label(h.endDate,{day:'numeric',month:'short',year:'numeric'})}</small>
              </div>
              <div className="ac-hour-actions"><ActionIconButton icon="edit" label={'Edit '+w+' office hours at '+h.startTime} onClick={()=>edit({kind:'hours',record:h})}/>
                <ActionIconButton icon="delete" label={'Remove '+w+' office hours at '+h.startTime} onClick={()=>ask({title:'Remove office hours',path:'/office-hours/'+h._id,method:'DELETE'})}/></div>
            </article>)}
          </section>;
        })}
        <section className="ac-exceptions"><h3>Date exceptions</h3>
          <p>Block new bookings for a day. Confirmed meetings stay scheduled.</p>
          <div className="ac-exception-input"><Field label="Block a date"><input type="date" min={today} value={exception} onChange={e=>setException(e.target.value)}/></Field>
            <Button variant="contained" disabled={!exception||exception<today||blocked.includes(exception)} onClick={()=>ask({title:'Block '+exception,path:'/exceptions/'+exception,method:'PUT'})}>Block date</Button></div>
          {blocked.filter(d=>d>=today).sort().map(d=><div className="ac-exception-row" key={d}>{label(d,{day:'numeric',month:'short',year:'numeric'})}<Button onClick={()=>ask({title:'Reopen '+d,path:'/exceptions/'+d,method:'DELETE'})}>Reopen</Button></div>)}
        </section>
      </div>
    </Drawer>
    {editor&&<AppointmentEditor editor={editor} timeZone={zone} today={today} onClose={()=>edit(null)} onSave={body=>{
      const {kind,record}=editor;
      if(kind==='hours')return mutate('/office-hours'+(record._id?'/'+record._id:''),record._id?'PUT':'POST',body);
      return kind==='slot'?mutate('/slots/'+record._id,'PATCH',body):mutate('/'+record._id+'/cancel','POST',body);
    }}/>}
    {confirm&&<Confirm title={confirm.title+'?'} text="Existing confirmed appointments keep their time and location." confirmLabel={confirm.title} onConfirm={()=>mutate(confirm.path,confirm.method,confirm.body)} onClose={()=>ask(null)}/>}
  </div>;
}
