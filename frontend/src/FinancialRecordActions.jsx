import React, { useId, useState } from "react";
import { Button } from "@mui/material";
import { ErrorBox, Field, Modal } from "./components.jsx";

const currency = new Intl.NumberFormat("en-EG", { style: "currency", currency: "EGP" });

export function FinancialRecordActions({ record, onAction }) {
  const request = record.extraHoursRequest;
  const paid = record.status === "Paid";
  const requestCancelled = request?.requestStatus === "Cancelled";
  const chargeLabel = paid ? "Refund to wallet" : "Remove installment charge";
  const chargeAction = paid ? "refund" : "cancel-charge";

  if (!["Paid", "Deferred"].includes(record.status)) {
    return null;
  }

  if (!record.canCancelRequest && !record.canReverse) {
    return <p className="financial-action-unavailable">{record.reversalBlockedReason || "No actions available for this record."}</p>;
  }

  if (record.reversalRequired || (!record.canCancelRequest && !requestCancelled)) {
    return <div className="financial-record-actions financial-action-single">
      <Button type="button" variant="contained" color={paid ? "secondary" : "error"}
        onClick={() => onAction(chargeAction)}>{chargeLabel}</Button>
    </div>;
  }

  return <ol className="financial-record-actions financial-action-steps" aria-label="Cancellation steps">
    <li className={`financial-action-step ${requestCancelled ? "is-complete" : "is-current"}`}
      aria-current={!requestCancelled ? "step" : undefined}>
      <span className="financial-step-number" aria-hidden="true">{requestCancelled ? "✓" : "1"}</span>
      <span className="financial-step-label">{requestCancelled ? "Request cancelled" : "Cancel extra-hours request"}</span>
      {!requestCancelled && <Button type="button" variant="contained" color="error" onClick={() => onAction("cancel-request")}>Cancel request</Button>}
    </li>
    <li className={`financial-action-step ${requestCancelled ? "is-current" : "is-upcoming"}`}
      aria-current={requestCancelled ? "step" : undefined}>
      <span className="financial-step-number" aria-hidden="true">2</span>
      <span className="financial-step-label">{chargeLabel}</span>
      {requestCancelled && record.canReverse
        ? <Button type="button" variant="contained" color={paid ? "secondary" : "error"}
          onClick={() => onAction(chargeAction)}>{paid ? "Refund payment" : "Remove charge"}</Button>
        : <span className="financial-step-next">After step 1</span>}
    </li>
  </ol>;
}

export function FinancialRecordActionDialog({ action, record, onSubmit, onClose }) {
  const formId = useId();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const cancellingRequest = action === "cancel-request";
  const refund = action === "refund";
  const amount = currency.format(record.amount ?? 0);
  const title = cancellingRequest ? "Cancel extra-hours request" : refund ? "Refund payment to wallet" : "Remove installment charge";
  const description = cancellingRequest
    ? `Remove unprocessed extra-hours additions. ${record.status === "Paid" ? "Refund the payment in step 2." : "Remove the installment charge in step 2."}`
    : refund ? `Credit ${amount} to the student's wallet.${record.reversalRequired ? " Keep the approved request." : ""}`
      : `Remove ${amount} from the next installment.`;

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (!reason.trim()) {
      setError(new Error("Enter a reason before continuing."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(reason.trim());
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return <Modal className="financial-action-dialog" title={title} description={description} onClose={onClose} busy={busy}
    actions={<>
      <Button type="button" disabled={busy} onClick={onClose}>Go back</Button>
      <Button type="submit" form={formId} variant="contained" color={refund ? "secondary" : "error"} loading={busy}>
        {cancellingRequest ? "Cancel request" : refund ? `Refund ${amount}` : "Remove charge"}
      </Button>
    </>}>
    <form id={formId} onSubmit={submit}>
      <Field label={cancellingRequest ? "Reason for cancellation" : refund ? "Reason for refund" : "Reason for cancelling the charge"}
        hint="Required for the record history.">
        <textarea autoFocus required rows={3} maxLength={5000} value={reason} disabled={busy}
          onChange={event => { setReason(event.target.value); setError(null); }} />
      </Field>
      <ErrorBox error={error} />
    </form>
  </Modal>;
}
