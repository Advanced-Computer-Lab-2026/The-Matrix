import React, { useEffect, useState } from "react";
import { Button } from "@mui/material";
import { ErrorBox, Field, Loading, Notice, Panel, Select, idOf, useResource } from "./components.jsx";

const root = "/workflow-requests/extra-hours";
const egp = value => new Intl.NumberFormat("en-EG", { style: "currency", currency: "EGP" }).format(value);

export function ExtraHoursForm({ ctx, student, onCreated, onBusyChange, initialTerm = "" }) {
  const [term, setTerm] = useState(initialTerm);
  const [selected, setSelected] = useState([]);
  const [course, setCourse] = useState("");
  const [graduating, setGraduating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const canRequest = Boolean(idOf(ctx.user)) && idOf(student.assignedAdvisor) === idOf(ctx.user);
  const terms = useResource(signal => ctx.demo || !canRequest ? Promise.resolve({ terms: [] }) : ctx.api("/terms", { signal }), [ctx.api, ctx.demo, canRequest]);
  useEffect(() => { if (!term) setTerm((terms.data?.terms || []).find(t => t.isActive)?._id || ""); }, [terms.data, term]);
  const context = useResource(signal => term && !ctx.demo && canRequest
    ? ctx.api(`${root}/${encodeURIComponent(student.studentId)}/context?term=${encodeURIComponent(term)}`, { signal })
    : Promise.resolve(null), [ctx.api, ctx.demo, canRequest, term, student.studentId]);
  const data = idOf(context.data?.term) === term && !context.loading && !context.error ? context.data : null;
  const items = selected.flatMap(item => {
    const value = data?.courses.find(c => c._id === item.course);
    return value ? [{ ...value, hours: item.hours }] : [];
  });
  const hours = items.reduce((sum, item) => sum + Number(item.hours), 0);
  const total = items.reduce((sum, item) => sum + Number(item.hours) * item.pricePerHour, 0);
  const maximum = data ? graduating ? 34 : Math.min(34, data.allowance.allowed + 3) : null;
  const limit = data ? maximum - (data.bachelorProject ? 0 : data.allowance.allowed) : 0;
  const overLimit = hours > limit;
  const invalid = items.some(item => !Number.isInteger(item.hours) || item.hours < 1 || item.hours > item.creditHours);
  const blocked = busy || !data || data.allowance.probation;
  function changeTerm(value) {
    setTerm(value); setSelected([]); setCourse(""); setGraduating(false); setError(null);
  }
  async function submit(event) {
    event.preventDefault();
    if (blocked || !items.length || overLimit || invalid) return;
    setBusy(true); onBusyChange?.(true); setError(null);
    try {
      const result = await ctx.api(`${root}/${encodeURIComponent(student.studentId)}`, { method: "POST", body: {
        term, graduatingWithinOneYear: graduating, courses: items.map(item => ({ course: item._id, hours: item.hours })),
      } });
      setSelected([]); setCourse(""); setGraduating(false);
      context.reload(); ctx.reloadStudents(); ctx.notify("Extra-hours request submitted for coordinator review."); onCreated(result.request);
    } catch (err) { setError(err); } finally { setBusy(false); onBusyChange?.(false); }
  }
  if (!canRequest) return <Notice>Only this student's assigned advisor can submit extra-hours requests.</Notice>;
  return <Panel title="Request extra credit hours" className="extra-hours-compose">
    <p className="extra-hours-intro">Choose courses, review the cost, and send your request to the coordinator.</p>
    {ctx.demo && <Notice>Sign in to submit an extra-hours request.</Notice>}
    <form onSubmit={submit} className="extra-hours-compose-grid">
      <div className="extra-hours-compose-main">
        <Select label="Academic term" value={term} onChange={changeTerm} disabled={busy || terms.loading || Boolean(ctx.demo)}
          options={(terms.data?.terms || []).map(t => ({ value: t._id, label: `${t.season} ${t.academicYear}` }))} />
        <ErrorBox error={terms.error} retry={terms.reload} />
        <ErrorBox error={context.error} retry={context.reload} />
        <ErrorBox error={error} />
        {(terms.loading || context.loading) && <Loading />}
        {data && <>
          <dl className="extra-hours-budget">
            <div><dt>Selected schedule</dt><dd>{data.selectedHours} <small>hours</small></dd></div>
            <div><dt>Base allowance</dt><dd>{data.allowance.allowed} <small>hours</small></dd></div>
            <div><dt>Maximum total</dt><dd>{maximum} <small>hours</small></dd></div>
          </dl>
          {data.allowance.probation && <Notice kind="error">Probation students cannot receive extra hours.</Notice>}
          {data.bachelorProject && <Notice>Bachelor project · {data.bachelorProject.season}. Request full credit hours for companion courses, including courses below the base allowance. At most two core courses and two permitted humanities may accompany the project.</Notice>}
          <label className="extra-hours-graduation"><input type="checkbox" checked={graduating} disabled={blocked} onChange={e => setGraduating(e.target.checked)} />
            <span><b>Graduating within one year</b><small>I confirm this declaration, subject to coordinator confirmation. The total limit is 34 hours.</small></span>
          </label>
          <h3>Courses in this request</h3>
          <div className="extra-hours-course-picker">
            <Select label="Add a course" value={course} onChange={setCourse} disabled={blocked}
              empty={data.courses.length ? "Choose a course…" : "No courses available"}
              options={data.courses.filter(c => !selected.some(item => item.course === c._id)).map(c => ({ value: c._id, label: `${c.code} · ${c.name} (${c.creditHours} hours)` }))} />
            <Button variant="outlined" type="button" disabled={blocked || !course} onClick={() => {
              const value = data.courses.find(c => c._id === course);
              if (!value || selected.some(item => item.course === course)) return;
              setSelected([...selected, { course, hours: data.bachelorProject ? value.creditHours : Math.min(3, value.creditHours) }]); setCourse("");
            }}>Add course</Button>
          </div>
          {!items.length ? <div className="extra-hours-course-empty">No courses added yet.<small>Choose a course above to see its requested hours and cost.</small></div>
            : <ul className="extra-hours-course-items">{items.map(item => <li key={item._id}>
              <div className="extra-hours-course-name"><b>{item.code}</b><span>{item.name}</span><small>{item.courseCategory === "repeated" ? "Repeated course" : "New course"} · {egp(item.pricePerHour)} / hour</small></div>
              <Field label={`Extra hours for ${item.code}`}><input type="number" min={data.bachelorProject ? item.creditHours : 1} max={item.creditHours} step="1" required
                readOnly={Boolean(data.bachelorProject)} disabled={busy} value={item.hours} onChange={e => setSelected(selected.map(c => c.course === item._id ? { ...c, hours: e.target.value === "" ? "" : Number(e.target.value) } : c))} /></Field>
              <div className="extra-hours-course-subtotal"><b>{egp(Number(item.hours) * item.pricePerHour)}</b><Button type="button" size="small" disabled={busy} aria-label={`Remove ${item.code}`} onClick={() => setSelected(selected.filter(c => c.course !== item._id))}>Remove</Button></div>
            </li>)}</ul>}
        </>}
        {!term && !terms.loading && !terms.error && <p className="extra-hours-intro">Select an academic term to load eligible courses and the student's allowance.</p>}
      </div>
      <aside className="extra-hours-request-summary" aria-label="Request cost summary">
        <h3>Request summary</h3>
        <dl><div><dt>Courses</dt><dd>{items.length}</dd></div><div><dt>Requested extra hours</dt><dd>{hours}</dd></div><div className="extra-hours-request-total"><dt>Estimated total</dt><dd>{egp(total)}</dd></div></dl>
        {overLimit && <Notice kind="error">This request exceeds the {limit}-hour request limit. Reduce the requested hours.</Notice>}
        <Button variant="contained" fullWidth type="submit" disabled={blocked || !items.length || overLimit || invalid}>{busy ? "Submitting…" : "Submit for approval"}</Button>
        <p>The coordinator reviews eligibility and cost. After approval, the student chooses payment or deferral to the next installment.</p>
        <details><summary>Rates and credit-hour rules</summary><p>New courses: EGP 800/hour. Repeated courses: EGP 1,000/hour. Normally, extra hours are limited to three above the base allowance, with a maximum of 34 total hours. Probation students cannot receive extra hours. Existing requests also count toward the limits and are checked on submission.</p></details>
      </aside>
    </form>
  </Panel>;
}
