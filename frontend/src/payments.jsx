import React, { useEffect, useRef, useState } from "react";
import { saveBlob } from "./api.js";
import {
  Badge, DetailScreen, Empty, ErrorBox, Loading, Modal, Notice, Panel, Select, Table,
  date, pretty, useDetailSelection, useResource,
} from "./components.jsx";

// Requirements 90-94 and 97: settling coordinator-approved extra-hours requests.
const root = "/payments";
export const egp = (value) =>
  new Intl.NumberFormat("en-EG", { style: "currency", currency: "EGP" }).format(value || 0);
const gatewayName = (provider) => (provider === "stripe" ? "Stripe (test mode)" : "Sandbox gateway");
const recordStatuses = ["Pending", "Paid", "Deferred", "Failed", "Cancelled", "Refunded"];

/**
 * Opens the hosted payment page in a separate window so the portal session is kept.
 * The window is opened synchronously (before the API call) to avoid popup blockers.
 */
function useGatewayWindow(onFinished) {
  const watcher = useRef(null);
  const finished = useRef(onFinished);
  finished.current = onFinished;
  useEffect(() => {
    const listener = (event) => {
      if (event.data?.type === "matrix-payment") finished.current?.();
    };
    window.addEventListener("message", listener);
    return () => {
      window.removeEventListener("message", listener);
      clearInterval(watcher.current);
    };
  }, []);
  const prepare = () => {
    const popup = window.open("", "matrix-payment", "width=520,height=760");
    if (popup) {
      popup.document.title = "Opening payment gateway…";
      popup.document.body.innerHTML = "<p style=\"font-family:system-ui;padding:24px\">Opening the payment gateway…</p>";
    }
    return popup;
  };
  const navigate = (popup, url) => {
    if (!popup || popup.closed) return false;
    popup.location.href = url;
    clearInterval(watcher.current);
    watcher.current = setInterval(() => {
      if (popup.closed) {
        clearInterval(watcher.current);
        finished.current?.();
      }
    }, 1000);
    return true;
  };
  return { prepare, navigate };
}

