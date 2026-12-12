import React, { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, FormControlLabel } from '@mui/material';
import { Badge, Empty, ErrorBox, Field, Loading, Modal, Notice, Panel, Pagination, Select, Table, useResource } from './components.jsx';
import { summerDate, windowOpen } from './summerRequestPresentation.js';
import { PREPARED_TEST_PERIOD, selectTestCourses, cairoInput, cairoInstant, summerYearAllowed } from './summerCoordinator.js';
import { activeRequest, savedOrder, planHours, movePlan, submitSummerPlan, requestOutcome } from './summerPlan.js';
import './summerRequests.css';
const root = '/summer-requests/periods';
function PlanIcon({ name }) {
  const paths = { up: 'M6 14l6-6 6 6', down: 'M6 10l6 6 6-6', remove: 'M6 6l12 12M6 18L18 6', arrow: 'M5 12h14m-5-5 5 5-5 5', check: 'M5 12l4 4L19 6' };
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
const next = { DRAFT: 'REQUESTS_OPEN', REQUESTS_OPEN: 'REQUESTS_CLOSED', REQUESTS_CLOSED: 'CONFIRMATION_OPEN', CONFIRMATION_OPEN: 'UNDER_REVIEW', UNDER_REVIEW: 'FINALIZED' };
const summerLabel = value => { const years = String(value || '').match(/\d{4}/g); return years?.length ? `Summer ${years.join(' / ')}` : 'Summer'; };
const dateOnly = value => value ? new Date(value).toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium' }) : 'Not set';
const participatingStudents = row => (row.students || []).filter(student => ['confirmed', 'unconfirmed', 'invalid'].includes(student.bucket));
const title = value => String(value || '').replaceAll('_', ' ').toLowerCase();

// Refresh an already open screen at the deadline, including after tab suspension.
function useAutomaticClosure(resource) {
  const period = resource.data?.period;
  const refreshed = useRef('');
  useEffect(() => {
    const end = period?.status === 'REQUESTS_OPEN' ? period.requestsClose : period?.status === 'CONFIRMATION_OPEN' ? period.confirmationClose : period?.status === 'REQUESTS_CLOSED' ? period.confirmationOpen : null;
    if (!end) return;
    const offset = period.qaClock ? new Date(period.qaServerTime).getTime() - Date.now() : 0;
    let timer;
    const check = () => {
      const remaining = new Date(end).getTime() - (Date.now() + offset);
      if (remaining <= 0) { const key = period.status + end; if (refreshed.current !== key) { refreshed.current = key; resource.reload(); } }
      else timer = setTimeout(check, Math.min(remaining + 10, 30000));
    };
    const resume = () => { clearTimeout(timer); check(); };
    check(); window.addEventListener('focus', resume);
    return () => { clearTimeout(timer); window.removeEventListener('focus', resume); };
  }, [period?.status, period?.requestsClose, period?.confirmationOpen, period?.confirmationClose, period?.qaServerTime]);
}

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
  useEffect(() => {
    if (!selected && periods.data?.periods?.length) setSelected(periods.data.periods[0]._id);
  }, [selected, periods.data]);
  async function create() {
    const existing = periods.data?.periods?.find(p => p.term?._id === term);
    if (existing) { setSelected(existing._id); return; }
    setBusy(true); setError(null);
    try { const result = await ctx.api(root, { method: 'POST', body: { term } }); setSelected(result.period._id); periods.reload(); }
    catch (e) { setError(e); } finally { setBusy(false); }
  }
  const termRows = Array.isArray(terms.data) ? terms.data : terms.data?.terms || [];
  const academicYear = periods.data?.periods?.find(p => p._id === id)?.term?.academicYear;
  return <>
    <header className="page-heading">
      <div>
        <h1>{coordinator ? 'Summer courses' : 'Summer course requests'}</h1>
        <p>{coordinator ? 'Choose which courses students can request this summer.' : id ? summerLabel(academicYear || ctx.own?.term?.academicYear) : 'Choose eligible courses and manage your summer enrollment interest.'}</p>
      </div>
    </header>
    <ErrorBox error={periods.error || error} />
    {periods.loading ? <Loading /> : (periods.data?.periods?.length > 1) && <Select label="Summer period" value={id || ''} onChange={setSelected} options={(periods.data?.periods || []).map(p => ({ value: p._id, label: `${p.term?.academicYear || 'Summer'} · ${title(p.status)}` }))} />}
    {coordinator && <details className="summer-new-period" open={!id}><summary>{id ? 'Set up another summer' : 'Set up summer courses'}</summary><Panel title="Set up summer courses"><div className="form-grid">
      <Select label="Academic year" value={term} onChange={setTerm} options={termRows.filter(t => t.season === 'Summer' && summerYearAllowed(t.academicYear)).map(t => ({ value: t._id, label: summerLabel(t.academicYear) + ((periods.data?.periods || []).some(p => p.term?._id === t._id) ? ' - petition already exists' : '') }))} />
      <Button disabled={!term || busy} onClick={create}>{(periods.data?.periods || []).some(p => p.term?._id === term) ? 'Open existing petition' : 'Create course list'}</Button>
    </div><p className="summer-help">Only current and future Summer terms from the academic calendar appear here. Existing petitions can be reopened for viewing. Later years require a configured Summer academic term.</p><ErrorBox error={terms.error} /></Panel></details>}
    {id ? coordinator ? <CoordinatorPeriod key={id} id={id} ctx={ctx} periods={periods.data?.periods || []} onOpenPeriod={setSelected} academicYear={periods.data?.periods?.find(p => p._id === id)?.term?.academicYear} refresh={periods.reload} /> : <StudentPeriod key={id} id={id} ctx={ctx} /> : !periods.loading && <Empty title="No summer request periods available"><p>Your coordinator needs to publish a Summer course list before you can request courses. Check back after publication.</p></Empty>}
  </>;
}
function Deadlines({ period }) {
  return <Panel title="Course selection dates"><div className="detail-grid"><div><small>Start date</small><b>{dateOnly(period.requestsOpen)}</b></div><div><small>End date</small><b>{dateOnly(period.requestsClose ? new Date(new Date(period.requestsClose).getTime() - 1) : null)}</b></div></div></Panel>;
}
function StudentPeriod({ id, ctx }) {
  const loaded = useResource(signal => ctx.api(`${root}/${id}/me`, { signal }), [id]);
  const [data, setData] = useState(null), [order, setOrder] = useState([]);
  const [search, setSearch] = useState(''), [filter, setFilter] = useState(''), [page, setPage] = useState(1);
  const [viewStage, setViewStage] = useState(null);
  const [review, setReview] = useState(false), [intent, setIntent] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(null), [result, setResult] = useState(null), [confirmingCourse, setConfirmingCourse] = useState(null);
  const inFlight = useRef(false);
  useEffect(() => { if (loaded.data) { setData(loaded.data); const saved = savedOrder(loaded.data); setOrder(saved); } }, [loaded.data]);
  useEffect(() => { setPage(1); }, [search, filter]);
  const resource = { ...loaded, data: data || loaded.data };
  useAutomaticClosure(resource);
  useEffect(() => { setViewStage(null); }, [resource.data?.period?.status]);
  if (!resource.data) return resource.loading ? <Loading /> : <ErrorBox error={resource.error} />;
  const snapshot = resource.data, { period, courses, creditHours, student } = snapshot;
  const draft = data ? order : savedOrder(snapshot);
  const selecting = windowOpen(period, 'requests'), confirming = windowOpen(period, 'confirmation');
  const lifecycleStage = ['DRAFT', 'REQUESTS_OPEN', 'REQUESTS_CLOSED'].includes(period.status) ? 0 : period.status === 'CONFIRMATION_OPEN' ? 1 : 2;
  const workflowStage = lifecycleStage;
  const stage = viewStage ?? workflowStage;
  const selectionStage = stage === 0;
  const used = selectionStage ? planHours(snapshot, draft) : creditHours.used, remaining = Math.max(0, creditHours.limit - used);
  const selected = draft.map(id => courses.find(c => c._id === id)).filter(Boolean);
  const percentage = creditHours.limit > 0 ? Math.min(100, used / creditHours.limit * 100) : 0;
  const end = stage === 1 ? period.confirmationClose : period.requestsClose;
  const deadline = end ? summerDate(new Date(new Date(end).getTime() - 1)) : 'Not set';
  const eligible = courses.filter(c => c.eligibility.eligible), retakes = eligible.filter(c => c.retake), unavailable = courses.filter(c => !c.eligibility.eligible);
  const categories = [['retakes', 'Retakes', retakes], ['unavailable', 'Unavailable', unavailable]];
  const hasChanges = JSON.stringify(draft) !== JSON.stringify(savedOrder(snapshot));
  const category = categories.find(([key]) => key === filter)?.[2] || eligible;
  const catalog = (selectionStage ? category : courses.filter(c => c.request)).filter(c => (c.course?.code + ' ' + c.course?.name).toLowerCase().includes(search.toLowerCase()));
  const currentPage = Math.min(page, Math.max(1, Math.ceil(catalog.length / 10))), visible = catalog.slice((currentPage - 1) * 10, currentPage * 10);
  const statusLabel = { REQUESTS_OPEN: selecting ? 'Course selection is open' : 'Course selection has not opened yet', REQUESTS_CLOSED: 'Petition closed', CONFIRMATION_OPEN: confirming ? 'Enrollment confirmation is open' : 'Enrollment confirmation is closed', UNDER_REVIEW: 'Confirmed requests are under review', FINALIZED: 'Final decisions available' }[period.status] || title(period.status);
  function toggle(course) {
    if (!selecting || busy) return;
    setResult(null); setError(null);
    setOrder(current => current.includes(course._id) ? current.filter(id => id !== course._id) : [...current, course._id]);
  }
  async function submit() {
    if (!intent || inFlight.current || !selecting) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      const outcome = await submitSummerPlan(ctx.api, id, snapshot, draft);
      setData(outcome.data); setResult(outcome); setReview(false); setIntent(false);
      if (outcome.complete) { setOrder(savedOrder(outcome.data)); setViewStage(0); }
    } catch (e) { setError(e); } finally { setBusy(false); inFlight.current = false; }
  }
  async function respond(course, response) {
    if (inFlight.current || !confirming) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      await ctx.api(`${root}/${id}/requests/${course._id}/confirmation`, { method: 'POST', body: { response, ...(response === 'confirm' ? { enrollmentIntent: true, acknowledgeProposal: true } : {}) } });
      const updated = await ctx.api(`${root}/${id}/me`); setData(updated); setOrder(savedOrder(updated)); setConfirmingCourse(null); setIntent(false);
      if (!updated.courses.some(c => c.request?.status === 'Requested')) setViewStage(2);
    } catch (e) { setError(e); } finally { setBusy(false); inFlight.current = false; }
  }
  const controls = (course, index) => <div className="summer-plan-controls">
    <Button aria-label={`Move ${course.course?.code} up`} disabled={busy || !selecting || index === 0} onClick={() => setOrder(movePlan(draft, course._id, -1))}><PlanIcon name="up" /></Button>
    <Button aria-label={`Move ${course.course?.code} down`} disabled={busy || !selecting || index === selected.length - 1} onClick={() => setOrder(movePlan(draft, course._id, 1))}><PlanIcon name="down" /></Button>
    <Button aria-label={`Remove ${course.course?.code}`} disabled={busy || !selecting} onClick={() => toggle(course)}><PlanIcon name="remove" /></Button>
  </div>;
  const petitionClosed = period.status === 'REQUESTS_CLOSED' || (period.status === 'REQUESTS_OPEN' && period.requestsClose && new Date(period.qaClock ? period.qaServerTime : Date.now()) >= new Date(period.requestsClose));
  if (petitionClosed) return <div className="summer-student summer-planning">
    <section className="summer-petition-closed" role="status" aria-labelledby="summer-closed-title">
      <span className="summer-closed-icon" aria-hidden="true"><PlanIcon name="check" /></span>
      <h2 id="summer-closed-title">Deadline passed</h2>
      <p>The summer course petition is now closed. Thank you for your interest.</p>
      <small>Submissions and changes are no longer available.</small>
    </section><ErrorBox error={loaded.error} />
  </div>;
  return <div className="summer-student summer-planning">
    <PolicyNotice policy={{ reference: period.policyReference }} />
    {stage > 0 && selecting && <Button className="summer-edit-selection" variant="contained" onClick={() => { setViewStage(0); setSearch(''); setPage(1); }}>Edit selection</Button>}
    {stage === 2 && confirming && <Button variant="outlined" onClick={() => setViewStage(1)}>Review confirmation choices</Button>}
    <dl className="summer-student-facts"><div><dt>Academic standing</dt><dd>{student?.academicStanding || ctx.own?.academicStanding || 'Unavailable'}</dd></div><div><dt>Major</dt><dd>{student?.major || ctx.own?.major || 'Unavailable'}</dd></div><div><dt>Request period</dt><dd>{statusLabel}</dd></div>{stage < 2 && <div><dt>{selectionStage ? 'Submission deadline' : ' Deadline'}</dt><dd>{deadline}</dd></div>}</dl>
    {stage === 1 && lifecycleStage === 0 }
    {stage === 2 && period.status !== 'FINALIZED' && <Notice>Final decisions have not been published yet. Your current request statuses are shown below.</Notice>}
    <ErrorBox error={error || loaded.error} />
    {result && <Notice kind={result.complete ? 'success' : 'warning'}>{result.complete ? 'Your summer plan has been saved.' : 'Some changes could not be saved. Check the saved status on each course before retrying.'}{result.errors.map((e, i) => <p key={i}>{courses.find(c => c._id === e.id)?.course?.code || 'Request update'}: {e.message}</p>)}</Notice>}
    <div className="summer-student-layout">
      <section className="summer-student-catalog summer-catalog-card" aria-labelledby="summer-catalog-title">
        <div className="panel-heading"><h2 id="summer-catalog-title">{selectionStage ? 'Course catalog' : stage === 1 ? 'Confirm your enrollment intentions' : 'Your course outcomes'}</h2></div>
        <div className="filter-bar summer-course-filters" role="group" aria-label="Summer course filters">
          <div className="filter-bar-fields">
            <Field label="Search summer courses"><input type="search" placeholder="Course code or name" value={search} onChange={e => setSearch(e.target.value)} /></Field>
            {selectionStage && <Select label="Course category" value={filter} onChange={setFilter}
              empty={`Eligible courses (${eligible.length})`}
              options={categories.map(([value, label, list]) => ({ value, label: `${label} (${list.length})` }))} />}
          </div>
        </div>
        <ul className="summer-course-list">{visible.map(c => {
          const chosen = draft.includes(c._id), insufficient = !chosen && c.course?.creditHours > remaining;
          return <li key={c._id} className={chosen ? 'is-selected' : selectionStage && insufficient && c.eligibility.eligible ? 'is-credit-blocked' : ''}>
            <div className="summer-course-copy"><small>{c.course?.code}</small><h3>{c.course?.name}</h3>
              {selectionStage && c.retake && <p>Retake</p>}
              {!c.eligibility.eligible && c.eligibility.reasons.map(reason => <p className="summer-course-issue" key={reason}>{reason}</p>)}
              {c.eligibility.conditions.map(condition => <p key={condition}>{condition}</p>)}
              {!!c.course?.prerequisites?.length && <details><summary>Prerequisites</summary><p>{c.course.prerequisites.map(p => p.code).join(', ')}</p></details>}
              {!selectionStage && <><Badge>{requestOutcome(c, period)}</Badge>{c.rejectionReason && <p>{c.rejectionReason}</p>}{stage === 1 && <SummerProposal course={c} />}{stage === 2 && period.status === 'FINALIZED' && c.decision === 'Approved' && c.request?.status === 'Confirmed' && <p>Check official course offerings for registration instructions. Approval is not official registration.</p>}</>}
            </div>
            <span className="summer-course-hours">{c.course?.creditHours} CH</span>
            {selectionStage ? <Button className="summer-course-toggle" aria-label={`${chosen ? 'Remove' : 'Select course'} ${c.course?.code}`} aria-pressed={chosen} title={chosen ? 'Remove course' : insufficient ? 'Insufficient remaining credit hours' : 'Select course'} disabled={busy || !selecting || (!chosen && (!c.eligibility.eligible || insufficient))} onClick={() => toggle(c)}><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d={chosen ? 'M5 12l4 4L19 6' : 'M12 5v14M5 12h14'} /></svg></Button> : stage === 1 && confirming && c.request?.status !== 'Withdrawn' && <div className="summer-confirm-actions"><Button variant="contained" color="success" disabled={busy || !confirming || !c.eligibility.eligible || c.request?.status === 'Confirmed'} onClick={() => { setConfirmingCourse(c); setIntent(false); }}>Confirm</Button><Button color="error" disabled={busy || !confirming || c.request?.status === 'Declined'} onClick={() => respond(c, 'decline')}>Decline</Button></div>}
          </li>;
        })}</ul>
        {!visible.length && <p className="summer-catalog-empty">{search ? 'No courses match your search.' : selectionStage ? 'No courses available in this category.' : 'No submitted requests to show.'}</p>}
        <Pagination page={currentPage} total={catalog.length} pageSize={10} onPageChange={setPage} noun="courses" />
      </section>
      <aside className="summer-credit-meter summer-plan-card" aria-label="Your Summer Plan">
        <div className="panel-heading"><h2>Your Summer Plan</h2></div>
        <div className="summer-plan-total" aria-live="polite"><strong>{used} / {creditHours.limit}</strong><span>CH</span><span className="summer-sr-only">{used} / {creditHours.limit} hours selected</span></div>
        <div className="summer-credit-track" role="progressbar" aria-label="Requested credit hours" aria-valuemin={0} aria-valuemax={creditHours.limit} aria-valuenow={used} aria-valuetext={`${used} of ${creditHours.limit} credit hours requested`}><div className="summer-credit-fill" style={{ width: percentage + '%' }} /></div><small>{remaining} CH remaining</small>
        <ol className="summer-plan-courses">{selected.map((c, index) => <li key={c._id}><span className="summer-plan-number">{String(index + 1).padStart(2, '0')}</span><div className="summer-plan-course"><b>{c.course?.code}</b><small>{c.course?.creditHours} CH{activeRequest(c.request) ? '' : ''}</small></div>{selectionStage ? controls(c, index) : <Badge>{c.request?.status || 'Not submitted'}</Badge>}</li>)}</ol>
        {!selected.length && <p className="summer-plan-empty"><svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5" /></svg>Your selected courses will appear here.</p>}
        {selectionStage && <Button className="summer-review-button" variant="contained" disabled={!hasChanges || busy || !selecting} onClick={() => { setReview(true); setIntent(false); }}>Review Selection <PlanIcon name="arrow" /></Button>}
        <p className="summer-plan-note">{selectionStage ? (hasChanges ? 'Unsaved changes. Review and submit to save.' : 'Your plan is up to date. Edit it until the deadline.') : 'Requests express enrollment interest.'}<br />Not an official course registration.</p>
      </aside>
    </div>
    {review && <Modal className="summer-review-modal" title="Review Selection" busy={busy} onClose={() => setReview(false)} actions={<><Button className="summer-cancel-button" variant="outlined" color="error" disabled={busy} onClick={() => setReview(false)}>Back to Selection</Button><Button className="summer-submit-button" variant="contained" color="success" disabled={busy || !intent || !selecting || !hasChanges} onClick={submit}>{busy ? 'Submitting...' : 'Submit Course Requests'}</Button></>}>
      {!selected.length && <Notice kind="warning">Submitting this empty plan will withdraw your saved course requests.</Notice>}<ol className="summer-review-courses">{selected.map((c, index) => <li key={c._id}><div><small>Preference {index + 1} - {c.course?.code}</small><strong>{c.course?.name}</strong></div><span>{c.course?.creditHours} CH</span></li>)}</ol>
      <div className="summer-review-total"><span>Total credit hours</span><strong>{used} / {creditHours.limit} CH</strong></div><p>{remaining} hours remaining - Submission deadline: {deadline}</p>
      <FormControlLabel control={<Checkbox checked={intent} disabled={busy} onChange={e => setIntent(e.target.checked)} />} label="I intend to register for the selected courses if they are offered during the summer semester." />
      <p className="summer-review-note">Submitting expresses enrollment interest. It does not guarantee availability or register you for a course.</p>
    </Modal>}
    {confirmingCourse && <Modal className="summer-review-modal" title={'Confirm ' + confirmingCourse.course?.code} busy={busy} onClose={() => setConfirmingCourse(null)} actions={<><Button color="error" disabled={busy} onClick={() => setConfirmingCourse(null)}>Cancel</Button><Button className="summer-submit-button" variant="contained" color="success" disabled={busy || !intent || !confirming} onClick={() => respond(confirmingCourse, 'confirm')}>Confirm enrollment intention</Button></>}><SummerProposal course={confirmingCourse} /><FormControlLabel control={<Checkbox checked={intent} disabled={busy} onChange={e => setIntent(e.target.checked)} />} label="I intend to enroll and have reviewed the proposed details, including any information that is not yet available." /><ErrorBox error={error} /></Modal>}
  </div>;
}
function SummerProposal({ course }) {
  const proposal = course.proposal || {};
  const conditions = course.conditions || [];
  if (proposal.fee == null && !proposal.start && !proposal.sessions?.length && !conditions.length) return null;
  return <div className="summer-proposal-facts">{proposal.fee != null && <p>Proposed fees: {proposal.fee} {proposal.currency || ''}</p>}{proposal.start && <p>Teaching dates: {dateOnly(proposal.start)}{proposal.end ? ' - ' + dateOnly(proposal.end) : ''}</p>}{proposal.sessions?.map((session, index) => <p key={index}>{session.day}: {session.startTime} - {session.endTime}</p>)}{conditions.map(condition => <p key={condition}>{condition}</p>)}</div>;
}
function CoordinatorPeriod({ id, ctx, refresh, academicYear, periods, onOpenPeriod }) {
  const loaded = useResource(signal => ctx.api(`${root}/${id}`, { signal }), [id]);
  const [localData, setLocalData] = useState(null);
  const selectionPending = useRef(false);
  useEffect(() => { if (loaded.data) setLocalData(loaded.data); }, [loaded.data]);
  const resource = { ...loaded, data: localData || loaded.data };
  useAutomaticClosure(resource);
  const policies = useResource(signal => ctx.api('/summer-requests/policies', { signal }), []);
  const [error, setError] = useState(null), [busy, setBusy] = useState(false), [search, setSearch] = useState(''), [filter, setFilter] = useState(''), [dialog, setDialog] = useState(null);
  const [tab, setTab] = useState(''), [success, setSuccess] = useState('');
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [setupStep, setSetupStep] = useState('courses');
  async function mutate(suffix, method = 'POST', body = {}) {
    setBusy(true); setError(null);
    try { await ctx.api(`${root}/${id}${suffix}`, { method, body: { ...body, revision: resource.data.period.revision } }); setDialog(null); resource.reload(); refresh(); if (suffix === '/deadline') setSuccess('Deadline saved. Student notifications have been queued.'); }
    catch (e) { setError(e); } finally { setBusy(false); }
  }
  async function selectCourse(listing, included) {
    if (selectionPending.current) return;
    selectionPending.current = true;
    const before = resource.data;
    setBusy(true); setError(null);
    setLocalData({ ...before, listings: before.listings.map(row => row._id === listing._id ? { ...row, included } : row) });
    try {
      const result = await ctx.api(`${root}/${id}/listings/${listing._id}`, { method: 'PATCH', body: { included, revision: before.period.revision } });
      setLocalData({ ...before, period: { ...before.period, ...result.period }, listings: before.listings.map(row => row._id === listing._id ? { ...row, ...result.listing, course: row.course, included } : row) });
    } catch (e) { setLocalData(before); setError(e); }
    finally { selectionPending.current = false; setBusy(false); }
  }
  async function prepareCourses() {
    setBusy(true); setError(null); setSuccess('');
    try {
      const count = await selectTestCourses(ctx.api, id, resource.data.period.revision);
      setSuccess(`${count} existing catalog courses selected. Save your dates and policy, then publish the list so Hana and Abdullah can see it.`);
      resource.reload(); refresh();
    } catch (e) { setError(e); resource.reload(); } finally { setBusy(false); }
  }
  if (resource.loading) return <Loading />;
  if (!resource.data) return <ErrorBox error={resource.error} />;
  const { period, listings, demand } = resource.data;
  const submissionClosed = ['REQUESTS_CLOSED', 'CONFIRMATION_OPEN', 'UNDER_REVIEW', 'FINALIZED'].includes(period.status) || (period.requestsClose && new Date(period.qaClock ? period.qaServerTime : Date.now()) >= new Date(period.requestsClose));
  const activeTab = tab || (period.status === 'DRAFT' ? 'prepare' : 'demand');
  const included = listings.filter(l => l.included);
  const actionLabel = { DRAFT: 'Publish courses', REQUESTS_OPEN: 'Close submissions', REQUESTS_CLOSED: 'Open enrollment confirmation', CONFIRMATION_OPEN: 'Start coordinator review', UNDER_REVIEW: 'Finalize decisions' }[period.status];
  const rows = listings.filter(l => (!selectedOnly || l.included) && (!filter || l.decision === filter) && `${l.course?.code} ${l.course?.name}`.toLowerCase().includes(search.toLowerCase()));
  return <div className="summer-coordinator">
    <header className="summer-simple-heading"><div><div className="panel-heading"><h2>{summerLabel(period.term?.academicYear || academicYear)}</h2></div><p>{period.status === 'DRAFT' ? 'Your list is a draft. Students cannot see it yet.' : 'View summer petition submissions.'}</p></div><Badge>{title(period.status)}</Badge></header>
    {period.status === 'DRAFT' && <nav className="summer-setup-steps" aria-label="Set up summer courses"><Button aria-current={setupStep === 'courses' ? 'step' : undefined} onClick={() => setSetupStep('courses')}>1. Choose courses</Button><Button aria-current={setupStep === 'dates' ? 'step' : undefined} onClick={() => setSetupStep('dates')}>2. Dates &amp; publish</Button></nav>}
    {period.status !== 'DRAFT' && <div className="summer-metrics">{[
      ['Authorized courses', included.length], ['Course submissions', (demand.courses || []).reduce((n,c) => n + participatingStudents(c).length, 0)],
      ['Submitted students', new Set((demand.courses || []).flatMap(participatingStudents).map(s => s.studentId).filter(Boolean)).size]
    ].map(([label,value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>}
    {period.status === 'REQUESTS_OPEN' && <p className="summer-help">Course selection closes automatically after {dateOnly(new Date(new Date(period.requestsClose).getTime() - 1))}.</p>}
    {['REQUESTS_OPEN', 'REQUESTS_CLOSED'].includes(period.status) && summerYearAllowed(period.term?.academicYear || academicYear) && <Button variant="outlined" disabled={busy} onClick={() => setDialog({ type: 'deadline' })}>Edit deadline</Button>}
    <ErrorBox error={error || loaded.error} />{success && <Notice kind="success">{success}</Notice>}
    <PolicyNotice policy={period.policy} />
    {period.status !== 'DRAFT' && <div className="summer-tabs" role="tablist" aria-label="Summer management sections">{[['demand','Student requests'],['prepare','Courses and decisions'],['history','Activity history'],['activity','Previous petitions']].map(([key,label]) => <Button key={key} role="tab" id={`summer-tab-${key}`} aria-selected={activeTab === key} aria-controls={`summer-panel-${key}`} onClick={() => setTab(key)}>{label}</Button>)}</div>}
    <section id="summer-panel-prepare" role="tabpanel" aria-label="Summer courses and dates" hidden={activeTab !== 'prepare'}>
    {period.status !== 'DRAFT' && <Deadlines period={period} />}
    {period.qaClock && <Panel title="QA testing clock"><p>Temporary QA clock: {summerDate(period.qaServerTime)}. Only this QA period uses the simulated time; normal deadline checks remain enabled. Reload the student page after moving time.</p>
      <div className="inline-actions">{[['requestsOpen','Move to submission opening'],['requestsClose','Move past submission deadline'],['confirmationOpen','Move to confirmation opening'],['confirmationClose','Move past confirmation deadline']].map(([target,label]) => <Button key={target} disabled={busy} onClick={() => mutate('/qa/clock', 'POST', { target })}>{label}</Button>)}
      <Button disabled={busy} onClick={() => mutate('/qa/notifications')}>Deliver QA notifications and reminders</Button></div></Panel>}
    <div hidden={period.status === 'DRAFT' && setupStep !== 'courses'}><Panel className="summer-course-panel" title="Choose summer courses">
      <div className="filter-bar summer-course-filters" role="group" aria-label="Summer course filters">
        <div className="filter-bar-fields">
          <Field label="Search courses"><input type="search" placeholder="Course code or name" value={search} onChange={e => setSearch(e.target.value)} /></Field>
          {period.status !== 'DRAFT' && <Select label="Decision" value={filter} onChange={setFilter} options={['Pending', 'Approved', 'Rejected']} empty="All decisions" />}
          <FormControlLabel control={<Checkbox checked={selectedOnly} onChange={e => setSelectedOnly(e.target.checked)} />} label="Selected only" />
        </div>
        <span className="summer-course-count">{included.length} of {listings.length} selected</span>
      </div>
      <Table label="Summer course authorizations" rowKey="catalogKey" rows={rows.map(row => ({ ...row, catalogKey: row.course?._id || row._id }))} columns={[
        { label: 'Select', render: l => <Checkbox inputProps={{ 'aria-label': `Select ${l.course?.code}` }} checked={l.included} disabled={busy || period.status !== 'DRAFT'} onChange={e => selectCourse(l, e.target.checked)} /> },
        { label: 'Course', render: l => <><b>{l.course?.code}</b><p>{l.course?.name} · {l.course?.creditHours} hours</p></> },
        { label: 'Proposed details', render: l => <><SummerProposal course={l} />{l.included && ['DRAFT', 'REQUESTS_OPEN', 'REQUESTS_CLOSED'].includes(period.status) && <Button disabled={busy} onClick={() => setDialog({ type: 'proposal', listing: l })}>Edit proposal</Button>}</> },
        ...(period.status === 'DRAFT' ? [] : [{ label: 'Decision', render: l => <><Badge>{l.decision}</Badge>{l.rejectionReason && <p>{l.rejectionReason}</p>}
          {period.status === 'UNDER_REVIEW' && l.included && <><Button disabled={busy} onClick={() => setDialog({ type: 'approve', listing: l })}>Approve</Button><Button disabled={busy} onClick={() => setDialog({ type: 'reject', listing: l })}>Reject</Button></>}
          {period.status === 'FINALIZED' && l.decision === 'Approved' && <Button disabled={busy || !!l.offering} onClick={() => mutate(`/listings/${l._id}/transfer`)}>{l.offering ? 'Draft linked' : 'Transfer to offering drafts'}</Button>}</> }])
      ]} empty={search || selectedOnly || filter ? 'No courses match your filters.' : 'No courses are available in the catalog.'} />
    </Panel>{period.status === 'DRAFT' && <div className="summer-continue"><span>{included.length} courses selected</span><Button variant="contained" disabled={!included.length || busy} onClick={() => setSetupStep('dates')}>Continue to dates</Button></div>}</div>
    {period.status === 'DRAFT' && <div hidden={setupStep !== 'dates'}><ErrorBox error={policies.error} /><Configuration period={period} profiles={policies.data?.policies || []} busy={busy} save={body => mutate('', 'PATCH', body)} /></div>}
    {period.qaClock && id === PREPARED_TEST_PERIOD && <details className="summer-disclosure"><summary>Testing tools <span>Hana &amp; Abdullah scenarios</span></summary><Panel title="Ready to test with Hana and Abdullah" className="summer-test-guide">
      <p>Use the existing catalog courses and accounts. Students will see the list only after you publish it.</p>
      <div className="summer-test-cards"><article><span>Hana · 61-10002</span><h3>Probation limit: 6 hours</h3><p>COMM401 · 6 hours</p><small>Request this course to fill her limit. An additional course must be rejected.</small></article><article><span>Abdullah · 61-10003</span><h3>Standard limit: 10 hours</h3><p>CSEN202 · 6 hours + MATH401 · 4 hours</p><small>Two existing failed courses fill his limit. CSEN403 stays blocked by its prerequisite.</small></article></div>
      {period.status === 'DRAFT' && <Button variant="contained" disabled={busy} onClick={prepareCourses}>Select Hana & Abdullah test courses</Button>}
      <p className="summer-help">Also selects CSEN403, CSEN603 and DMET601 for shared demand, prerequisite and major checks. Existing course records and academic results are preserved.</p>
    </Panel></details>}
    </section>
    <section id="summer-panel-demand" role="tabpanel" aria-labelledby="summer-tab-demand" hidden={activeTab !== 'demand'}>
    <Panel title="Student selections">
      <p>Confirmed demand counts unique students who confirmed and remain academically eligible. Initial and active counts describe requests, not registrations.</p>
      <Table label="Summer student selections" rows={demand.courses || []} rowKey="listingId" columns={[
        { label: 'Course', render: r => r.course?.code }, { label: 'Submitted students', render: r => participatingStudents(r).length },
        ...[['initial','Initial'],['active','Active'],['confirmed','Confirmed eligible'],['withdrawn','Withdrawn'],['declined','Declined'],['unconfirmed','Unconfirmed'],['invalid','Academically invalid']].map(([key,label]) => ({ label, render: r => r[key] ?? 0 })),
        { label: 'Evidence', render: r => <details><summary>Demand details</summary>
          <p>Confirmed preference ranks: {Object.entries(r.preferenceDistribution || {}).map(([rank,count]) => `#${rank}: ${count}`).join(', ') || 'None'}</p>
          {submissionClosed && (r.students || []).map((s,i) => <p key={s.requestId || i}>{s.studentId || 'Student ID unavailable'}: {s.bucket}{s.reasons?.length ? ` — ${s.reasons.join(' ')}` : ''}</p>)}
          {submissionClosed && (r.graduationEvidence || []).map((e,i) => <p key={i}>{e.studentId}: {e.evidence}</p>)}
        </details> },
        ...(submissionClosed ? [{ label: 'Student IDs', render: r => {
          const students = participatingStudents(r);
          const ids = [...new Set(students.map(s => s.studentId).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
          return <div className="summer-student-id-summary">{ids.length ? ids.join(', ') : 'No submissions'}{students.some(s => !s.studentId) && <p>Student ID unavailable for some submissions.</p>}</div>;
        } }] : []),
      ]} />
      <Notice>Graduation urgency: unavailable. Accepted plans provide supporting evidence, but the available data cannot establish graduation delay or future course availability.</Notice>
      <p>{period.status === 'FINALIZED' ? 'Frozen final demand snapshot' : 'Demand calculated'}: {summerDate(demand.calculatedAt)}</p>
    </Panel>
    </section>
    {activeTab === 'history' && <section id="summer-panel-history" role="tabpanel" aria-labelledby="summer-tab-history"><SummerActivity id={id} ctx={ctx} revision={period.revision} listings={listings} /></section>}
    <section id="summer-panel-activity" role="tabpanel" aria-labelledby="summer-tab-activity" hidden={activeTab !== 'activity'}>
    <Panel title="Previous summer petitions"><Table label="Previous summer petitions" rows={periods.filter(p => p._id !== id && ['REQUESTS_CLOSED', 'UNDER_REVIEW', 'FINALIZED'].includes(p.status))} empty="No previous summer petitions yet." columns={[
      { label: 'Summer', render: p => summerLabel(p.term?.academicYear) },
      { label: 'Start date', render: p => dateOnly(p.requestsOpen) },
      { label: 'End date', render: p => dateOnly(p.requestsClose ? new Date(new Date(p.requestsClose).getTime() - 1) : null) },
      { label: 'Status', render: p => <Badge>{{ REQUESTS_CLOSED: 'Closed', UNDER_REVIEW: 'Under review', FINALIZED: 'Finalized' }[p.status]}</Badge> },
      { label: 'Petition', render: p => <Button onClick={() => onOpenPeriod(p._id)}>View petition</Button> }
    ]} /></Panel>
    </section>
    {actionLabel && (period.status !== 'DRAFT' || setupStep === 'dates') && <div className="summer-next-action"><div><b>{period.status === 'DRAFT' ? 'Make courses visible to students' : 'Ready for the next phase?'}</b><p>{period.status === 'DRAFT' ? 'Students will see your selected courses. Course selections and academic policies are locked after publishing.' : 'The server checks deadlines and required decisions before advancing. Submissions and confirmation cannot close before their deadlines.'}</p></div><Button variant="contained" disabled={busy || (period.status === 'DRAFT' && !included.length)} onClick={() => setDialog({ type: 'transition' })}>{actionLabel}</Button></div>}
    {dialog?.type === 'deadline' && <DeadlineDialog period={period} busy={busy} error={error} close={() => setDialog(null)} save={endDate => mutate('/deadline', 'PATCH', { endDate })} />}
    {dialog?.type === 'proposal' && <ProposalEditor key={dialog.listing._id} listing={dialog.listing} busy={busy} error={error} close={() => setDialog(null)} save={proposal => mutate(`/listings/${dialog.listing._id}`, 'PATCH', { proposal })} />}
    {dialog && !['deadline', 'proposal'].includes(dialog.type) && <AdminDialog dialog={dialog} period={period} busy={busy} error={error} close={() => setDialog(null)} save={body => {
      if (dialog.type === 'transition') return mutate('/transitions', 'POST', { status: next[period.status] });
      return mutate(`/listings/${dialog.listing._id}/decision`, 'POST', { decision: dialog.type === 'approve' ? 'Approved' : 'Rejected', ...body });
    }} />}
  </div>;
}
function PolicyNotice({ policy }) {
  if (!policy?.reference) return null;
  return <Notice>Policy reference: {policy.reference}. {policy.goodStandingHours != null && <>Configured allowance: {policy.goodStandingHours} hours in good standing; {policy.probationHours} hours on probation. </>}Testing or QA profiles are demonstration settings, not official university regulations.</Notice>;
}
function SummerActivity({ id, ctx, revision, listings }) {
  const [page, setPage] = useState(1);
  const resource = useResource(signal => ctx.api(`${root}/${id}/activity?page=${page}`, { signal }), [id, page, revision]);
  return <Panel title="Petition activity"><ErrorBox error={resource.error} />{resource.loading ? <Loading /> : <>
    <Table label="Summer petition activity" rows={resource.data?.activities || []} paginate={false} columns={[
      { label: 'Time', render: row => summerDate(row.at) }, { label: 'Actor', render: row => row.actor?.fullName || 'Unavailable' },
      { label: 'Action', render: row => title(row.action) },
      { label: 'Course', render: row => listings.find(listing => listing._id === row.listing)?.course?.code || '—' },
      { label: 'Details', render: row => [row.details?.reason, row.details?.status && title(row.details.status), row.details?.decision,
        typeof row.details?.included === 'boolean' ? row.details.included ? 'Course included' : 'Course excluded' : null,
        row.details?.endDate && `Deadline: ${row.details.endDate}`, row.details?.demand?.confirmed != null ? `Confirmed eligible: ${row.details.demand.confirmed}` : null].filter(Boolean).join(' · ') || 'Recorded' }
    ]} empty="No activity recorded." />
    <Pagination page={page} total={resource.data?.total || 0} pageSize={50} onPageChange={setPage} noun="activities" />
  </>}</Panel>;
}
function ProposalEditor({ listing, busy, error, close, save }) {
  const proposal = listing.proposal || {};
  const [form, setForm] = useState({ start: cairoInput(proposal.start), end: cairoInput(proposal.end), fee: proposal.fee ?? '', currency: proposal.currency || 'EGP', sessions: proposal.sessions || [] });
  const [invalid, setInvalid] = useState(null);
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));
  function submit(event) {
    event.preventDefault(); setInvalid(null);
    try {
      const value = { sessions: form.sessions.map(({ day, startTime, endTime }) => ({ day, startTime, endTime })) };
      if (form.start || form.end) { value.start = cairoInstant(form.start); value.end = cairoInstant(form.end); }
      if (form.fee !== '') { value.fee = Number(form.fee); value.currency = form.currency.toUpperCase(); }
      save(value);
    } catch (failure) { setInvalid(failure); }
  }
  return <Modal title={`Proposed details: ${listing.course?.code}`} busy={busy} onClose={close} actions={<>
    <Button disabled={busy} onClick={close}>Cancel</Button><Button type="submit" form="summer-proposal-form" variant="contained" disabled={busy}>Save proposal</Button>
  </>}><form id="summer-proposal-form" onSubmit={submit}>
    <p>These details are provisional and lock when confirmation opens. Leave unknown information empty; students must acknowledge it.</p>
    <div className="form-grid">
      <Field label="Proposed start (Cairo)"><input type="datetime-local" value={form.start} onChange={e => set('start', e.target.value)} /></Field>
      <Field label="Proposed end (Cairo)"><input type="datetime-local" value={form.end} onChange={e => set('end', e.target.value)} /></Field>
      <Field label="Proposed fee"><input type="number" min="0" step="0.01" value={form.fee} onChange={e => set('fee', e.target.value)} /></Field>
      <Field label="Currency"><input maxLength={3} pattern="[A-Za-z]{3}" value={form.currency} onChange={e => set('currency', e.target.value)} /></Field>
    </div>
    {form.sessions.map((session, index) => <div className="form-grid" key={index}>
      <Select label={`Session ${index + 1} day`} value={session.day} empty={null} options={['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']} onChange={value => set('sessions', form.sessions.map((s,i) => i === index ? { ...s, day: value } : s))} />
      {['startTime','endTime'].map(key => <Field key={key} label={`Session ${index + 1} ${key === 'startTime' ? 'start' : 'end'} (Cairo)`}><input required type="time" value={session[key]} onChange={e => set('sessions', form.sessions.map((s,i) => i === index ? { ...s, [key]: e.target.value } : s))} /></Field>)}
      <Button disabled={busy} onClick={() => set('sessions', form.sessions.filter((_,i) => i !== index))}>Remove session {index + 1}</Button>
    </div>)}
    <Button disabled={busy} onClick={() => set('sessions', [...form.sessions, { day: 'Sunday', startTime: '', endTime: '' }])}>Add session</Button>
    <ErrorBox error={invalid || error} />
  </form></Modal>;
}
function DeadlineDialog({ period, busy, error, close, save }) {
  const field = period.status === 'CONFIRMATION_OPEN' ? 'confirmationClose' : 'requestsClose';
  const [endDate, setEndDate] = useState(() => cairoInput(new Date(new Date(period[field]).getTime() - 1)).slice(0, 10));
  return <Modal title={field === 'requestsClose' ? 'Edit submission deadline' : 'Edit confirmation deadline'} busy={busy} onClose={close} actions={<><Button disabled={busy} onClick={close}>Cancel</Button><Button variant="contained" disabled={busy || !endDate} onClick={() => save(endDate)}>Save deadline</Button></>}>
    <Field label="Deadline date (Cairo time)"><input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} /></Field>
    <p>The petition stays open through the end of this date in Cairo time. Extending a closed petition reopens submissions. Students will receive a deadline-change notification.</p><ErrorBox error={error} />
  </Modal>;
}
function Configuration({ period, profiles, busy, save }) {
  const fields = [['requestStartDate', 'Selection start date'], ['requestEndDate', 'Selection end date'], ['confirmationStartDate', 'Confirmation start date'], ['confirmationEndDate', 'Confirmation end date']];
  const [form, setForm] = useState(() => ({ requestStartDate: cairoInput(period.requestsOpen).slice(0, 10), requestEndDate: period.requestsClose ? cairoInput(new Date(new Date(period.requestsClose).getTime() - 1)).slice(0, 10) : '', confirmationStartDate: cairoInput(period.confirmationOpen).slice(0, 10), confirmationEndDate: period.confirmationClose ? cairoInput(new Date(new Date(period.confirmationClose).getTime() - 1)).slice(0, 10) : '', policyId: '' }));
  const [error, setError] = useState(null);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const profileId = form.policyId || profiles.find(p => p.reference === period.policy?.reference)?.id || (profiles.length === 1 ? profiles[0].id : '');
  const selected = profiles.find(p => p.id === profileId) || period.policy;
  function submit() {
    setError(null);
    try { return save({ policyId: profileId, requestStartDate: form.requestStartDate, requestEndDate: form.requestEndDate, confirmationStartDate: form.confirmationStartDate, confirmationEndDate: form.confirmationEndDate }); }
    catch (e) { setError(e); }
  }
  return <Panel title="When can students select courses?"><p className="summer-help">Set the selection and enrollment confirmation windows. Each end date includes the full day.</p><ErrorBox error={error} />
    <div className="form-grid">{fields.map(([k,label]) => <Field key={k} label={label}><input type="date" value={form[k]} onChange={e => set(k, e.target.value)} /></Field>)}
      {profiles.length > 1 && <Select label="Credit hour rules" value={profileId} onChange={v => set('policyId', v)} options={profiles.map(p => ({ value: p.id, label: p.reference }))} empty="Select an approved policy" />}
    </div>{!profiles.length && <Notice>No approved summer policies are configured. Publication is blocked until the institution supplies one.</Notice>}
    <PolicyNotice policy={selected} />
    <div className="summer-form-actions"><small>Dates and policy lock after publication.</small><Button variant="contained" disabled={busy || !profileId || !form.requestStartDate || !form.requestEndDate || form.requestEndDate < form.requestStartDate || !form.confirmationStartDate || !form.confirmationEndDate || form.confirmationStartDate <= form.requestEndDate || form.confirmationEndDate < form.confirmationStartDate} onClick={submit}>Save dates</Button></div></Panel>;
}
function AdminDialog({ dialog, period, busy, error, close, save }) {
  const [reason, setReason] = useState('');
  const submit = () => save({ reason });
  return <Modal title={dialog.type === 'transition' ? `Continue to ${title(next[period.status])}` : `${title(dialog.type)} ${dialog.listing?.course?.code}`} onClose={close} busy={busy}
    actions={<><Button disabled={busy} onClick={close}>Cancel</Button><Button disabled={busy || (dialog.type === 'reject' && !reason.trim())} onClick={submit}>Save</Button></>}>
    {dialog.type === 'transition' && <p>This advances the period and locks the applicable configuration. Deadlines and all required decisions will be checked.</p>}
    {dialog.type === 'reject' && <Field label="Rejection reason"><textarea value={reason} maxLength={2000} onChange={e => setReason(e.target.value)} /></Field>}
    {dialog.type === 'approve' && <p>Approval transfers no students and charges no fees. After finalization, the course can be sent to an unpublished offering draft for administrator completion.</p>}
    <ErrorBox error={error} />
  </Modal>;
}
