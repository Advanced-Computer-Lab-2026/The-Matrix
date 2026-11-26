import React, { useState } from "react";
import { Button } from "@mui/material";
import { saveBlob } from "./api.js";
import { Badge, ErrorBox, Field, FilterBar, Loading, Modal, Pagination, Panel, Select, Table, idOf, useResource } from "./components.jsx";
import { FinancialRecordActions, FinancialRecordActionDialog } from "./FinancialRecordActions.jsx";

const root = "/payments/financial-records";
const pageSize = 10;
const emptyFilters = { search: "", status: "", settlementOption: "", startDate: "", endDate: "" };
const methods = { wallet: "Wallet", gateway: "Gateway", deferred: "Deferred" };
const statuses = ["Pending", "Paid", "Deferred", "Failed", "Cancelled", "Refunded"];
const currency = new Intl.NumberFormat("en-EG", { style: "currency", currency: "EGP" });
const formatter = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo"
});
const formatDate = value => value ? formatter.format(new Date(value)) : "—";
const formatAmount = value => currency.format(value ?? 0);

export function FinancialRecordsManagement({ ctx }) {
  const [filters, setFilters] = useState(emptyFilters);
  const [selected, setSelected] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [page, setPage] = useState(1);

  const query = new URLSearchParams(Object.entries({ ...filters, search: filters.search.trim() }).filter(([, value]) => value));
  const listQuery = new URLSearchParams(query);
  listQuery.set("page", page);
  listQuery.set("limit", pageSize);
  const invalidRange = filters.startDate && filters.endDate && filters.startDate > filters.endDate;
  const list = useResource(signal => invalidRange ? null : ctx.api(`${root}?${listQuery}`, { signal }), [String(listQuery)]);
  const change = (key, value) => {
    setFilters(current => ({ ...current, [key]: value }));
    setPage(1);
  };

  async function exportRecords() {
    setExporting(true);
    try {
      const blob = await ctx.api(`${root}/export?${query}`, { binary: true });
      saveBlob(blob, "financial-records-export.csv");
      ctx.notify("Financial records exported.");
    } catch (error) {
      ctx.notify(error.message || "Could not export financial records.", "error");
    } finally {
      setExporting(false);
    }
  }

  return (
    <Panel action={<Button className="csv-export-button" variant="contained" size="large"
      startIcon={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M12 3v12m-5-5 5 5 5-5M5 16v5h14v-5" />
      </svg>} disabled={Boolean(invalidRange) || Boolean(list.error)}
      loading={exporting} onClick={exportRecords}>Export CSV</Button>}>
      <FilterBar label="Financial record filters" activeCount={Object.values(filters).filter(Boolean).length}
        moreCount={[filters.settlementOption, filters.startDate, filters.endDate].filter(Boolean).length}
        onClear={() => { setFilters(emptyFilters); setPage(1); }}
        more={<>
          <Select label="Settlement option" empty="All options" value={filters.settlementOption}
            onChange={value => change("settlementOption", value)}
            options={Object.entries(methods).map(([value, label]) => ({ value, label }))} />
          <Field label="From date (Cairo)"><input type="date" value={filters.startDate}
            onChange={event => change("startDate", event.target.value)} /></Field>
          <Field label="Through date (Cairo)"><input type="date" value={filters.endDate}
            onChange={event => change("endDate", event.target.value)} /></Field>
        </>}>
        <Field label="Search student ID, request ID or reference">
          <input type="search" value={filters.search} maxLength={200} onChange={event => change("search", event.target.value)} />
        </Field>
        <Select label="Status" empty="All statuses" value={filters.status} options={statuses}
          onChange={value => change("status", value)} />
      </FilterBar>
      {invalidRange ? <ErrorBox error={new Error("The start date must be on or before the end date.")} /> :
        list.error ? <ErrorBox error={list.error} /> :
        list.loading ? <Loading /> : <>
          <Table paginate={false} onOpenRow={row => setSelected(row.id)} rows={list.data?.records || []}
            label="Financial records" empty="No financial records found." columns={[
              { label: "Student", render: row => <>{row.student?.studentId || "—"}<small>{row.student?.user?.fullName}</small></> },
              { label: "Request ID", render: row => idOf(row.request) || "—" },
              { label: "Amount", render: row => formatAmount(row.amount) },
              { label: "Settlement", render: row => methods[row.settlementOption] || "—" },
              { label: "Status", render: row => <Badge>{row.status}</Badge> },
              { label: "Reference", render: row => row.transactionRef || row.deferredChargeRef || "—" },
              { label: "Date", render: row => formatDate(row.date) },
            ]} />
          <Pagination page={page} total={list.data?.total || 0} pageSize={pageSize} onPageChange={setPage}
            noun="financial records" />
        </>}
      {selected && <FinancialRecordDetails key={selected} ctx={ctx} recordId={selected}
        onClose={() => setSelected(null)} onUpdated={list.reload} />}
    </Panel>
  );
}

