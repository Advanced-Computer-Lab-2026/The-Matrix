import { Button } from "@mui/material";
import React, { useState } from "react";
import { saveBlob } from "./api.js";
import { FilterBar, Badge, ErrorBox, Field, Loading, Notice, Pagination, Panel, Select, Table, date, pretty, useResource } from "./components.jsx";

const root = "/schedule-activities";
const emptyFilters = { search: "", action: "", from: "", to: "" };

export function ScheduleActivityHistory({ ctx, student }) {
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(null);
  const params = Object.entries({ ...filters, ...(student ? { student: student.studentId } : {}) }).filter(([, v]) => v);
  const filterQuery = new URLSearchParams(params).toString();
  const listQuery = new URLSearchParams([...params, ["page", page]]).toString();
  const list = useResource(signal => ctx.demo
    ? Promise.resolve({ activities: [], total: 0, pageSize: 10 })
    : ctx.api(`${root}?${listQuery}`, { signal }), [ctx.api, ctx.demo, listQuery]);
  const change = (key, value) => { setFilters(current => ({ ...current, [key]: value })); setPage(1); setExportError(null); };
  const filtered = Object.values(filters).some(Boolean);
  const total = list.data?.total || 0;
  const pageSize = list.data?.pageSize || 10;

  async function exportCsv() {
    setExporting(true); setExportError(null);
    try {
      const blob = await ctx.api(`${root}/export?${filterQuery}`, { binary: true });
      const stamp = new Date().toISOString().slice(0, 10);
      saveBlob(blob, `schedule-activity-${student ? student.studentId + "-" : ""}${stamp}.csv`);
      ctx.notify(`Exported ${total} history ${total === 1 ? "entry" : "entries"}.`);
    } catch (e) { setExportError(e); } finally { setExporting(false); }
  }

  return (
    <Panel className="schedule-activity-history" title={student ? "Schedule activity history" : "All advising students"}
      action={<Button className="csv-export-button" variant="contained" size="large"
        startIcon={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <path d="M12 3v12m-5-5 5 5 5-5M5 16v5h14v-5" />
        </svg>} disabled={exporting || list.loading || !total || ctx.demo} onClick={exportCsv}>
        {exporting ? "Exporting…" : `Export CSV (${total})`}
      </Button>}>
      {ctx.demo && <Notice>Sign in to view schedule activity.</Notice>}
      <FilterBar label="Schedule activity filters" activeCount={Object.values(filters).filter(Boolean).length}
        moreCount={[filters.from, filters.to].filter(Boolean).length}
        onClear={() => { setFilters(emptyFilters); setPage(1); setExportError(null); }}
        more={<>
          <Field label="From (UTC)"><input type="date" value={filters.from} max={filters.to || undefined} onChange={e => change("from", e.target.value)} /></Field>
          <Field label="Through (UTC)"><input type="date" value={filters.to} min={filters.from || undefined} onChange={e => change("to", e.target.value)} /></Field>
        </>}>
        <Field label={student ? "Search staff name or GUC email" : "Search student ID, staff name or GUC email"}>
          <input value={filters.search} maxLength={200} onChange={e => change("search", e.target.value)} />
        </Field>
        <Select label="Action type" empty="All actions" value={filters.action} onChange={v => change("action", v)} options={["Processed", "Reopened"]} />
      </FilterBar>
      <ErrorBox error={list.error || exportError} />
      {list.loading ? <Loading /> : <Table paginate={false} label="Schedule activity history" rows={list.data?.activities || []}
        empty={filtered ? "No history entries match these filters." : "No schedules have been processed or reopened yet."}
        columns={[
          { label: "Student ID", render: a => <>{a.studentId || "Unavailable"}<small>{a.studentName}</small></> },
          { label: "Action", render: a => <Badge>{a.action}</Badge> },
          { label: "Schedule version", render: a => <>v{a.scheduleVersion}<small>{a.term}</small></> },
          { label: "Staff member", render: a => <>{a.staffName}<small>{a.staffEmail}</small></> },
          { label: "Role", render: a => pretty(a.staffRole) },
          { label: "Date and time", render: a => date(a.performedAt) },
          { label: "Reopening reason", render: a => a.reopeningReason || "—" },
        ]} />}
      {!list.error && <Pagination page={page} total={total} pageSize={pageSize}
        onPageChange={setPage} loading={list.loading} noun="entries" />}
    </Panel>
  );
}