export function SettlementPanel({ ctx, requestId, onChanged }) {
  const resource = useResource(
    (signal) => ctx.api(`${root}/extra-hours/${requestId}`, { signal }),
    [ctx.api, requestId],
  );
  const [option, setOption] = useState("");
  const [method, setMethod] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [blockedUrl, setBlockedUrl] = useState("");
  const [documentId, setDocumentId] = useState("");
  const data = resource.data;
  const request = data?.request;
  const actions = data?.actions || {};
  const records = data?.records || [];
  const pending = records.find((r) => r.status === "Pending");
  const latestFailure = records.find((r) => ["Failed", "Cancelled"].includes(r.status));
  const settledRecord = records.find((r) => ["Paid", "Deferred", "Refunded"].includes(r.status));
  const insufficient = Number(data?.walletBalance || 0) < Number(request?.totalCost || 0);

  useEffect(() => {
    if (!request) return;
    setOption(request.settlementOption === "None" ? "" : request.settlementOption);
    setUnderstood(false);
  }, [request?._id, request?.settlementOption, request?.settlementStatus]);
  useEffect(() => {
    if (method === "wallet" && insufficient) setMethod("");
  }, [insufficient, method]);
  useEffect(() => {
    if (actions.canRetry) setMethod((current) => current || "gateway");
  }, [actions.canRetry]);

  const refresh = () => {
    resource.reload();
    onChanged?.();
  };
  const gateway = useGatewayWindow(async () => {
    if (pending?._id) {
      try {
        await ctx.api(`${root}/records/${pending._id}/verify`, { method: "POST" });
      } catch {
        /* The reload below shows the latest status either way. */
      }
    }
    refresh();
  });

  async function run(work, success) {
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      ctx.notify(result?.message || success);
      refresh();
      return result;
    } catch (failure) {
      setError(failure);
      resource.reload();
      return null;
    } finally {
      setBusy(false);
    }
  }

  const saveChoice = () =>
    run(
      () => ctx.api(`${root}/extra-hours/${requestId}/choice`, { method: "PATCH", body: { settlementOption: option } }),
      "Settlement choice saved.",
    );

  async function startGateway(retry) {
    const popup = gateway.prepare();
    setBlockedUrl("");
    const result = await run(
      () => ctx.api(`${root}/extra-hours/${requestId}/gateway${retry ? "/retry" : ""}`, { method: "POST" }),
      "Complete the payment in the gateway window.",
    );
    if (!result?.checkoutUrl) {
      popup?.close();
      return;
    }
    if (!gateway.navigate(popup, result.checkoutUrl)) setBlockedUrl(result.checkoutUrl);
  }

  function resume() {
    const popup = gateway.prepare();
    if (!gateway.navigate(popup, pending.gatewayCheckoutUrl)) setBlockedUrl(pending.gatewayCheckoutUrl);
  }

  if (ctx.demo) return <Notice>Sign in to pay or defer an approved extra-hours request.</Notice>;
  if (resource.loading && !data) return <Loading />;
  if (resource.error && !data) return <ErrorBox error={resource.error} retry={resource.reload} />;
  if (!request) return null;

  const optionCards = [
    {
      value: "Pay Now",
      title: "Pay now",
      text: "Pay the full amount now from your wallet or through the payment gateway. Your extra hours activate once the payment succeeds.",
    },
    {
      value: "Next Installment",
      title: "Add to my next installment",
      text: `Add ${egp(request.totalCost)} to your ${data.nextInstallment}. Nothing is charged now and your extra hours activate once you confirm.`,
    },
  ];

  return (
    <Panel title="Settle this request" id="settlement">
      <div className="settlement-summary">
        <div><small>Amount</small><b>{egp(request.totalCost)}</b></div>
        <div><small>Extra hours</small><b>{request.requestedHours}</b></div>
        <div><small>Settlement status</small><b><Badge>{request.settlementStatus}</Badge></b></div>
        <div><small>Wallet balance</small><b>{egp(data.walletBalance)}</b></div>
      </div>
      <ErrorBox error={error} />
      {blockedUrl && (
        <Notice kind="warning">
          Your browser blocked the payment window.{" "}
          <a href={blockedUrl} target="_blank" rel="noopener noreferrer">Open the payment page</a>, then return here.
        </Notice>
      )}

      {settledRecord && (
        <Notice kind="success" action={settledRecord.documentType && (
          <button type="button" onClick={() => setDocumentId(settledRecord._id)}>
            {settledRecord.documentType === "receipt" ? "View receipt" : "View confirmation"}
          </button>
        )}>
          {settledRecord.status === "Deferred"
            ? `Added to your ${settledRecord.installment} (reference ${settledRecord.deferredChargeReference}). Your approved extra hours are active.`
            : settledRecord.status === "Refunded"
              ? "This payment was refunded to your wallet."
              : `Paid by ${settledRecord.method.toLowerCase()} (reference ${settledRecord.transactionReference}). Your approved extra hours are active.`}
        </Notice>
      )}

      {pending && (
        <Notice kind="warning">
          <strong>A gateway payment is in progress (attempt {pending.attempt}).</strong> Finish it in the payment window, or
          cancel it to choose another option. Nothing is charged until the gateway confirms the payment.
          <div className="inline-actions settlement-inline">
            {pending.gatewayCheckoutUrl && <button type="button" className="primary" disabled={busy} onClick={resume}>Resume payment</button>}
            <button type="button" disabled={busy} onClick={() => run(() => ctx.api(`${root}/records/${pending._id}/verify`, { method: "POST" }), "Payment status updated.")}>Check status</button>
            <button type="button" disabled={busy} onClick={() => setConfirm({
              title: "Cancel this payment attempt?",
              text: "The open payment page will be closed. Nothing has been charged. You can retry or choose another option afterwards.",
              action: () => run(() => ctx.api(`${root}/records/${pending._id}/cancel`, { method: "POST" }), "Payment attempt cancelled."),
            })}>Cancel attempt</button>
          </div>
        </Notice>
      )}

      {actions.canRetry && latestFailure && (
        <Notice kind="error">
          Your last gateway payment {latestFailure.status === "Cancelled" ? "was cancelled" : "failed"}: {latestFailure.failureReason || "the payment did not go through"}. No
          amount was charged. Retry the gateway payment below, or choose another option.
        </Notice>
      )}

      {actions.canChoose && (
        <>
          <h3 className="settlement-step">1. Choose how to settle</h3>
          <fieldset className="settlement-options" disabled={busy}>
            <legend className="sr-only">Settlement option</legend>
            {optionCards.map((card) => (
              <label key={card.value} className={`settlement-option${option === card.value ? " selected" : ""}`}>
                <input type="radio" name={`settlement-${requestId}`} value={card.value} checked={option === card.value}
                  onChange={() => setOption(card.value)} />
                <span><b>{card.title}</b><small>{card.text}</small></span>
              </label>
            ))}
          </fieldset>
          {option && option !== request.settlementOption && (
            <div className="form-actions">
              <button type="button" className="primary" disabled={busy} onClick={saveChoice}>
                {busy ? "Saving…" : "Continue"}
              </button>
            </div>
          )}
          {request.settlementStatus === "Awaiting Payment Choice" && !option && (
            <p className="muted-text">This request stays “Awaiting Payment Choice” until you confirm one option.</p>
          )}
        </>
      )}

      {actions.canPayNow && option === request.settlementOption && (
        <>
          <h3 className="settlement-step">2. Choose how to pay</h3>
          <fieldset className="settlement-options" disabled={busy}>
            <legend className="sr-only">Payment method</legend>
            <label className={`settlement-option${method === "wallet" ? " selected" : ""}${insufficient ? " disabled" : ""}`}>
              <input type="radio" name={`method-${requestId}`} value="wallet" checked={method === "wallet"} disabled={insufficient}
                onChange={() => setMethod("wallet")} />
              <span>
                <b>Wallet</b>
                <small>
                  Balance {egp(data.walletBalance)}.{" "}
                  {insufficient ? "Not enough for this payment; split payments are not supported." : "The full amount is deducted immediately."}
                </small>
              </span>
            </label>
            <label className={`settlement-option${method === "gateway" ? " selected" : ""}`}>
              <input type="radio" name={`method-${requestId}`} value="gateway" checked={method === "gateway"}
                onChange={() => setMethod("gateway")} />
              <span>
                <b>Payment gateway</b>
                <small>{gatewayName(data.gatewayProvider)}. You enter your payment details on the gateway's secure page; this portal never sees or stores them.</small>
              </span>
            </label>
          </fieldset>
          <div className="form-actions">
            <button type="button" className="primary" disabled={busy || !method} onClick={() => method === "wallet"
              ? setConfirm({
                title: `Pay ${egp(request.totalCost)} from your wallet?`,
                text: `Your wallet balance will go from ${egp(data.walletBalance)} to ${egp(Number(data.walletBalance) - Number(request.totalCost))}. Your approved extra hours activate immediately.`,
                action: () => run(() => ctx.api(`${root}/extra-hours/${requestId}/wallet`, { method: "POST" }), "Payment completed."),
              })
              : startGateway(actions.canRetry)}>
              {busy ? "Processing…" : method === "gateway" && actions.canRetry ? `Retry payment · ${egp(request.totalCost)}` : `Pay ${egp(request.totalCost)}`}
            </button>
          </div>
        </>
      )}

      {actions.canDefer && option === request.settlementOption && (
        <>
          <h3 className="settlement-step">2. Confirm the deferral</h3>
          <label className="checkbox">
            <input type="checkbox" checked={understood} disabled={busy} onChange={(e) => setUnderstood(e.target.checked)} />
            I confirm that {egp(request.totalCost)} will be added to my {data.nextInstallment}. It will not be charged to my wallet or card now.
          </label>
          <div className="form-actions">
            <button type="button" className="primary" disabled={busy || !understood}
              onClick={() => run(() => ctx.api(`${root}/extra-hours/${requestId}/defer`, { method: "POST", body: { confirm: true } }), "Deferral confirmed.")}>
              {busy ? "Confirming…" : "Confirm deferral"}
            </button>
          </div>
        </>
      )}

      {!actions.canChoose && !pending && !settledRecord && !actions.canRetry && actions.reason && (
        <Notice>{actions.reason}</Notice>
      )}

      {records.length > 0 && (
        <>
          <h3>Payment attempts</h3>
          <Table rows={records} label="Payment attempts for this request" columns={recordColumns(setDocumentId)} />
        </>
      )}
      {confirm && (
        <ConfirmAction {...confirm} onClose={() => setConfirm(null)} />
      )}
      {documentId && (
        <Modal title="Payment document" wide onClose={() => setDocumentId("")}>
          <PaymentDocument ctx={ctx} recordId={documentId} />
        </Modal>
      )}
    </Panel>
  );
}

