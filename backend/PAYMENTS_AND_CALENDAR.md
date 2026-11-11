# Extra-hours settlement (90–94, 97), calendar sync (116) and coordinator notifications (120)

## What the student sees

**Requests → Extra-hours requests → Open request** (any coordinator-approved request) shows a **Settle this request** panel:

1. **Choose how to settle (Req 90).** *Pay now* or *Add to my next installment*. Saving a choice records it, but the request stays **Awaiting Payment Choice** until one option is confirmed. The student may switch options before confirming.
2. **Pay now (Req 91).** Pick **Wallet** (only if the balance covers the full amount; split payments are not supported) or **Payment gateway**. Gateway payments open the gateway's own page in a separate window, so the portal session is kept. The approved hours become usable only after the payment succeeds.
3. **Next installment (Req 92).** The student ticks the confirmation and selects **Confirm deferral**. This creates one outstanding deferred charge linked to the next installment and activates the approved hours immediately. Nothing is charged to the wallet or the gateway, and further payment attempts are blocked.
4. **Retry (Req 93).** After a declined, failed or cancelled gateway payment, **Retry payment** starts a new attempt. The student can also switch to the wallet or the next installment. An unfinished attempt can be resumed, checked or cancelled.
5. **Receipt / confirmation (Req 94).** A paid charge has a **Payment Receipt** with the method and transaction reference. A deferral has a **Deferred-Payment Confirmation** with the installment, amount due and confirmation date, labelled *NOT A PAYMENT RECEIPT*. Both can be viewed, printed and downloaded as PDF.

**Account → Payments (Req 97)** lists every payment attempt and deferred charge with its settlement option, method, status and reference. It can be filtered by option and status, and each row opens its receipt or confirmation.

**Scheduling → Weekly timetable → Calendar sync (Req 116)**, for normal and advising students:
- **Connect Google Calendar** opens Google's sign-in and consent page. The portal never asks for or stores the Google password.
- After consent, the processed schedule is synchronized right away into a separate calendar called **"GUC schedule · <term>"**.
- **Sync now** replaces the previously synchronized events after any schedule change, so nothing is duplicated.
- **Disconnect** revokes access and deletes the stored tokens.
- Each class is a weekly recurring event for the teaching period in **Africa/Cairo** time. It has the course code and name, the slot type and group, the time, the room and, when available, the instructor.

**Coordinators (Req 120)** get an in-app notification (on the existing Notifications page) when:
- an extra-hours request is submitted,
- a mandatory-course removal request is submitted,
- a graduation plan is submitted,
- an exit-exam request is submitted,
- a financial reversal is required.

The graduation-plan and exit-exam triggers are model hooks, so any code that saves those records notifies coordinators, including the endpoints for Reqs 107/108 that are still to be built. For reversals, the cancellation/refund flow (Req 102) should call `coordinatorNotifications.financialReversalRequested(record)`. It is already called automatically if a gateway payment completes after its request was settled another way.

## Configuration (`backend/.env`)

None of these are required for the app to start. Without Stripe keys, the built-in **sandbox gateway** is used. Without Google keys, the Calendar sync panel explains that it is not configured.

```env
# Payment gateway (Req 91). Optional. Test keys only; live keys are refused.
STRIPE_SECRET_KEY=sk_test_...
# Optional: force "sandbox" or "stripe" (default: stripe when a test key is set, else sandbox)
PAYMENT_GATEWAY=
# Optional: public URL of this API, used in gateway return links (default: the request's host)
PUBLIC_API_URL=
# Optional: override the installment label shown on deferred charges
NEXT_INSTALLMENT_LABEL=

# Google Calendar (Req 116)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:5001/api/calendar/google/callback
# Optional
UNIVERSITY_TIMEZONE=Africa/Cairo
CALENDAR_TOKEN_SECRET=        # key for encrypting stored OAuth tokens (defaults to JWT_SECRET)
```

### Stripe test mode (optional)
1. Create a free account at stripe.com. You stay in test mode; no business details are needed.
2. Go to Developers → API keys and copy the **Secret key** that starts with `sk_test_` into `STRIPE_SECRET_KEY`.
3. On Stripe's checkout page, pay with card `4242 4242 4242 4242`, any future date and any CVC. Card `4000 0000 0000 0002` is declined. Card details are typed only on Stripe's page.

