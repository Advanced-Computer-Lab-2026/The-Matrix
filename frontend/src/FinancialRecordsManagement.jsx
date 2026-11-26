import React, { useState } from "react";
import { saveBlob } from "./api.js";
import { Badge, ErrorBox, Field, FilterBar, Loading, Modal, Notice, Pagination, Panel, Select, Table, date } from "./components.jsx";

const root = "/payments";
const egp = (value) => new Intl.NumberFormat("en-EG", { style: "currency", currency: "EGP" }).format(value || 0);

export function FinancialRecordsManagement({ ctx }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [settlementOption, setSettlementOption] = useState("");
  const [selectedRecordId, setSelectedRecordId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const pageSize = 10;
  const changeFilter = (setter, value) => { setter(value); setPage(1); };

  const queryParams = new URLSearchParams(
    Object.entries({ search, status, settlementOption }).filter(([, v]) => v)
  ).toString();

  const [recordsData, setRecordsData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchRecords = async (signal) => {
    setLoading(true);
    try {
      const res = await ctx.api(`${root}/financial-records?${queryParams ? `${queryParams}&` : ""}page=${page}&limit=${pageSize}`, { signal });
      if (signal?.aborted) return;
      setRecordsData(res.records || []);
      setTotal(res.total || 0);
      setError(null);
    } catch (err) {
      if (!signal?.aborted) setError(err);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  React.useEffect(() => {
    const controller = new AbortController();
    fetchRecords(controller.signal);
    return () => controller.abort();
  }, [queryParams, page]);

  const handleExport = async () => {
    try {
      const blob = await ctx.api(`${root}/financial-records/export${queryParams ? `?${queryParams}` : ""}`, { binary: true });
      saveBlob(blob, "financial-records-export.csv");
      ctx.notify("Financial records exported successfully.");
    } catch (err) {
      ctx.notify("Failed to export financial records.", "error");
    }
  };

  return (
    <Panel title="Extra-Hours Financial Records" action={<button type="button" onClick={handleExport}>Export CSV</button>}>
      <FilterBar label="Financial record filters" activeCount={[search, status, settlementOption].filter(Boolean).length}
        moreCount={Number(Boolean(settlementOption))}
        onClear={() => { setSearch(""); setStatus(""); setSettlementOption(""); setPage(1); }}
        more={<Select label="Settlement option" empty="All options" value={settlementOption} onChange={value => changeFilter(setSettlementOption, value)}
          options={[{ value: "wallet", label: "Wallet" }, { value: "gateway", label: "Gateway" }, { value: "deferred", label: "Deferred" }]} />}>
        <Field label="Search student ID, request ID or reference">
          <input type="search" value={search} onChange={(e) => changeFilter(setSearch, e.target.value)} placeholder="Search records..." />
        </Field>
        <Select label="Status" empty="All statuses" value={status} onChange={value => changeFilter(setStatus, value)}
          options={["Pending", "Paid", "Deferred", "Failed", "Cancelled", "Refunded"]} />
      </FilterBar>

      <ErrorBox error={error} />
      {loading ? <Loading /> : (
        <Table paginate={false} onOpenRow={row => setSelectedRecordId(row.id)} rows={recordsData} label="Financial Records" empty="No financial records found." columns={[
          { label: "Student ID", render: (r) => r.student?.studentId || "—" },
          { label: "Student Name", render: (r) => r.student?.user?.fullName || "—" },
          { label: "Amount", render: (r) => egp(r.amount) },
          { label: "Option", render: (r) => r.settlementOption },
          { label: "Status", render: (r) => <Badge>{r.status}</Badge> },
          { label: "Reference", render: (r) => r.transactionRef || r.deferredChargeRef || "—" },
          { label: "Date", render: (r) => date(r.date) },
          { label: "Actions", render: (r) => <button type="button" onClick={() => setSelectedRecordId(r.id)}>Details / Reverse</button> }
        ]} />
      )}

      {!error && <Pagination page={page} total={total} pageSize={pageSize} onPageChange={setPage}
        loading={loading} noun="financial records" />}

      {selectedRecordId && (
        <Modal title="Financial Record Details" onClose={() => setSelectedRecordId(null)}>
          <FinancialRecordDetails ctx={ctx} recordId={selectedRecordId} onUpdated={() => { setSelectedRecordId(null); fetchRecords(); }} />
        </Modal>
      )}
    </Panel>
  );
}

function FinancialRecordDetails({ ctx, recordId, onUpdated }) {
  const [record, setRecord] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  React.useEffect(() => {
    ctx.api(`${root}/financial-records/${recordId}`).then(res => setRecord(res.record)).catch(setError);
  }, [recordId]);

  const handleReverse = async () => {
    if (!window.confirm("Are you sure you want to refund/cancel this record and revoke related extra hours?")) return;
    setBusy(true);
    setError(null);
    try {
      await ctx.api(`${root}/financial-records/${recordId}/reverse`, { method: "POST", body: { reason } });
      ctx.notify("Financial record reversed successfully.");
      onUpdated?.();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (!record) return <Loading />;

  const canReverse = ["Paid", "Deferred"].includes(record.status);

  return (
    <div>
      <ErrorBox error={error} />
      <div className="detail-grid">
        <div><small>Student</small><b>{record.student?.user?.fullName} ({record.student?.studentId})</b></div>
        <div><small>Amount</small><b>{egp(record.amount)}</b></div>
        <div><small>Status</small><b><Badge>{record.status}</Badge></b></div>
        <div><small>Settlement Option</small><b>{record.settlementOption}</b></div>
        <div><small>Reference</small><b>{record.transactionReference || record.deferredChargeReference || "—"}</b></div>
      </div>

      {canReverse && (
        <div style={{ marginTop: "20px" }}>
          <h4>Administrative Reversal (Refund / Cancel)</h4>
          <p className="muted-text">Refunding a paid charge returns funds to the student wallet. Cancelling a deferred charge removes it from the next installment.</p>
          <div className="form-group">
            <label>Reason for reversal</label>
            <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Enter reason..." />
          </div>
          <div className="form-actions">
            <button type="button" className="primary" disabled={busy} onClick={handleReverse}>
              {busy ? "Processing..." : record.status === "Paid" ? "Refund to Wallet & Revoke Hours" : "Cancel Deferred Charge & Revoke Hours"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
