import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  Alert, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Drawer,
  Table as MuiTable, TableBody, TableCell, TableContainer, TableHead,
  TableRow, TextField,
} from "@mui/material";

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
// Restore the list's scroll position and focus when returning from a detail view.
export function useDetailSelection(initialValue = "") {
  const [selected, updateSelected] = useState(initialValue);
  const current = useRef(initialValue);
  const listPosition = useRef(0);
  const trigger = useRef(null);
  const returning = useRef(false);
  const select = useCallback(value => {
    const next = typeof value === "function" ? value(current.current) : value;
    if (next && !current.current) {
      listPosition.current = window.scrollY;
      trigger.current = document.activeElement;
    }
    returning.current = Boolean(current.current && !next);
    current.current = next;
    updateSelected(next);
  }, []);
  const selectionKey = selected?._id || selected;
  useLayoutEffect(() => {
    if (selectionKey) {
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    if (!returning.current) return;
    returning.current = false;
    const frame = requestAnimationFrame(() => {
      window.scrollTo({ top: listPosition.current, behavior: "instant" });
      if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectionKey]);
  return [selected, select];
}

export function Tabs({ tabs, value, onChange, label }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map(([key, title]) => (
        <button key={key} type="button" role="tab" aria-selected={key === value}
          className={key === value ? "active" : ""} onClick={() => onChange(key)}>
          {title}
        </button>
      ))}
    </div>
  );
}

export function BackButton({ children, buttonRef, ...props }) {
  return (
    <Button {...props} ref={buttonRef} type="button" variant="outlined" className="back-button"
      startIcon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
        aria-hidden="true" focusable="false"><path d="M19 12H5m7-7-7 7 7 7" /></svg>}>
      {children}
    </Button>
  );
}

const actionIconPaths = {
  filter: "M3 5h18l-7 8v5l-4 2v-7z",
  clearFilters: "M3 5h18l-8 8v3l-3 2v-5zM16 17l5 5m0-5-5 5",
  delete: "M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5",
  edit: "M13.5 6.5l4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20z",
  moveUp: "M12 19V5m-6 6 6-6 6 6",
  moveDown: "M12 5v14m-6-6 6 6 6-6",
};

export function ActionIconButton({ icon, label, title = label, count, ...props }) {
  return (
    <Button type="button" {...props} className={`action-icon-button action-icon-${icon}`} aria-label={label} title={title}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d={actionIconPaths[icon]} />
      </svg>
      {count > 0 && <span aria-hidden="true">{count}</span>}
    </Button>
  );
}

export function FilterBar({ children, more, onClear, activeCount = 0, moreCount = 0, label = "Filters" }) {
  const [open, setOpen] = useState(false);
  const headingId = useId();
  return <>
    <div className="filter-bar" role="group" aria-label={label}>
      <div className="filter-bar-fields">{children}</div>
      {(more || (onClear && activeCount > 0)) && <div className="filter-bar-actions">
        {more && <ActionIconButton icon="filter" count={moreCount}
          label={moreCount ? `More filters (${moreCount} active)` : "More filters"}
          aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? `${headingId}-drawer` : undefined}
          onClick={() => setOpen(true)} />}
        {onClear && activeCount > 0 && <ActionIconButton icon="clearFilters" label="Clear all filters" onClick={onClear} />}
      </div>}
    </div>
    {more && <Drawer anchor="right" open={open} onClose={() => setOpen(false)}
      slotProps={{ paper: { id: `${headingId}-drawer`, className: "filter-drawer", role: "dialog", "aria-modal": true,
        "aria-labelledby": headingId } }}>
      <div className="filter-drawer-heading">
        <h2 id={headingId}>More filters</h2>
        <p>Results update as you make selections.</p>
      </div>
      <div className="filter-drawer-fields">{more}</div>
      <div className="filter-drawer-actions">
        {onClear && <ActionIconButton icon="clearFilters" label="Clear all filters"
          disabled={!activeCount} onClick={onClear} />}
        <Button type="button" variant="contained" onClick={() => setOpen(false)}>Done</Button>
      </div>
    </Drawer>}
  </>;
}

