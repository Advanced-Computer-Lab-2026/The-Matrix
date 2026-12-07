import React, { useEffect, useState } from 'react';
import { Button, Checkbox, FormControlLabel } from '@mui/material';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, Notice, Panel, Pagination, Select, Table, useResource } from './components.jsx';
import { summerDate, windowOpen, movePreference } from './summerRequestPresentation.js';
const root = '/summer-requests/periods';
const next = { DRAFT: 'REQUESTS_OPEN', REQUESTS_OPEN: 'REQUESTS_CLOSED', REQUESTS_CLOSED: 'CONFIRMATION_OPEN', CONFIRMATION_OPEN: 'UNDER_REVIEW', UNDER_REVIEW: 'FINALIZED' };
const title = value => String(value || '').replaceAll('_', ' ').toLowerCase();

export function SummerRequests({ ctx }) {
  const periods = useResource(signal => ctx.api(root, { signal }), []);
  const [selected, setSelected] = useState('');
  useEffect(() => {
    if (ctx.notificationTarget?.relatedEntityType === 'SummerRequestPeriod') setSelected(String(ctx.notificationTarget.relatedEntityId || ''));
  }, [ctx.notificationTarget]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [term, setTerm] = useState('');
  const coordinator = ctx.role === 'coordinator';
  const terms = useResource(signal => coordinator ? ctx.api('/terms', { signal }) : Promise.resolve([]), [coordinator]);
  const id = selected || periods.data?.periods?.[0]?._id;
  async function create() {
    setBusy(true); setError(null);
    try { const result = await ctx.api(root, { method: 'POST', body: { term } }); setSelected(result.period._id); periods.reload(); }
    catch (e) { setError(e); } finally { setBusy(false); }
  }
  const termRows = Array.isArray(terms.data) ? terms.data : terms.data?.terms || [];
  return <>
    <div className="page-title"><h1>Summer course requests</h1><p>{coordinator ? 'Authorize courses and review confirmed enrollment interest.' : 'Choose eligible courses and manage your summer enrollment interest.'}</p></div>
    <ErrorBox error={periods.error || error} />
    {periods.loading ? <Loading /> : <Select label="Summer period" value={id || ''} onChange={setSelected} options={(periods.data?.periods || []).map(p => ({ value: p._id, label: `${p.term?.academicYear || 'Summer'} · ${title(p.status)}` }))} />}
    {coordinator && <Panel title="Prepare a summer period"><div className="form-grid">
      <Select label="Existing Summer term" value={term} onChange={setTerm} options={termRows.filter(t => t.season === 'Summer').map(t => ({ value: t._id, label: `Summer ${t.academicYear}` }))} />
      <Button disabled={!term || busy} onClick={create}>Prepare period</Button>
    </div><ErrorBox error={terms.error} /></Panel>}
    {id ? coordinator ? <CoordinatorPeriod key={id} id={id} ctx={ctx} refresh={periods.reload} /> : <StudentPeriod key={id} id={id} ctx={ctx} /> : !periods.loading && <Empty title="No summer request periods available" />}
  </>;
}
function Deadlines({ period }) {
  return <Panel title="Dates and deadlines"><div className="detail-grid">
    <div><small>Submission opens</small><b>{summerDate(period.requestsOpen)}</b></div>
    <div><small>Submission closes</small><b>{summerDate(period.requestsClose)}</b></div>
    <div><small>Confirmation opens</small><b>{summerDate(period.confirmationOpen)}</b></div>
    <div><small>Confirmation closes</small><b>{summerDate(period.confirmationClose)}</b></div>
  </div><p>All times are shown in Cairo time.</p><Badge>{title(period.status)}</Badge></Panel>;
}
function Proposal({ proposal, conditions = [] }) {
  return <><p>Proposed fees: {proposal?.fee == null ? 'Unavailable' : `${proposal.fee} ${proposal.currency}`}</p>
    <p>Proposed dates: {summerDate(proposal?.start)} – {summerDate(proposal?.end)}</p>
    {(proposal?.sessions || []).map((s, i) => <p key={i}>{s.day} · {s.startTime}–{s.endTime}</p>)}
    {conditions.map(c => <p key={c}>{c}</p>)}</>;
}
function StudentPeriod({ id, ctx }) {
  const resource = useResource(signal => ctx.api(`${root}/${id}/me`, { signal }), [id]);
  const [error, setError] = useState(null), [busy, setBusy] = useState(false), [dialog, setDialog] = useState(null), [intent, setIntent] = useState(false);
  async function mutate(suffix, method, body) {
    setBusy(true); setError(null);
    try { await ctx.api(`${root}/${id}/${suffix}`, { method, body }); setDialog(null); setIntent(false); resource.reload(); }
    catch (e) { setError(e); } finally { setBusy(false); }
  }
  if (resource.loading) return <Loading />;
  if (!resource.data) return <ErrorBox error={resource.error} />;
  const { period, courses, creditHours } = resource.data;
  const submitting = windowOpen(period, 'requests'), confirming = windowOpen(period, 'confirmation');
  const requested = courses.filter(c => c.request).sort((a, b) => (a.request.preference || Infinity) - (b.request.preference || Infinity));
  const active = requested.filter(c => ['Requested', 'Confirmed'].includes(c.request.status));
  const open = (course, type) => { setDialog({ course, type }); setIntent(false); setError(null); };
  return <><Deadlines period={period} /><ErrorBox error={error} />
    <Panel title="Your summer credit hours"><div className="detail-grid"><div><small>Requested</small><b>{creditHours.used}</b></div><div><small>Remaining</small><b>{creditHours.remaining}</b></div><div><small>Permitted</small><b>{creditHours.limit}</b></div></div>
      <p>Policy reference: {period.policyReference}</p></Panel>
    <Panel title="Eligible summer courses"><Table label="Eligible summer courses" rows={courses.filter(c => c.eligibility.eligible)} empty="No eligible summer courses are currently available." columns={[
      { label: 'Course', render: c => <><b>{c.course?.code}</b><p>{c.course?.name}</p></> },
      { label: 'Credit hours', render: c => c.course?.creditHours },
      { label: 'Prerequisites', render: c => c.course?.prerequisites?.map(p => p.code).join(', ') || 'None' },
      { label: 'Eligibility', render: c => <><Badge>{c.eligibility.conditional ? 'Conditional' : 'Eligible'}</Badge>{c.eligibility.conditions.map(x => <p key={x}>{x}</p>)}</> },
      { label: 'Request', render: c => <Button disabled={busy || !submitting || (c.request && c.request.status !== 'Withdrawn')} onClick={() => open(c, 'submit')}>Request course</Button> }
    ]} /></Panel>
    <Panel title="My Summer Requests"><Table label="My summer requests" rows={requested} empty="You have not requested any courses." columns={[
      { label: 'Course', render: c => <><b>{c.course?.code}</b><p>{c.course?.name}</p></> },
      { label: 'Status', render: c => <><Badge>{c.request.displayStatus || c.request.status}</Badge><p>Offering: {c.decision}</p>{c.rejectionReason && <p>{c.rejectionReason}</p>}{c.eligibility.reasons.map(r => <p key={r}>{r}</p>)}</> },
      { label: 'Preference', render: c => <>{c.request.preference || '—'} {submitting && active.includes(c) && <>
        <Button aria-label={`Move ${c.course?.code} up`} disabled={busy || active.indexOf(c) === 0} onClick={() => mutate('preferences', 'PATCH', { order: movePreference(active.map(c => c._id), c._id, -1) })}>↑</Button>
        <Button aria-label={`Move ${c.course?.code} down`} disabled={busy || active.indexOf(c) === active.length - 1} onClick={() => mutate('preferences', 'PATCH', { order: movePreference(active.map(c => c._id), c._id, 1) })}>↓</Button></>}</> },
      { label: 'Proposed details', render: c => <Proposal proposal={c.proposal} conditions={c.conditions} /> },
      { label: 'Actions', render: c => <>
        {submitting && c.request.status === 'Requested' && <Button disabled={busy} onClick={() => mutate(`requests/${c._id}/withdraw`, 'POST', {})}>Withdraw</Button>}
        {confirming && c.request.status !== 'Withdrawn' && <><Button disabled={busy || !c.eligibility.eligible || c.request.status === 'Confirmed'} onClick={() => open(c, 'confirm')}>Confirm interest</Button>
          <Button disabled={busy || c.request.status === 'Declined'} onClick={() => mutate(`requests/${c._id}/confirmation`, 'POST', { response: 'decline' })}>Decline</Button></>}
      </> }
    ]} /></Panel>
    <Notice>Requests express enrollment interest. Official enrollment, availability and final fees remain subject to the university’s offering process.</Notice>
    {dialog && <Modal title={`${dialog.type === 'submit' ? 'Request' : 'Confirm'} ${dialog.course.course?.code}`} onClose={() => { if (!busy) setDialog(null); }} busy={busy}
      actions={<><Button disabled={busy} onClick={() => setDialog(null)}>Cancel</Button><Button disabled={busy || !intent} onClick={() => mutate(`requests/${dialog.course._id}${dialog.type === 'confirm' ? '/confirmation' : ''}`, dialog.type === 'confirm' ? 'POST' : 'PUT', { enrollmentIntent: true, ...(dialog.type === 'confirm' ? { response: 'confirm', acknowledgeProposal: true } : {}) })}>Save enrollment interest</Button></>}>
      {dialog.type === 'confirm' && <Proposal proposal={dialog.course.proposal} conditions={dialog.course.conditions} />}
      <FormControlLabel control={<Checkbox checked={intent} onChange={e => setIntent(e.target.checked)} />} label={dialog.type === 'confirm' ? 'I intend to enroll and have reviewed the proposed details and any unavailable information.' : 'I intend to enroll if this course is offered and I remain academically eligible.'} /><ErrorBox error={error} />
    </Modal>}
  </>;
}
function CoordinatorPeriod({ id, ctx, refresh }) {
  const resource = useResource(signal => ctx.api(`${root}/${id}`, { signal }), [id]);
  const [activityPage, setActivityPage] = useState(1);
  const history = useResource(signal => ctx.api(`${root}/${id}/activity?page=${activityPage}`, { signal }), [id, activityPage, resource.data?.period?.revision]);
  const policies = useResource(signal => ctx.api('/summer-requests/policies', { signal }), []);
  const [error, setError] = useState(null), [busy, setBusy] = useState(false), [search, setSearch] = useState(''), [filter, setFilter] = useState(''), [dialog, setDialog] = useState(null);
  async function mutate(suffix, method = 'POST', body = {}) {
    setBusy(true); setError(null);
    try { await ctx.api(`${root}/${id}${suffix}`, { method, body: { ...body, revision: resource.data.period.revision } }); setDialog(null); resource.reload(); refresh(); }
    catch (e) { setError(e); } finally { setBusy(false); }
  }
  if (resource.loading) return <Loading />;
  if (!resource.data) return <ErrorBox error={resource.error} />;
  const { period, listings, demand } = resource.data;
  const rows = listings.filter(l => (!filter || l.decision === filter) && `${l.course?.code} ${l.course?.name}`.toLowerCase().includes(search.toLowerCase()));
  return <><Deadlines period={period} /><ErrorBox error={error} />
    {period.qaClock && <Panel title="QA testing clock"><p>Temporary QA clock: {summerDate(period.qaServerTime)}. Only this QA period uses the simulated time; normal deadline checks remain enabled. Reload the student page after moving time.</p>
      <div className="inline-actions">{[['requestsOpen','Move to submission opening'],['requestsClose','Move past submission deadline'],['confirmationOpen','Move to confirmation opening'],['confirmationClose','Move past confirmation deadline']].map(([target,label]) => <Button key={target} disabled={busy} onClick={() => mutate('/qa/clock', 'POST', { target })}>{label}</Button>)}
      <Button disabled={busy} onClick={() => mutate('/qa/notifications')}>Deliver QA notifications and reminders</Button></div></Panel>}
    {period.status === 'DRAFT' && <><ErrorBox error={policies.error} /><Configuration period={period} profiles={policies.data?.policies || []} busy={busy} save={body => mutate('', 'PATCH', body)} /></>}
    <Panel title="Authorized course list" action={period.status === 'DRAFT' && <Button disabled={busy} onClick={() => mutate('/generate-candidates')}>Generate catalog candidates</Button>}>
      <div className="form-grid"><Field label="Search courses"><input value={search} onChange={e => setSearch(e.target.value)} /></Field><Select label="Decision" value={filter} onChange={setFilter} options={['Pending', 'Approved', 'Rejected']} empty="All decisions" /></div>
      <Table label="Summer course authorizations" rows={rows} columns={[
        { label: 'Course', render: l => <><b>{l.course?.code}</b><p>{l.course?.name} · {l.course?.creditHours} hours</p></> },
        { label: 'Authorized', render: l => <Checkbox inputProps={{ 'aria-label': `Authorize ${l.course?.code}` }} checked={l.included} disabled={busy || period.status !== 'DRAFT'} onChange={e => mutate(`/listings/${l._id}`, 'PATCH', { included: e.target.checked })} /> },
        { label: 'Proposed details', render: l => <><Proposal proposal={l.proposal} /><Button disabled={busy || !['DRAFT', 'REQUESTS_OPEN', 'REQUESTS_CLOSED'].includes(period.status)} onClick={() => setDialog({ type: 'proposal', listing: l })}>Edit proposed details</Button></> },
        { label: 'Decision', render: l => <><Badge>{l.decision}</Badge>{l.rejectionReason && <p>{l.rejectionReason}</p>}
          {period.status === 'UNDER_REVIEW' && l.included && <><Button disabled={busy} onClick={() => setDialog({ type: 'approve', listing: l })}>Approve</Button><Button disabled={busy} onClick={() => setDialog({ type: 'reject', listing: l })}>Reject</Button></>}
          {period.status === 'FINALIZED' && l.decision === 'Approved' && <Button disabled={busy || !!l.offering} onClick={() => mutate(`/listings/${l._id}/transfer`)}>{l.offering ? 'Draft linked' : 'Transfer to offering drafts'}</Button>}</> }
      ]} empty="Generate catalog candidates to begin." />
      {next[period.status] && <Button disabled={busy} onClick={() => setDialog({ type: 'transition' })}>Continue to {title(next[period.status])}</Button>}
    </Panel>
    <Panel title="Confirmed eligible demand"><Notice>{demand.graduationUrgency}</Notice><p>Historical initial submissions and current active requests are separate metrics. Ranking uses confirmed eligible students only.</p>
      <Table label="Summer confirmed demand ranking" rows={demand.courses || []} rowKey="listingId" columns={[
        { label: 'Course', render: r => r.course?.code }, ...['initial', 'active', 'withdrawn', 'confirmed', 'declined', 'unconfirmed', 'invalid'].map(k => ({ label: k, render: r => r[k] })),
        { label: 'Confirmed preferences', render: r => Object.entries(r.preferenceDistribution).map(([rank, count]) => `#${rank}: ${count}`).join(', ') || '—' },
        { label: 'Planning evidence', render: r => r.graduationEvidence.map(e => <p key={e.studentId}>{e.studentId}: {e.evidence}</p>) },
        { label: 'Request details', render: r => r.students.map((s, i) => <p key={i}>{s.studentId || 'Unavailable student'} · {s.bucket} · preference {s.preference || '—'} {s.reasons.join(' ')}</p>) }
      ]} /></Panel>
    <Panel title="Activity history"><ErrorBox error={history.error} /><Table label="Summer request activity" paginate={false} rows={history.data?.activities || []} columns={[
      { label: 'When', render: a => summerDate(a.at) }, { label: 'Who', render: a => a.actor?.fullName || 'Unavailable user' }, { label: 'Action', render: a => a.action },
      { label: 'Details', render: a => JSON.stringify(a.details) }
    ]} /><Pagination page={activityPage} total={history.data?.total || 0} pageSize={50} onPageChange={setActivityPage} loading={history.loading} noun="activities" /></Panel>
    {dialog && <AdminDialog dialog={dialog} period={period} busy={busy} error={error} close={() => setDialog(null)} save={body => {
      if (dialog.type === 'proposal') return mutate(`/listings/${dialog.listing._id}`, 'PATCH', body);
      if (dialog.type === 'transition') return mutate('/transitions', 'POST', { status: next[period.status] });
      return mutate(`/listings/${dialog.listing._id}/decision`, 'POST', { decision: dialog.type === 'approve' ? 'Approved' : 'Rejected', ...body });
    }} />}
  </>;
}
function Configuration({ period, profiles, busy, save }) {
  const [form, setForm] = useState(() => ({ ...Object.fromEntries(['requestsOpen', 'requestsClose', 'confirmationOpen', 'confirmationClose'].map(k => [k, period[k] || ''])), policyId: '' }));
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const selected = profiles.find(p => p.id === form.policyId) || period.policy;
  return <Panel title="Period configuration"><Notice>Choose an institution-approved policy. Rules and credit limits cannot be overridden here. All policy choices and deadlines lock when requests open. Enter timestamps with an explicit timezone offset, for example 2027-06-01T09:00:00+03:00.</Notice>
    <div className="form-grid">{['requestsOpen', 'requestsClose', 'confirmationOpen', 'confirmationClose'].map(k => <Field key={k} label={k.replace(/([A-Z])/g, ' $1')}><input value={form[k]} onChange={e => set(k, e.target.value)} /></Field>)}
      <Select label="Approved summer policy" value={form.policyId} onChange={v => set('policyId', v)} options={profiles.map(p => ({ value: p.id, label: p.reference }))} empty="Select an approved policy" />
    </div>{!profiles.length && <Notice>No approved summer policies are configured. Publication is blocked until the institution supplies one.</Notice>}
    {selected?.reference && <div className="detail-grid"><div><small>Policy reference</small><b>{selected.reference}</b></div><div><small>Good standing credit limit</small><b>{selected.goodStandingHours}</b></div><div><small>Probation credit limit</small><b>{selected.probationHours}</b></div><div><small>Participation</small><b>{title(selected.participation)}</b></div><div><small>Curriculum</small><b>{title(selected.curriculum)}</b></div><div><small>Prerequisites</small><b>{title(selected.prerequisites)}</b></div></div>}
    <Button disabled={busy || !form.policyId} onClick={() => save(form)}>Save configuration</Button></Panel>;
}
function AdminDialog({ dialog, period, busy, error, close, save }) {
  const [reason, setReason] = useState('');
  const p = dialog.listing?.proposal || {};
  const [proposal, setProposal] = useState({ start: p.start || '', end: p.end || '', fee: p.fee ?? '', currency: p.currency || '', sessions: (p.sessions || []).map(s => `${s.day} ${s.startTime} ${s.endTime}`).join('\n') });
  const [localError, setLocalError] = useState(null);
  const submit = () => {
    if (dialog.type !== 'proposal') return save({ reason });
    const sessions = proposal.sessions.trim() ? proposal.sessions.trim().split('\n').map(line => { const [day, startTime, endTime] = line.trim().split(/\s+/); return { day, startTime, endTime }; }) : [];
    if (sessions.some(s => !s.endTime)) { setLocalError(new Error('Enter each session as Day HH:MM HH:MM.')); return; }
    return save({ proposal: { ...proposal, fee: proposal.fee === '' ? null : Number(proposal.fee), sessions } });
  };
  return <Modal title={dialog.type === 'transition' ? `Continue to ${title(next[period.status])}` : `${title(dialog.type)} ${dialog.listing?.course?.code}`} onClose={close} busy={busy}
    actions={<><Button disabled={busy} onClick={close}>Cancel</Button><Button disabled={busy || (dialog.type === 'reject' && !reason.trim())} onClick={submit}>Save</Button></>}>
    {dialog.type === 'transition' && <p>This advances the period and locks the applicable configuration. Deadlines and all required decisions will be checked.</p>}
    {dialog.type === 'reject' && <Field label="Rejection reason"><textarea value={reason} maxLength={2000} onChange={e => setReason(e.target.value)} /></Field>}
    {dialog.type === 'proposal' && <><p>Leave unavailable details blank. Dates require explicit timezone offsets.</p>{['start', 'end', 'fee', 'currency'].map(k => <Field key={k} label={`Proposed ${k}`}><input type={k === 'fee' ? 'number' : 'text'} value={proposal[k]} onChange={e => setProposal(p => ({ ...p, [k]: e.target.value }))} /></Field>)}
      <Field label="Proposed sessions" hint="One session per line: Sunday 08:15 09:45"><textarea value={proposal.sessions} onChange={e => setProposal(p => ({ ...p, sessions: e.target.value }))} /></Field></>}
    {dialog.type === 'approve' && <p>Approval transfers no students and charges no fees. After finalization, the course can be sent to an unpublished offering draft for administrator completion.</p>}
    <ErrorBox error={error || localError} />
  </Modal>;
}
