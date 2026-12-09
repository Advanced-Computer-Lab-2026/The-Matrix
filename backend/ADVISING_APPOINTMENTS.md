# Academic advising appointments

Open **Academics → Advising appointments** as an advisor or student. Both student roles can book if they have an active assigned advisor who belongs to the advising system.

Advisors add weekly office hours by weekday, inclusive date range, start/end time, slot duration and optional location. Each entry can cover up to one year and 2,000 future slots; a calendar holds at most 5,000 future slots. The duration must divide the office hours evenly. Overlapping entries are rejected. Individual unbooked slots can also be moved or removed. Editing a weekly entry regenerates its unbooked slots, as explained in the editor.

Students see their assigned advisor's name and available future slots. Booking requires a meeting reason and immediately confirms the appointment. There is no approval step. The calendar document serializes concurrent booking, editing and cancellation transactions. A partial unique index additionally prevents two confirmed meetings with the same advisor/start time. The student document is written in the booking transaction to detect concurrent reassignment and competing student bookings. Transactions require MongoDB Atlas or a replica set, consistent with the project's existing transaction workflows.

Changing or removing office hours preserves confirmed appointments with their original times, duration and location. Advisors must cancel an upcoming confirmed meeting explicitly and give a reason. Cancellation remains in history, creates a student notification and queues a student email. A cancelled slot becomes available again only if its availability still exists. Students and advisors see their own upcoming and previous meetings and can filter by date/status.

## Time and background processing

`UNIVERSITY_TIMEZONE` selects the timezone, defaulting to `Africa/Cairo`. Office hours capture the configured zone, generate real UTC instants with daylight saving conversion, and store the zone on each appointment. Invalid local times are rejected. Appointment durations are elapsed minutes.

Normal `server.js` startup starts an independent minute-aligned appointment worker after the database connects. It immediately catches overdue confirmed appointments after restart. A meeting ending at 08:20 becomes Completed at the 08:21 pass. Cancelled meetings are never completed. SMTP work does not block the next completion pass. No page needs to be open. `SCHEDULED_JOBS_DISABLED=true` (including protected testing) disables this worker.

Booking saves confirmation emails for both parties and reminders due 24 elapsed hours before the start in the same transaction as the appointment. Bookings made with less than 24 hours remaining receive confirmation emails only. Restarted workers deliver overdue reminders only while the appointment is still upcoming and confirmed. Cancellation skips unsent booking/reminder messages and queues the cancellation email with its reason and original meeting details.

Email uses the existing `utils/sendEmail.js` SMTP configuration. The durable `AppointmentEmail` outbox isolates delivery failure from the successful booking/cancellation. Atomic claims and a unique appointment/kind/recipient index prevent duplicate successful deliveries by competing workers. Definitively rejected messages retry up to three attempts; ambiguous SMTP outcomes and interrupted Sending claims require operator investigation rather than automatic resending. SMTP cannot guarantee exactly-once delivery across a process crash. The outbox stores status, attempts, claim/send timestamps and error codes for inspection. Tests use a fake mailer and send no external messages.

## API

All routes are under `/api/advising-appointments`, require an active authenticated account, and enforce role/ownership on the backend.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/availability?from=YYYY-MM-DD&to=YYYY-MM-DD` | Assigned-advisor slots, or advisor's own hours/slots; defaults to 30 days |
| POST | `/office-hours` | Advisor creates recurring availability |
| PUT / DELETE | `/office-hours/:id` | Advisor updates/removes own availability while keeping bookings |
| PATCH / DELETE | `/slots/:id` | Advisor changes/removes an unbooked future slot |
| POST | `/` | Student books `{slotId, reason}` |
| GET | `/?view=upcoming\|previous\|all&status=Confirmed\|Cancelled\|Completed&date=YYYY-MM-DD` | Own appointment history |
| GET | `/:id` | Own meeting details, including notification links |
| POST | `/:id/cancel` | Advisor cancels with `{reason}` |

## Verification

```powershell
cd backend
node --test tests/appointmentTimes.test.js tests/calendarSync.test.js
npm run test:appointments:db
cd ../frontend
node --test src/notificationNavigation.test.mjs src/notificationDetails.test.mjs
npm run build
# With Vite running and local Chrome installed:
node tests/appointments.browser.cjs
```

The database suite uses a temporary local replica set with synthetic users and no `.env` loading. It covers role/assignment enforcement, simultaneous bookings and availability edits, preserved meetings, individual slot changes, cancellation notifications and emails, email failure, reminder deduplication, date/status filters and automatic completion/restart catch-up.

Verified: 14 database checks passed, 16 appointment-time/calendar checks passed, all 103 frontend tests passed, the production build passed, and a hidden Chrome smoke test passed for student booking, history, required cancellation reason, advisor office-hour creation and mobile layout. The default backend regression run had 341 passes, 12 skips and the same two pre-existing failures documented in `SUMMER_STANDARD_STARTUP.md` (bachelor-project companion pricing error wording and slot-change UI wording).
