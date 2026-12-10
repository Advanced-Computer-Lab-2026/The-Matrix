import { Button, Stack } from "@mui/material";
import React, { useState } from "react";
import { ErrorBox, Field, Loading, Notice, Panel, useResource } from "./components.jsx";

export function AcademicAdvisor({ api }) {
  const settings = useResource(signal => api("/academic-advisor", { signal }), [api]);
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function ask(text) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const reply = await api("/academic-advisor", { method: "POST", body: { question: text }, timeoutMs: 130000 });
      setResult({ ...reply, question: text });
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  if (settings.loading) return <Loading />;
  if (settings.error) return <>
    <ErrorBox error={settings.error} />
    <Button onClick={() => settings.reload()}>Try again</Button>
  </>;
  if (!settings.data) return null;

  const { questions, aiEnabled } = settings.data;
  return (
    <Stack spacing={2} sx={{ maxWidth: 800 }}>
      {aiEnabled ? (
        <Notice>Custom questions use the local Ollama model. Leave out names, student IDs, and grades. For decisions about your own plan, contact your assigned advisor.</Notice>
      ) : (
        <Notice>Guide mode is active. Choose a sample question below.</Notice>
      )}
      <Panel title="Sample questions">
        <Stack direction="row" gap={1} useFlexGap flexWrap="wrap" sx={{ p: 2 }}>
          {questions.map(sample => (
            <Button key={sample} variant="outlined" size="small" disabled={busy} onClick={() => ask(sample)}>{sample}</Button>
          ))}
        </Stack>
      </Panel>
      {aiEnabled && (
        <Panel title="Ask your own question">
          <Stack component="form" spacing={2} sx={{ p: 2 }} onSubmit={event => {
            event.preventDefault();
            if (!busy && question.trim().length >= 3) ask(question.trim());
          }}>
            <Field label="Your question" hint={`${question.length}/500 characters`}>
              <textarea value={question} onChange={event => setQuestion(event.target.value)} rows={3} maxLength={500} required />
            </Field>
            <Button type="submit" variant="contained" sx={{ alignSelf: "start" }} disabled={busy || question.trim().length < 3}>Ask advisor</Button>
          </Stack>
        </Panel>
      )}
      {busy && <p role="status">Finding an answer…</p>}
      <ErrorBox error={error} />
      {result && (
        <Panel title={result.source ? "Advising guide answer" : "AI answer"}>
          <Stack role="status" spacing={1} sx={{ p: 2, overflowWrap: "anywhere" }}>
            <strong>{result.question}</strong>
            <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{result.answer}</p>
            {result.source && <small>{result.source}</small>}
          </Stack>
        </Panel>
      )}
    </Stack>
  );
}