export function DetailScreen({ title, backLabel, onBack, busy = false, children }) {
  const back = useRef(null);
  useLayoutEffect(() => { back.current?.focus({ preventScroll: true }); }, []);
  return (
    <section className="detail-screen" aria-label={title}>
      <BackButton buttonRef={back} disabled={busy} onClick={onBack} aria-label={backLabel}>
        {backLabel}
      </BackButton>
      {children}
    </section>
  );
}

export function Badge({ children }) {
  const status = String(children ?? "");
  const tone = /^(Processed|Published|Assigned|Schedule Assigned|Active|Connected|Approved|Accepted|Paid)$/i.test(status)
    ? "success"
    : /^(Pending|Draft|Preview|Missing)$/i.test(status)
      ? "warning"
      : /^(Not Started$|Rejected|Inactive)/i.test(status) ? "error" : "primary";
  return <Chip size="small" label={children} sx={{
    fontWeight: 700, bgcolor: tone + ".light",
    color: tone === "error" ? "error.dark" : tone + ".main",
  }} />;
}

export function Notice({ children, kind = "info", action }) {
  return (
    <Alert severity={kind} role={kind === "error" ? "alert" : "status"} action={action} sx={{ my: 2 }}>
      {children}
    </Alert>
  );
}

export function ErrorBox({ error }) {
  if (!error) return null;
  return (
    <Notice kind="error">
      <strong>{error.message || error}</strong>
      {error.details?.length > 0 && (
        <ul>
          {error.details.map((detail, i) => (
            <li key={i}>{typeof detail === "string"
              ? detail
              : `Row ${detail.row || detail.rowNumber || i + 1}: ${(detail.errors || []).join("; ")}`}</li>
          ))}
        </ul>
      )}
    </Notice>
  );
}

export function Empty({ title = "No records to show", children }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Loading() {
  return (
    <div className="loading" role="status">
      <CircularProgress size={20} aria-hidden="true" />
      Loading…
    </div>
  );
}

export function Field({ label, children, hint }) {
  if (!React.isValidElement(children) || !["input", "textarea"].includes(children.type)
    || ["file", "checkbox", "radio"].includes(children.props.type)) {
    return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
  }
  const {
    min, max, step, readOnly, pattern, maxLength, minLength, inputMode,
    rows, ...inputProps
  } = children.props;
  return (
    <TextField {...inputProps} className="field-control" fullWidth label={label} helperText={hint}
      multiline={children.type === "textarea"} rows={rows}
      slotProps={{
        htmlInput: { min, max, step, readOnly, pattern, maxLength, minLength, inputMode },
        inputLabel: { shrink: true },
      }} />
  );
}

export function Select({ label, value, onChange, options, empty = "Select…", ...props }) {
  return (
    <TextField {...props} className="field-control" select fullWidth label={label}
      value={value} onChange={e => onChange(e.target.value)}
      slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
      <option value="">{empty}</option>
      {options.map(option => {
        const key = typeof option === "string" ? option : option.value;
        return <option key={key} value={key}>{typeof option === "string" ? pretty(option) : option.label}</option>;
      })}
    </TextField>
  );
}

export function usePagination(items, { pageSize = 10, rowKey = "_id" } = {}) {
  const [page, setPage] = useState(1);
  const resultKey = JSON.stringify(items.map(item => item?.[rowKey] || item?.id || item?.courseCode || item));
  useEffect(() => { setPage(1); }, [resultKey]);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(items.length / pageSize)));
  return { page: currentPage, setPage, pageSize, total: items.length,
    visibleItems: items.slice((currentPage - 1) * pageSize, currentPage * pageSize) };
}

