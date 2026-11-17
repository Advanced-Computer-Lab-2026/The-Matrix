export const paymentPlanLabel = option => ({
  "Pay Now": "Immediate payment",
  "Next Installment": "Next university installment",
  None: "Not chosen",
}[option] || "Not chosen");

export function extraHoursPaymentState(request, role = "advisor") {
  const student = role === "advising_student";
  const status = request.settlementStatus;
  if (status === "Paid") return { label: "Paid", caption: "No payment due", message: "Payment complete. No further payment is required for this request.", kind: "success", needsAction: false };
  if (status === "Deferred to Next Installment") return { label: "Deferred", caption: "Due with next installment", message: "The amount has been added to the next university installment. No payment is required now; it remains due with that installment.", kind: "info", needsAction: false };
  if (status === "Refunded") return { label: "Refunded", caption: "Returned to wallet", message: "The payment has been refunded to the student's wallet.", kind: "info", needsAction: false };
  if (request.requestStatus === "Rejected" || request.requestStatus === "Withdrawn") return { label: "Not payable", caption: request.requestStatus === "Rejected" ? "Request rejected" : "Request withdrawn", message: "This request does not require payment.", kind: "info", needsAction: false };
  if (request.requestStatus !== "Approved") return { label: "Not due yet", caption: "Awaiting approval", message: "The coordinator must approve the request before the student can choose a payment option.", kind: "info", needsAction: false };
  if (status === "Cancelled" && request.settlementOption === "Next Installment") return { label: "Deferred charge cancelled", caption: "No installment charge", message: "The deferred charge has been cancelled and removed from the next installment.", kind: "info", needsAction: false };
  if (status === "Failed" || status === "Cancelled") return { label: status === "Failed" ? "Payment failed" : "Payment cancelled", caption: "Payment incomplete", message: student ? "Your payment did not complete. Review the payment options below." : "The student's payment did not complete. The student can review the payment options in their account.", kind: "warning", needsAction: true };
  if (status === "Awaiting Payment Choice") {
    if (request.settlementOption === "Pay Now") return { label: "Awaiting payment", caption: "Immediate payment selected", message: student ? "Complete the payment using your wallet or the payment gateway below." : "The student selected immediate payment but has not completed it yet.", kind: "warning", needsAction: true };
    if (request.settlementOption === "Next Installment") return { label: "Awaiting confirmation", caption: "Next installment selected", message: student ? "Confirm adding this amount to your next installment below." : "The student must confirm adding this amount to their next university installment.", kind: "warning", needsAction: true };
    return { label: "Awaiting payment choice", caption: "Student action needed", message: student ? "Choose immediate payment or add the amount to your next installment below." : "The student must choose immediate payment or add the amount to their next installment.", kind: "warning", needsAction: true };
  }
  return { label: status || "Unavailable", caption: "", message: "", kind: "info", needsAction: false };
}
