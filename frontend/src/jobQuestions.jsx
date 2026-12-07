// Application questions for student jobs: the staff editor and the student answer fields.
import { Button } from "@mui/material";
import React, { useEffect, useState } from "react";
import {
  ActionIconButton, Confirm, ErrorBox, Field, Loading, Notice, Panel, Select, Table, useResource,
} from "./components.jsx";
import { Editor } from "./management.jsx";

export const JOB_TYPES = [
  { value: "junior_ta", label: "Junior TA" },
  { value: "event_usher", label: "Event usher" },
];
export const typeLabel = (type) => JOB_TYPES.find((t) => t.value === type)?.label || type;

export const ANSWER_TYPES = [
  { value: "text", label: "Short text" },
  { value: "long_text", label: "Paragraph" },
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone number" },
  { value: "number", label: "Number" },
  { value: "choice", label: "Choice from a list" },
  { value: "yes_no", label: "Yes or no" },
];
const answerTypeLabel = (type) => ANSWER_TYPES.find((t) => t.value === type)?.label || type;
const PREFILL_LABELS = { fullName: "the student's name", email: "the student's email", studentId: "the student's ID" };

export function formatAnswer(answer) {
  if (answer.type === "yes_no") return answer.value ? "Yes" : "No";
  return String(answer.value ?? "—");
}

// One input for one question, used in the student's application form.
export function AnswerField({ question, value, onChange }) {
  const common = { required: question.required, value: value ?? "", onChange: (e) => onChange(e.target.value) };
  const hint = question.help || undefined;
  const label = question.required ? question.label : `${question.label} (optional)`;
  if (question.type === "choice" || question.type === "yes_no") {
    const options = question.type === "yes_no"
      ? [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]
      : question.options.map((o) => ({ value: o, label: o }));
    return <Select label={label} required={question.required} value={value ?? ""} onChange={onChange}
      options={options} empty="Select an answer" helperText={hint} />;
  }
  if (question.type === "long_text") {
    return <Field label={label} hint={hint}><textarea rows={3} maxLength={2000} {...common} /></Field>;
  }
  if (question.type === "number") {
    return <Field label={label} hint={hint}>
      <input type="number" step="any" min={question.min ?? undefined} max={question.max ?? undefined} {...common} />
    </Field>;
  }
  const inputType = { email: "email", phone: "tel" }[question.type] || "text";
  return <Field label={label} hint={hint}><input type={inputType} maxLength={2000} {...common} /></Field>;
}

// Staff editor for the question set of each job type.
export function QuestionSetEditor({ ctx }) {
  const [jobType, setJobType] = useState("junior_ta");
  const sets = useResource((signal) => ctx.api("/jobs/questions", { signal }), [ctx.api]);
  const [questions, setQuestions] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [resetting, setResetting] = useState(false);
  const [pendingType, setPendingType] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (sets.data) { setQuestions(sets.data.questions[jobType]); setDirty(false); setError(null); }
  }, [sets.data, jobType]);

  function change(next) { setQuestions(next); setDirty(true); }
  function move(index, by) {
    const next = [...questions];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    change(next);
  }
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const result = await ctx.api(`/jobs/questions/${jobType}`, { method: "PUT", body: { questions } });
      ctx.notify(result.message);
      sets.reload();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const switchType = (value) => {
    if (!value || value === jobType) return;
    if (dirty) setPendingType(value);
    else setJobType(value);
  };

  return <>
    <Panel title={`Application questions · ${typeLabel(jobType)}`}
      action={<Button variant="outlined" onClick={() => setEditing({ index: -1, question: { label: "", type: "text", required: true, help: "", options: [] } })}>
        Add question
      </Button>}>
      <p className="muted">
        Students answer these questions when they apply to a {typeLabel(jobType)} job. Changes apply to new applications;
        applications already sent keep the questions they answered.
      </p>
      <div className="form-grid">
        <Select label="Job type" value={jobType} onChange={switchType} options={JOB_TYPES} empty="Select a job type" />
      </div>
      <ErrorBox error={sets.error} />
      {!questions ? <Loading /> : <Table label={`${typeLabel(jobType)} application questions`} rows={questions} rowKey="id" paginate={false}
        onOpenRow={(q) => setEditing({ index: questions.indexOf(q), question: q })}
        empty="Add at least one question."
        columns={[
          { label: "Question", render: (q) => <>
            <b>{q.label}</b>
            <small>{[q.help, q.prefill && `Filled in from ${PREFILL_LABELS[q.prefill]}`].filter(Boolean).join(" · ")}</small>
          </> },
          { label: "Answer type", hideOnMobile: true, render: (q) => <>
            {answerTypeLabel(q.type)}
            {q.type === "choice" && <small>{q.options.join(", ")}</small>}
            {q.type === "number" && (q.min !== null || q.max !== null) && <small>{q.min ?? "any"} to {q.max ?? "any"}</small>}
          </> },
          { label: "Required", render: (q) => (q.required ? "Required" : "Optional") },
          { label: "Actions", render: (q) => {
            const index = questions.indexOf(q);
            return <div className="inline-actions">
              <ActionIconButton icon="moveUp" label={`Move "${q.label}" up`} disabled={index === 0} onClick={() => move(index, -1)} />
              <ActionIconButton icon="moveDown" label={`Move "${q.label}" down`} disabled={index === questions.length - 1} onClick={() => move(index, 1)} />
              <ActionIconButton icon="edit" label={`Edit "${q.label}"`} aria-haspopup="dialog" onClick={() => setEditing({ index, question: q })} />
              <ActionIconButton icon="delete" label={`Remove "${q.label}"`} aria-haspopup="dialog"
                disabled={questions.length === 1} onClick={() => setRemoving(q)} />
            </div>;
          } },
        ]} />}
      <ErrorBox error={error} />
      {dirty && <Notice kind="warning">You have unsaved changes to these questions.</Notice>}
      <div className="form-actions">
        <Button disabled={busy} onClick={() => setResetting(true)}>Restore default questions</Button>
        <Button variant="contained" loading={busy} disabled={!dirty} onClick={save}>Save questions</Button>
      </div>
    </Panel>
    {editing && <QuestionEditor record={editing.question} onClose={() => setEditing(null)}
      onSave={(question) => change(editing.index < 0
        ? [...questions, question]
        : questions.map((q, i) => (i === editing.index ? question : q)))} />}
    {removing && <Confirm title="Remove this question?"
      text={`"${removing.label}" will no longer be asked. Save the questions to apply the change.`}
      confirmLabel="Remove question" onClose={() => setRemoving(null)}
      onConfirm={() => change(questions.filter((q) => q !== removing))} />}
    {pendingType && <Confirm title="Discard unsaved changes?"
      text={`Your changes to the ${typeLabel(jobType)} questions have not been saved.`}
      confirmLabel="Discard changes" onClose={() => setPendingType("")}
      onConfirm={() => setJobType(pendingType)} />}
    {resetting && <Confirm title="Restore the default questions?"
      text={`The ${typeLabel(jobType)} questions go back to the original list. Questions you added are removed.`}
      confirmLabel="Restore defaults" onClose={() => setResetting(false)}
      onConfirm={async () => {
        const result = await ctx.api(`/jobs/questions/${jobType}`, { method: "DELETE" });
        ctx.notify(result.message);
        sets.reload();
      }} />}
  </>;
}