export function Table({ columns, rows, rowKey = "_id", empty, label, paginate = true, onOpenRow, canOpenRow }) {
  const pagination = usePagination(rows, { rowKey });
  return (
    <div className="table-card">
    <TableContainer className="table-wrap" component="div" tabIndex={0}
      role="region" aria-label={label || "Results table"}>
      <MuiTable size="small" aria-label={label}>
        <TableHead><TableRow>{columns.map((column, i) => (
          <TableCell scope="col" key={i} sx={column.hideOnMobile ? { display: { xs: "none", md: "table-cell" } } : undefined}>
            {column.label}
          </TableCell>
        ))}</TableRow></TableHead>
        <TableBody>{rows.map((row, i) => {
          const clickable = onOpenRow && (!canOpenRow || canOpenRow(row));
          return (
          <TableRow key={row[rowKey] || i}
            hover={Boolean(clickable)} tabIndex={clickable ? 0 : undefined}
            sx={clickable ? { cursor: "pointer", "&:focus-visible": { outline: "2px solid currentColor", outlineOffset: "-2px" } } : undefined}
            onClick={clickable ? event => {
              if (!event.target.closest("button, a, input, select, textarea, label, [role=button]")) onOpenRow(row);
            } : undefined}
            onKeyDown={clickable ? event => {
              if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                onOpenRow(row);
              }
            } : undefined}
            className={paginate && (i < (pagination.page - 1) * pagination.pageSize || i >= pagination.page * pagination.pageSize) ? "table-page-hidden" : undefined}>
            {columns.map((column, index) => (
            <TableCell key={index} component={index === 0 ? "th" : "td"} scope={index === 0 ? "row" : undefined}
              sx={column.hideOnMobile ? { display: { xs: "none", md: "table-cell" } } : undefined}>
              {column.render ? column.render(row) : (row[column.key] ?? "—")}
            </TableCell>
          ))}</TableRow>
        ); })}</TableBody>
      </MuiTable>
      {!rows.length && <Empty>{empty}</Empty>}
    </TableContainer>
    {paginate && <Pagination page={pagination.page} total={pagination.total} pageSize={pagination.pageSize}
      onPageChange={pagination.setPage} noun="records" label={label ? `${label} pagination` : "Results pagination"} />}
    </div>
  );
}

export function Pagination({ page, total, pageSize = 10, onPageChange, loading = false, noun = "requests", label = "Results pagination" }) {
  if (total <= pageSize && page === 1) return null;
  return (
    <nav className="list-pagination" aria-label={label}>
      <span>Page {page} · {total} {noun}</span>
      <div>
        <Button type="button" variant="outlined" size="small" disabled={loading || page === 1} onClick={() => onPageChange(page - 1)}>Previous</Button>
        <Button type="button" variant="outlined" size="small" disabled={loading || page * pageSize >= total} onClick={() => onPageChange(page + 1)}>Next</Button>
      </div>
    </nav>
  );
}

export function Panel({ title, children, action, id, className }) {
  return (
    <section className={className ? `panel ${className}` : "panel"} id={id} tabIndex={id ? -1 : undefined}>
      {(title || action) && <div className="panel-heading">{title && <h2>{title}</h2>}{action}</div>}
      {children}
    </section>
  );
}

export function Modal({ title, description, children, onClose, className, busy = false, actions }) {
  const titleId = useId();
  const descriptionId = useId();
  return (
    <Dialog open className={className} aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      disableEscapeKeyDown={busy} onClose={busy ? undefined : onClose}>
      <div className="modal-title">
        <DialogTitle id={titleId} component="h2" sx={{ p: 0 }}>{title}</DialogTitle>
        {!actions && <Button type="button" variant="text" aria-label="Close dialog"
          disabled={busy} onClick={onClose}>Close</Button>}
      </div>
      <DialogContent className="modal-content">
        {description && <p id={descriptionId} className="modal-description">{description}</p>}
        {children}
      </DialogContent>
      {actions && <DialogActions className="modal-actions" disableSpacing>{actions}</DialogActions>}
    </Dialog>
  );
}

export function Confirm({ title, text, onConfirm, onClose, confirmLabel = "Confirm", color = "error" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal className="confirmation-dialog" title={title} description={text} onClose={onClose} busy={busy}
      actions={<>
        <Button type="button" autoFocus disabled={busy} onClick={onClose}>Cancel</Button>
        <Button type="button" variant="contained" color={color} loading={busy} onClick={confirm}>{confirmLabel}</Button>
      </>}>
      <ErrorBox error={error} />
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