function ConfirmAction({ title, text, action, onClose }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <p>{text}</p>
      <div className="form-actions">
        <button type="button" autoFocus disabled={busy} onClick={onClose}>Go back</button>
        <button type="button" className="primary" disabled={busy} onClick={async () => {
          setBusy(true);
          await action();
          setBusy(false);
          onClose();
        }}>{busy ? "Working…" : "Confirm"}</button>
      </div>
    </Modal>
  );
}

function recordColumns(open) {
  return [
    { label: "Option", render: (r) => r.settlementOptionLabel },
    { label: "Method", render: (r) => r.method + (r.gatewayProvider ? ` · ${gatewayName(r.gatewayProvider)}` : "") },
    { label: "Amount", render: (r) => egp(r.amount) },
    { label: "Status", render: (r) => <><Badge>{r.status}</Badge>{r.failureReason && <small className="cell-note">{r.failureReason}</small>}</> },
    { label: "Reference", render: (r) => r.transactionReference || r.deferredChargeReference || "—" },
    { label: "Date", render: (r) => date(r.paidAt || r.confirmedAt || r.failedAt || r.cancelledAt || r.createdAt) },
    { label: "Document", render: (r) => r.documentType
      ? <button type="button" onClick={() => open(r._id)}>{r.documentType === "receipt" ? "Receipt" : "Confirmation"}</button>
      : "—" },
  ];
}