function QuestionEditor({ record, onClose, onSave }) {
  const [q, setQ] = useState({
    ...record,
    optionsText: (record.options || []).join("\n"),
    min: record.min ?? "",
    max: record.max ?? "",
  });
  const set = (key, value) => setQ({ ...q, [key]: value });
  return (
    <Editor title={record.label ? "Edit question" : "Add question"} onClose={onClose}
      onSave={() => {
        const options = q.optionsText.split("\n").map((o) => o.trim()).filter(Boolean);
        if (q.type === "choice" && new Set(options).size < 2) throw new Error("Add at least two different choices, one per line.");
        if (q.type === "number" && q.min !== "" && q.max !== "" && Number(q.min) > Number(q.max)) {
          throw new Error("The lowest value must not be above the highest value.");
        }
        const { optionsText, ...rest } = q;
        onSave({
          ...rest,
          label: q.label.trim(),
          help: q.help.trim(),
          options: q.type === "choice" ? options : [],
          min: q.type === "number" && q.min !== "" ? Number(q.min) : null,
          max: q.type === "number" && q.max !== "" ? Number(q.max) : null,
        });
      }}>
      <div className="form-grid">
        <Field label="Question">
          <input required maxLength={200} value={q.label} onChange={(e) => set("label", e.target.value)} />
        </Field>
        <Select label="Answer type" required value={q.type} onChange={(v) => set("type", v)} options={ANSWER_TYPES} empty="Select an answer type" />
        {q.type === "number" && <>
          <Field label="Lowest allowed value (optional)"><input type="number" step="any" value={q.min} onChange={(e) => set("min", e.target.value)} /></Field>
          <Field label="Highest allowed value (optional)"><input type="number" step="any" value={q.max} onChange={(e) => set("max", e.target.value)} /></Field>
        </>}
      </div>
      <div className="job-editor-text">
        {q.type === "choice" && <Field label="Choices" hint="One choice per line.">
          <textarea required rows={4} value={q.optionsText} onChange={(e) => set("optionsText", e.target.value)} />
        </Field>}
        <Field label="Help text (optional)" hint="Shown under the question, for example the grading scale.">
          <input maxLength={300} value={q.help} onChange={(e) => set("help", e.target.value)} />
        </Field>
        <label className="checkbox">
          <input type="checkbox" checked={q.required} onChange={(e) => set("required", e.target.checked)} />
          {" "}Students must answer this question
        </label>
        {q.prefill && <p className="muted">This answer is filled in from {PREFILL_LABELS[q.prefill]}; students can still change it.</p>}
      </div>
    </Editor>
  );
}
