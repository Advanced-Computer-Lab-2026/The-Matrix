# Extra-hours requests (83–88, 95, 96)

Advisors open an assigned advising student in the frontend and select **Extra-hours** to submit a request. They select a term, courses and the extra hours requested for each course. Requested hours must be whole numbers between one and the course's catalogue credit hours; the request may cover only the extra portion of a course. The advisor declares whether the student is graduating within one year. The coordinator confirms that declaration, eligibility and the itemized cost during approval.

The server rejects probation students using the application's shared allowance policy. Non-graduating students can request at most three extra hours above the standard allowance; graduating students can request up to the difference between their allowance and 34. Neither group may exceed 34 total course hours. Pending and approved requests reserve their requested hours, preventing multiple requests from bypassing the limits. Courses already in a draft count once toward total course hours. New-course extra hours cost **EGP 800/hour** and repeated-course extra hours cost **EGP 1,000/hour**. The server derives categories from academic records and computes the bill, ignoring submitted prices or eligibility snapshots.

Coordinators can list all requests, search by student ID and combine filters for requesting advisor, decision, settlement option and settlement status. Detail views include the student, advisor, term, course items, eligibility snapshot, cost, decision, response, settlement, dates and history. Students see their own requests; advisors see their own submitted requests. Only coordinators decide requests and must supply a response note. Approval rechecks the current academic records, draft, reservations and bill.

Approval sets **Awaiting Payment Choice** and never adds courses or activates extra hours. The shared draft policy and review/confirmation/processing paths require a **Paid** or **Deferred to Next Installment** settlement before including an approved request in the usable allowance. Settlement by the student (choice, wallet or gateway payment, deferral, retries, receipts and history) is documented in [PAYMENTS_AND_CALENDAR.md](PAYMENTS_AND_CALENDAR.md). Cancellation and refund processing are separate workflows, outside these requirements.

Only the requesting advisor may withdraw a pending, unsettled request. Approved, rejected, withdrawn, paid or deferred requests cannot be withdrawn. Decisions and withdrawals use conditional updates inside transactions. All mutations serialize against the student's advising revision, also used by draft saves, to prevent approval/withdrawal and hour-reservation races.

## API

All endpoints below are under `/api/workflow-requests` and require authentication.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/extra-hours` | Scoped list; `studentId`, `requester`, `status`, `settlementOption`, `settlementStatus`, `term`, `page` filters |
| GET | `/extra-hours/request/:requestId` | Authorized detail including status history |
| GET | `/extra-hours/:studentId/context?term=...` | Assigned advisor/coordinator course prices, categories and allowance |
| POST | `/extra-hours/:studentId` | Assigned advisor submission |
| PATCH | `/extra-hours/request/:requestId` | Coordinator decision with `status` and `responseNote` |
| PATCH | `/extra-hours/request/:requestId/withdraw` | Requesting advisor withdrawal |
| PATCH | `/extra-hours/request/:requestId/settlement` | Owner-only settlement choice (Req 90; see PAYMENTS_AND_CALENDAR.md) |

Student selectors accept university IDs or MongoDB IDs. Submission body:

```json
{
  "term": "<academic-term-object-id>",
  "graduatingWithinOneYear": false,
  "courses": [{ "course": "<course-object-id>", "hours": 3 }]
}
```

Writes require a transaction-capable MongoDB deployment, as do the existing advising draft and mandatory removal workflows. No migration or seeding is required. Legacy requests with inconsistent prices or hours must be rejected and replaced before approval.

## Verification

Run `npm test` from `backend`, or `node --test tests/extraHours.test.js` for the new cases. Run `npm run build` from `frontend`.

The new tests exercise the actual policy and model validation, plus controller behavior with isolated in-memory model substitutes. They check pricing, partial-course hours, boundaries, reservations, role/ownership restrictions, combined filters, approval revalidation, history, withdrawal and final schedule settlement checks. They do not establish actual MongoDB transaction isolation, real payment processing or browser interaction. The repository's existing opt-in MongoDB suite remains separately enabled with `npm run test:member4:db`.
