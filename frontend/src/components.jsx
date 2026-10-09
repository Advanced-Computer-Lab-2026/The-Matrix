import React, { useEffect, useRef, useState } from "react";
export const pretty = (value) =>
  String(value ?? "—")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
export const idOf = (value) => value?._id || value?.id || value || "";
export const date = (value) =>
  value
    ? new Date(value).toLocaleString("en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
export function Badge({ children }) {
  return (
    <span
      className={
        "badge " +
        (/Processed|Published|Assigned|active|Connected/.test(children) &&
        !/inactive/.test(children)
          ? "green"
          : /Pending|Draft|Not Started|Preview|Missing/.test(children)
            ? "amber"
            : "")
      }
    >
      {children}
    </span>
  );
}
export function Notice({ children, kind = "info" }) {
  return (
    <div
      className={"notice " + kind}
      role={kind === "error" ? "alert" : "status"}
    >
      {children}
    </div>
  );
}
export function ErrorBox({ error, retry }) {
  if (!error) return null;
  return (
    <Notice kind="error">
      <strong>{error.message || error}</strong>
      {error.details && (
        <ul>
          {error.details.map((d, i) => (
            <li key={i}>
              {typeof d === "string"
                ? d
                : `Row ${d.row || d.rowNumber || i + 1}: ${(d.errors || []).join("; ")}`}
            </li>
          ))}
        </ul>
      )}
      {retry && (
        <button className="text-button" onClick={retry}>
          Try again
        </button>
      )}
    </Notice>
  );
}
export function Empty({ title = "No records to show", children }) {
  return (
    <div className="empty">
      <span className="empty-icon">◇</span>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}
export function Loading() {
  return (
    <div className="loading" role="status">
      <span className="spinner" />
      Loading your workspace…
    </div>
  );
}
export function Field({ label, children, hint }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Select({
  label,
  value,
  onChange,
  options,
  empty = "Select…",
  ...props
}) {
  return (
    <Field label={label}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...props}
      >
        <option value="">{empty}</option>
        {options.map((o) => (
          <option
            key={typeof o === "string" ? o : o.value}
            value={typeof o === "string" ? o : o.value}
          >
            {typeof o === "string" ? pretty(o) : o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}
export function Table({ columns, rows, rowKey = "_id", empty, onRow }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={i}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row[rowKey] || i}>
              {columns.map((c, n) => (
                <td key={n}>
                  {c.render ? c.render(row) : (row[c.key] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <Empty>{empty}</Empty>}
    </div>
  );
}
export function Panel({ title, children, action }) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Modal({ title, children, onClose, wide = false }) {
  const ref = useRef(null);
  const previous = useRef(document.activeElement);
  useEffect(() => {
    ref.current.showModal();
    const before = previous.current;
    return () => before?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "wide" : ""}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="modal-title">
        <h2>{title}</h2>
        <button
          aria-label="Close dialog"
          className="icon-button"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Confirm({ title, text, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <p>{text}</p>
      <ErrorBox error={error} />
      <div className="form-actions">
        <button disabled={busy} onClick={onClose}>
          Cancel
        </button>
        <button
          className="danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
              onClose();
            } catch (e) {
              setError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Saving…" : "Confirm"}
        </button>
      </div>
    </Modal>
  );
}
export function useResource(loader, dependencies) {
  const [state, setState] = useState({
    data: null,
    error: null,
    loading: true,
  });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    const abort = new AbortController();
    setState({ data: null, error: null, loading: true });
    Promise.resolve()
      .then(() => loader(abort.signal))
      .then((data) => {
        if (current) setState({ data, error: null, loading: false });
      })
      .catch((error) => {
        if (current) setState({ data: null, error, loading: false });
      });
    return () => {
      current = false;
      abort.abort();
    };
  }, [...dependencies, revision]);
  return { ...state, reload: () => setRevision((r) => r + 1) };
}