function FinancialRecordDetails({ ctx, recordId, onClose, onUpdated }) {
  const detail = useResource(signal => ctx.api(`${root}/${recordId}`, { signal }), [recordId]);
  const [selectedAction, setSelectedAction] = useState(null);
  const record = detail.data?.record;
  const request = record?.extraHoursRequest;

  async function submit(action, reason) {
    const operation = action === "cancel-request" ? "cancel-request" : "reverse";
    await ctx.api(`${root}/${recordId}/${operation}`, { method: "POST", body: { reason } });
    setSelectedAction(null);
    detail.reload();
    onUpdated();
    ctx.notify(action === "cancel-request"
      ? `Extra-hours request cancelled. ${record.status === "Paid" ? "You can now refund the payment to the student's wallet." : "You can now cancel the deferred charge."}`
      : action === "refund" ? "Payment refunded to the student's wallet." : "Deferred charge cancelled and removed from the next installment.");
  }

  return <>
    <Modal title="Financial record details" onClose={onClose}>
      {detail.error ? <ErrorBox error={detail.error} /> : detail.loading ? <Loading /> : record && <>
        <div className="financial-record-summary">
          <div>
            <span>Student</span>
            <h3>{record.student?.user?.fullName || "Student unavailable"}</h3>
            <p>{record.student?.studentId || "Student ID unavailable"}{request?.term && ` · ${request.term.season} ${request.term.academicYear}`}</p>
          </div>
          <div className="financial-record-summary-payment">
            <Badge>{record.status}</Badge>
            <strong>{formatAmount(record.amount)}</strong>
            <span>{methods[record.settlementOption] || record.settlementOption}</span>
          </div>
        </div>
        <FinancialRecordActions record={record} onAction={setSelectedAction} />
        <details className="financial-record-disclosure">
          <summary>View full record details</summary>
        <dl className="extra-hours-record-fields">
          <div><dt>Student</dt><dd>{record.student?.user?.fullName || "—"}<small>{record.student?.studentId}</small></dd></div>
          <div><dt>Request ID</dt><dd>{idOf(request) || record.requestId || "—"}</dd></div>
          <div><dt>Request status</dt><dd>{request?.requestStatus || "—"}</dd></div>
          <div><dt>Academic term</dt><dd>{request?.term ? `${request.term.season} ${request.term.academicYear}` : "—"}</dd></div>
          <div><dt>Requested hours</dt><dd>{request?.requestedHours ?? "—"}</dd></div>
          <div><dt>Amount</dt><dd>{formatAmount(record.amount)}</dd></div>
          <div><dt>Status</dt><dd><Badge>{record.status}</Badge></dd></div>
          <div><dt>Settlement option</dt><dd>{methods[record.settlementOption] || "—"}</dd></div>
          <div><dt>Reference</dt><dd>{record.transactionReference || record.deferredChargeReference || "—"}</dd></div>
          <div><dt>Recorded (Cairo)</dt><dd>{formatDate(record.createdAt)}</dd></div>
          {record.paidAt && <div><dt>Paid (Cairo)</dt><dd>{formatDate(record.paidAt)}</dd></div>}
          {record.confirmedAt && <div><dt>Confirmed (Cairo)</dt><dd>{formatDate(record.confirmedAt)}</dd></div>}
          {record.installment && <div><dt>Installment</dt><dd>{record.installment}</dd></div>}
        </dl>
        {request?.courses?.length > 0 && <Table label="Requested courses" rows={request.courses} columns={[
          { label: "Course", render: item => item.course?.code || "—" },
          { label: "Hours", key: "hours" }
        ]} />}
        </details>
        {!!record.reversalHistory?.length && <Panel title="Reversal history">
          <Table label="Reversal history" rows={record.reversalHistory} columns={[
            { label: "Action", render: item => item.type === "refund" ? "Refund" : "Deferred cancellation" },
            { label: "Amount", render: item => formatAmount(item.amount) },
            { label: "Reason", key: "reason" },
            { label: "By", render: item => item.performedBy?.fullName || idOf(item.performedBy) || "—" },
            { label: "Date", render: item => formatDate(item.createdAt) }
          ]} />
        </Panel>}
      </>}
    </Modal>
    {selectedAction && record && <FinancialRecordActionDialog key={selectedAction} action={selectedAction} record={record}
      onSubmit={reason => submit(selectedAction, reason)} onClose={() => setSelectedAction(null)} />}
  </>;
}