// Requirement 94: paid receipt or deferred-payment confirmation, viewable and downloadable.
export function PaymentDocument({ ctx, recordId }) {
  const resource = useResource(
    (signal) => ctx.api(`${root}/records/${recordId}/document`, { signal }),
    [ctx.api, recordId],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const doc = resource.data?.document;
  async function download() {
    setBusy(true);
    setError(null);
    try {
      const blob = await ctx.api(`${root}/records/${recordId}/document?format=pdf`, { binary: true });
      saveBlob(blob, `${doc.type === "receipt" ? "payment-receipt" : "deferred-payment-confirmation"}-${recordId}.pdf`);
      ctx.notify("Document downloaded.");
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  if (resource.loading) return <Loading />;
  if (resource.error) return <ErrorBox error={resource.error} retry={resource.reload} />;
  if (!doc) return null;
  const receipt = doc.type === "receipt";
  const fields = receipt
    ? [
      ["Amount paid", egp(doc.amountPaid)],
      ["Payment method", doc.paymentMethod + (doc.gatewayProvider ? ` · ${doc.gatewayProvider}` : "")],
      ["Transaction reference", doc.transactionReference],
      ["Paid on", date(doc.paidAt)],
      ["Status", doc.status],
      ...(doc.refundedAt ? [["Refunded on", date(doc.refundedAt)]] : []),
    ]
    : [
      ["Related installment", doc.installment],
      ["Amount due", egp(doc.amountDue)],
      ["Deferred-charge reference", doc.deferredChargeReference],
      ["Confirmation date", date(doc.confirmedAt)],
      ["Status", doc.status],
    ];
  return (
    <div className="payment-document">
      <div className={`payment-document-head ${receipt ? "paid" : "deferred"}`}>
        <h3>{doc.title}</h3>
        <span>{doc.label}</span>
      </div>
      {doc.notice && <Notice kind="warning">{doc.notice}</Notice>}
      <div className="detail-grid">
        <div><small>Student</small><b>{doc.student.fullName} · {doc.student.studentId}</b></div>
        <div><small>Term</small><b>{doc.request.term || "—"}</b></div>
        <div><small>Document number</small><b>{doc.recordId}</b></div>
        {fields.map(([label, value]) => <div key={label}><small>{label}</small><b>{value || "—"}</b></div>)}
      </div>
      <Table rows={doc.request.courses} rowKey="code" label="Courses covered" columns={[
        { label: "Course", render: (c) => `${c.code} · ${c.name}` },
        { label: "Category", render: (c) => pretty(c.courseCategory) },
        { label: "Hours", key: "hours" },
        { label: "Price per hour", render: (c) => egp(c.pricePerHour) },
        { label: "Subtotal", render: (c) => egp(c.subtotal) },
      ]} />
      <ErrorBox error={error} />
      <div className="form-actions">
        <button type="button" onClick={() => window.print()}>Print</button>
        <button type="button" className="primary" disabled={busy} onClick={download}>{busy ? "Preparing…" : "Download PDF"}</button>
      </div>
    </div>
  );
}

// Requirement 97: the student's extra-hours payment and deferred-charge history.
export function PaymentHistory({ ctx }) {
  const [status, setStatus] = useState("");
  const [option, setOption] = useState("");
  const [selected, setSelected] = useDetailSelection("");
  const query = new URLSearchParams(Object.entries({ status, settlementOption: option }).filter(([, v]) => v)).toString();
  const resource = useResource(
    (signal) => ctx.demo ? Promise.resolve({ records: [] }) : ctx.api(`${root}/extra-hours/history${query ? `?${query}` : ""}`, { signal }),
    [ctx.api, ctx.demo, query],
  );
  const records = resource.data?.records || [];
  const current = records.find((r) => r._id === selected);
  return (
    <>
      <div hidden={Boolean(selected)}>
        <Panel title="Payment and deferred-charge history" action={<button type="button" disabled={resource.loading} onClick={resource.reload}>Refresh</button>}>
          {ctx.demo && <Notice>Sign in to see your payment history.</Notice>}
          <div className="form-grid">
            <Select label="Settlement option" empty="All options" value={option} onChange={setOption}
              options={[{ value: "wallet", label: "Pay now · Wallet" }, { value: "gateway", label: "Pay now · Payment gateway" }, { value: "deferred", label: "Next installment" }]} />
            <Select label="Status" empty="All statuses" value={status} onChange={setStatus} options={recordStatuses} />
          </div>
          <ErrorBox error={resource.error} retry={resource.reload} />
          {resource.loading ? <Loading /> : (
            <Table rows={records} label="Payment history" empty={status || option ? "No records match these filters." : "You have no extra-hours payments or deferred charges yet."} columns={[
              { label: "Request", render: (r) => <>{r.request?.term ? `${r.request.term.season} ${r.request.term.academicYear}` : "—"}<small className="cell-note">{(r.request?.courses || []).map((c) => c.code).join(", ")}</small></> },
              { label: "Settlement option", render: (r) => <>{r.settlementOptionLabel}<small className="cell-note">{r.method}</small></> },
              { label: "Amount", render: (r) => egp(r.amount) },
              { label: "Status", render: (r) => <Badge>{r.status}</Badge> },
              { label: "Reference", render: (r) => r.transactionReference || r.deferredChargeReference || "—", hideOnMobile: true },
              { label: "Date", render: (r) => date(r.paidAt || r.confirmedAt || r.failedAt || r.cancelledAt || r.createdAt) },
              { label: "Details", render: (r) => <button type="button" onClick={() => setSelected(r._id)}>Open</button> },
            ]} />
          )}
        </Panel>
      </div>
      {selected && (
        <DetailScreen title="Payment record" backLabel="Back to payment history" onBack={() => setSelected("")}>
          {current ? (
            current.documentType ? (
              <Panel title={current.documentType === "deferred-confirmation" ? "Deferred charge" : "Payment"}>
                <PaymentDocument ctx={ctx} recordId={current._id} />
              </Panel>
            ) : (
              <Panel title="Payment attempt">
                <div className="detail-grid">
                  <div><small>Settlement option</small><b>{current.settlementOptionLabel}</b></div>
                  <div><small>Method</small><b>{current.method}{current.gatewayProvider ? ` · ${gatewayName(current.gatewayProvider)}` : ""}</b></div>
                  <div><small>Status</small><b><Badge>{current.status}</Badge></b></div>
                  <div><small>Amount</small><b>{egp(current.amount)}</b></div>
                  <div><small>Attempt</small><b>{current.attempt}</b></div>
                  <div><small>Date</small><b>{date(current.failedAt || current.cancelledAt || current.createdAt)}</b></div>
                  {current.failureReason && <div><small>Reason</small><b>{current.failureReason}</b></div>}
                </div>
                <Notice>No receipt exists because this payment was not completed. No amount was charged. You can retry it from the extra-hours request.</Notice>
              </Panel>
            )
          ) : <Empty title="Record not found">Return to the history and refresh.</Empty>}
        </DetailScreen>
      )}
    </>
  );
}