### Google Calendar OAuth client
1. In console.cloud.google.com, create a project and **enable the Google Calendar API**.
2. Go to **OAuth consent screen**, choose External, and keep it in *Testing*. Add the Google accounts you will demo with as **test users**.
3. Go to **Credentials → Create credentials → OAuth client ID → Web application**. Add the authorized redirect URI `http://localhost:5001/api/calendar/google/callback`, which must match `GOOGLE_REDIRECT_URI` exactly.
4. Copy the client ID and secret into `.env` and restart the backend.

The only scope requested is `https://www.googleapis.com/auth/calendar.app.created`. That lets the app manage just the calendar it creates, never the student's other calendars.

## API

All endpoints need an advising-student session unless noted. Every write uses a MongoDB transaction, serialized per student.

| Method | Path | Req | Purpose |
| --- | --- | --- | --- |
| GET | `/api/payments/extra-hours/:requestId` | 90–94 | Settlement summary, allowed actions, wallet balance, attempts |
| PATCH | `/api/payments/extra-hours/:requestId/choice` | 90 | `{ settlementOption: "Pay Now" \| "Next Installment" }` (also at the original `PATCH /api/workflow-requests/extra-hours/request/:requestId/settlement`) |
| POST | `/api/payments/extra-hours/:requestId/wallet` | 91 | Pay the full amount from the wallet |
| POST | `/api/payments/extra-hours/:requestId/gateway` | 91 | Start a gateway checkout and return `checkoutUrl` |
| POST | `/api/payments/extra-hours/:requestId/gateway/retry` | 93 | Retry after a failed or cancelled gateway payment |
| POST | `/api/payments/extra-hours/:requestId/defer` | 92 | `{ confirm: true }`: create the deferred charge |
| POST | `/api/payments/records/:recordId/verify` · `/cancel` | 91, 93 | Re-check or abandon an unfinished gateway attempt |
| GET | `/api/payments/records/:recordId/document[?format=pdf]` | 94 | Receipt or deferred-payment confirmation |
| GET | `/api/payments/extra-hours/history?status=&settlementOption=` | 97 | Payment and deferred-charge history |
| GET | `/api/payments/gateway/return` | 91 | *No session.* Page the gateway redirects to; it verifies with the gateway using a one-time token |
| GET/POST | `/api/sandbox-gateway/checkout/:id` | 91 | Built-in sandbox checkout page (no card fields) |
| GET | `/api/calendar/status` | 116 | Normal or advising student |
| POST | `/api/calendar/google/connect` | 116 | Returns Google's `authorizationUrl` |
| GET | `/api/calendar/google/callback` | 116 | *No session.* Google redirects here; the signed `state` identifies the student |
| POST | `/api/calendar/sync` | 116 | Re-synchronize the processed schedule |
| DELETE | `/api/calendar` | 116 | Revoke and forget the connection |

Payment status is never taken from the browser: success, failure and cancellation are always confirmed with the gateway server-side, and each attempt is finalized exactly once. Only a SHA-256 hash of the return-link token is stored. No card number, CVV or gateway password is ever received or stored.

## Changed behaviour

- `PATCH .../settlement` with `"Next Installment"` used to mark a request **Deferred** immediately, without creating a deferred charge. It now only records the choice (Req 90). Deferral happens on confirmation (Req 92) and creates the financial record. The old bachelor-project-only "Confirm deferral" button is replaced by the general settlement panel.
- `FinancialRecord` gained optional gateway fields (`gatewayProvider`, `gatewaySessionId`, `gatewayCheckoutUrl`, `attempt`, `failureReason`, `failedAt`, `cancelledAt` and a hidden token hash). `CalendarConnection` gained `calendarId`, `syncedEventIds`, `syncedTerm`, `scope` and `syncLockUntil`, and its tokens are now encrypted and hidden by default. All of these are additive.

## Tests

```bash
cd backend
npm test                      # includes extraHoursPayments, calendarSync and coordinatorNotifications
npm run test:payments:db      # opt-in: real MongoDB replica set (downloads mongod once)
```

The unit and controller tests run the real controllers, the sandbox gateway, the Stripe adapter (against a local mock of Stripe) and the Google client (against a local mock of Google), on top of an in-memory model layer (`tests/helpers/fakeDb.js`). They also validate every written document against the real Mongoose schemas. Transaction isolation needs the opt-in database test.
