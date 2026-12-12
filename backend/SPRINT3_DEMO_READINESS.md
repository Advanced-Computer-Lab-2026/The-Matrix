# Sprint 3 feature verification and live demo guide

Date: 12 December 2026. Branch: `sprint-3-features`.

The branch and working tree were checked before editing; the starting tree was clean. No shared/production database was connected to or modified. No real email was sent, no seed or migration was run against a configured database, and no commit, push, merge, PR or PowerPoint was created.

## Feature report

| Feature | Issues found | Fixes applied | Tests passed | Remaining limitations | Demo ready? |
| --- | --- | --- | --- | --- | --- |
| Academic Advising Appointment Booking | No failing core workflow found. Running minute-boundary processing needed explicit regression coverage. | Added a controlled-clock worker test covering catch-up, next-minute completion, idempotence and cancelled meetings. | Appointment time units; isolated authenticated API/database suite; mocked booking/advisor browser checks; real appointment flow in Opportunities browser suite. | SMTP configuration passes local validation, but provider authentication and real delivery were deliberately not tested. Worker must remain enabled. | Yes in isolated rehearsal; real email demonstration needs separate delivery rehearsal. |
| Back on Track | No failing core integration found. Existing browser checks expected mixed-case names while the table renders uppercase. | Corrected browser assertions and added failure diagnostics. | Risk-rule units, isolated API/database suite, mocked student/advisor/coordinator/administrator browser checks. | Optional Gemini and real email were not contacted. Detection is rule-based; Gemini only assists with email wording. | Yes for the tested support workflow. |
| Campus Opportunities | No failing core workflow found. | No production changes needed. | Posting/application/eligibility units, isolated API/database suite, real authenticated browser workflow including interview responses and persistence. | Timetable warnings can be Unknown without a processed schedule and teaching dates. External calendar behavior used a local fake provider. | Yes for recruitment and interviews. |
| Campus Events | No failing core workflow found. | No production changes needed. | Events unit suite and real authenticated browser/database suite, including favorites across refresh and login, posters and visibility. | Registration opens an external URL; external organizers and internal attendance/ticketing were not tested or added. | Yes for publishing, discovery and favorites. |
| Summer Course Petitions | Phase actions disappeared after Draft; course review/decisions/transfer remained hidden; incomplete demand display; missing proposal editor; unknown proposal information hidden; no route back to confirmation choices after all responses; urgency was an empty string; testing policy label not visible to students. | Exposed every supported transition and management tab; added proposal editing and activity history; displayed all backend demand buckets, preference counts and planning evidence; retained provisional warnings; exposed confirmation-choice review; made urgency explicitly unavailable; displayed policy reference and testing caveat. | Focused component tests; isolated API/database suite; full browser/API/database lifecycle with a synthetic QA clock. | Graduation-delay urgency cannot be established from available data. The checked-in policy is temporary QA, not an official university regulation. Normal operation retains real deadline enforcement. | Yes for the supported lifecycle with a clearly labeled demonstration policy. |

## Verification results

- Backend default regression: **362 passed, 0 failed, 14 opt-in suites skipped** (376 total).
- Frontend regression: **107 passed, 0 failed**.
- Selected isolated database/API suites: **88 passed, 0 failed, 0 skipped**, across appointments, recovery, opportunities and summer requests. Other opt-in suites were not run.
- Browser checks: appointment booking and recovery against mocked APIs; opportunities, events and summer against disposable local MongoDB databases.
- Frontend production build passed. Existing large-bundle and dependency directive warnings remain.
- Backend/new harness syntax checks and `git diff --check` passed.

The initial backend baseline had two failures. They were outdated assertions about an error message and an existing UI label. Tests were updated to the current exact error/status and label; mandatory business logic was not changed. The initial frontend baseline had 105 passes; two focused component scenarios were added.

Sandbox directory-access errors during esbuild execution were resolved by rerunning the frontend tests/build outside the sandbox. Browser harness case and asynchronous-click assumptions were corrected. Final counts above refer to successful completed runs, not those earlier attempts.

## Exact files changed

Production code:

- `frontend/src/summerRequests.jsx`: supported phase controls; visible course decisions and transfers; complete demand breakdown; proposal editor; provisional information; policy labeling; paginated activity history; revisit confirmation choices; reload-error visibility; refresh at confirmation opening; existing QA controls extended to confirmation boundaries.
- `backend/services/summerRequests.js`: `graduationUrgency` is `null`, with a descriptive `graduationUrgencyReason`. Accepted-plan evidence remains separate; no inferred dates or policy changes.

Tests and tooling:

- `backend/tests/appointmentJobs.test.js`: new minute-worker test using controlled time and mocked model operations; no network/email/database.
- `backend/tests/summerRequests.database.test.js`: verifies explicit unavailable urgency; creates its temporary QA configuration under `.cache` and removes it instead of overwriting a tracked output file.
- `backend/tests/bachelorProject.test.js`: exact current validation error and HTTP status assertion for partial requested hours.
- `backend/tests/slotChange.test.js`: current alternatives/capacity UI label assertion.
- `frontend/src/summerRequests.test.mjs`: updates superseded UI expectations and adds phase-visibility and confirmation-review coverage.
- `frontend/tests/summerRequests.browser.cjs`: new full React/authenticated API/MongoDB workflow with synthetic users, courses, policy and isolated QA time.
- `frontend/tests/advising.browser.cjs`: starts Vite and runs the existing appointment and recovery browser checks with their mocked APIs.
- `frontend/tests/backOnTrack.browser.cjs`: rendered-case assertions and failure diagnostics.
- `frontend/tests/browserHarness.cjs`: finds and clicks a currently available button in one browser evaluation, avoiding a stale element between separate wait/click operations.
- `frontend/package.json`: adds `test:summer:browser` and `test:advising:browser` commands; no dependencies added.
- `backend/SPRINT3_DEMO_READINESS.md`: this report.

No environment files, policy JSON files, authentication middleware, database models, mandatory production rules or lockfiles were changed.

## Reproduce the checks

From the repository root in PowerShell:

```powershell
node --test backend/tests/*.test.js
node --test --test-concurrency=1 frontend/src/*.test.mjs
npm run build --prefix frontend
git diff --check
```

The selected database harnesses create local disposable databases without loading `.env` or using a configured connection. The appointment startup test launches the real server, which loads its normal configuration, with the database URI explicitly overridden to the isolated test instance. Empty SMTP settings prevent provider use in that child.

```powershell
$env:MATRIX_APPOINTMENTS_DB_TEST = '1'
$env:MATRIX_BOT_DB_TEST = '1'
$env:MATRIX_OPPORTUNITIES_DB_TEST = '1'
$env:MATRIX_SUMMER_DB_TEST = '1'
$env:SMTP_HOST = ''
$env:SMTP_USER = ''
$env:SMTP_PASS = ''
$env:GEMINI_API_KEY = ''
# Optional: reuse the existing downloaded MongoDB binary on this workstation.
$env:MONGOMS_SYSTEM_BINARY = (Resolve-Path '.cache/mongodb/mongod-x64-win32-8.2.6.exe').Path
node --test --test-concurrency=1 backend/tests/appointments.database.test.js backend/tests/backOnTrack.database.test.js backend/tests/sprint3Opportunities.database.test.js backend/tests/summerRequests.database.test.js
```

Use a separate test shell for those settings, then close it. Do not carry test flags or empty mail settings into a real demonstration shell.

Browser checks require installed Chromium/Chrome/Edge and installed project dependencies. `BROWSER_PATH` can select the executable. Run these sequentially so Vite dependency preparation does not overlap:

```powershell
npm run test:summer:browser --prefix frontend
npm run test:advising:browser --prefix frontend
npm run test:opportunities:browser --prefix frontend
npm run test:events:browser --prefix frontend
```

Both new runners start their own Vite server; no existing frontend is required. Browser processes run headlessly. Synthetic account passwords/tokens are generated or injected by the harness and are not printed. Disposable databases stop after each run; the generated test accounts are not persistent website accounts.

Syntax checks used:

```powershell
node --check backend/services/summerRequests.js
node --check backend/tests/appointmentJobs.test.js
node --check backend/tests/summerRequests.database.test.js
node --check frontend/tests/summerRequests.browser.cjs
node --check frontend/tests/advising.browser.cjs
node --check frontend/tests/browserHarness.cjs
node --check frontend/tests/backOnTrack.browser.cjs
```

Local verification logs are under `.cache/sprint3-*.log`. Screenshots are under `.cache/appointments-browser`, `.cache/opportunities-browser`, `.cache/events-browser`, and `.cache/summer-browser`. These are synthetic test evidence, not proof of production configuration or provider delivery.

## Required demonstration configuration

- Use a verified local/disposable MongoDB replica set or transaction-capable cluster via `MONGO_URI`; configure `JWT_SECRET` privately. Transactional appointment and summer writes need this topology.
- Frontend proxy: `API_PROXY_TARGET` when overriding the default backend location. Normal backend default is port 5001.
- Appointment timezone: `UNIVERSITY_TIMEZONE`, normally `Africa/Cairo`. Keep `SCHEDULED_JOBS_DISABLED` unset/false for automatic completion and reminders.
- `APPLICATION_PROTECTED_TESTING=true` disables jobs and external email; it is unsuitable for demonstrating the real automatic appointment worker. Tests instead isolate the database and mock delivery.
- SMTP password authentication uses `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and optionally `EMAIL_FROM`. OAuth configuration additionally uses `SMTP_AUTH_TYPE`, `SMTP_OAUTH_CLIENT_ID`, `SMTP_OAUTH_CLIENT_SECRET`, `SMTP_OAUTH_REFRESH_TOKEN` and `SMTP_OAUTH_TOKEN_URL`. No values belong in slides or this report.
- The local SMTP configuration passed structural validation. No SMTP handshake, authentication or real message delivery was attempted. Use the mocked test evidence unless delivery is rehearsed separately with authorized demo recipients.
- `GEMINI_API_KEY` and optional model settings are only needed for generated recovery email wording. The template fallback works without Gemini. The risk monitor uses explicit academic rules.
- Summer startup settings remain in `config/summerFeature.json`; the selected `summerTestingPolicies.json` remains a temporary QA profile. The institutional registry is still empty. Do not call the QA limits university regulations.
- Summer collections and uniqueness indexes must exist. Review `scripts/setupSummerRequests.cjs` before applying it to a separately authorized rehearsal database; it was not run against existing data during this task.
- Normal summer phase changes respect actual windows. The new browser suite uses the existing opt-in QA mechanism only in its own disposable process. That mechanism requires `SUMMER_QA_CLOCK_ENABLED`, `SUMMER_QA_CONFIG_FILE`, a matching period and a five-student audience, and is disabled in production. Do not enable it on a shared deployment merely to shorten a presentation.

## Live demonstration scripts

Use distinct student/staff browser profiles and an isolated rehearsal dataset. Prepare records before presenting; do not change grades or shared data live merely to force an outcome.

### 1. Advising appointments

Roles/data: one active advisor in the advising system, two active students assigned to that advisor, available future office hours, a processed schedule if showing class conflicts, and a separate appointment ending during the presentation.

1. Advisor opens Advising appointments, then Set availability, and adds recurring office hours with a 20-minute duration.
2. Student chooses a free slot, enters the reason and confirms; show immediate confirmation.
3. Advisor opens the meeting in the calendar. A second student cannot book that same slot; automated concurrency tests provide supporting evidence.
4. Attempt advisor cancellation without a reason, then supply one and cancel. Student opens history and reads the reason.
5. Show the previously prepared appointment becoming Completed after the first clock minute following its end. Keep the backend running; no browser request triggers completion.
6. Explain that confirmation/cancellation/reminder delivery has mocked test evidence. Show an authorized captured mailbox only if real delivery has been separately rehearsed.

For an 08:00–08:20 appointment, the completion threshold is 08:21. A restart catches overdue Confirmed meetings; Cancelled meetings remain Cancelled. The system's Completed status is elapsed time, not proof of attendance. Reminders are queued 24 hours ahead only when the booking was made early enough; a last-minute booking does not receive that reminder.

### 2. Back on Track

Roles/data: coordinator, case advisor, student with academic history satisfying an existing risk rule, support offer or open case, and optionally a past case appointment for attendance recording.

1. Coordinator previews Academic monitoring. Explain the rule-based signals and that preview does not send outreach.
2. Advisor offers support to their student, or use a prepared offer. Student accepts; mention Decline and Remind me later as supported alternatives.
3. Student submits a private academic check-in.
4. Case advisor records an assessment and adds two plan items with goals/deadlines.
5. Student updates progress and shows the timeline and recovery targets.
6. Show coordinator summary statistics, which do not expose the student's private case material. Meeting notes are private to their author.

The database tests cover all three offer responses, one open case per student, ownership, plan progress and private-note isolation. Use a previously ended meeting for attendance notes; future appointments cannot be marked attended early.

### 3. Campus Opportunities

Roles/data: coordinator, eligible student, optional ineligible student, course completion/grade/GPA/semester records matching the chosen Junior TA criteria, and a processed timetable if showing conflict warnings.

1. Coordinator creates an Open Junior TA opportunity with a future application deadline and explicit eligibility criteria. Open is the existing publication state; no new publish state was added.
2. Student opens Campus Opportunities, checks eligibility and saves the posting.
3. Student completes the questions and submits. Show My applications; a duplicate submission cannot create a second application.
4. Coordinator reviews the recorded application and schedules a future interview with a location and duration.
5. Student confirms attendance or requests rescheduling, then shows the history and notification.
6. If demonstrating a timetable clash, choose a session inside the teaching period that overlaps a recorded lesson. Missing schedule data displays Unknown rather than an invented clear result.

### 4. Campus Events

Roles/data: coordinator, normal/advising student, optional advisor for audience testing, a small valid PNG/JPEG/WebP poster and a non-sensitive external registration URL.

1. Coordinator creates an event Draft with a venue or meeting link, organizer and valid future dates.
2. Student refreshes Events and cannot see the Draft.
3. Coordinator publishes. Student sees the appropriate event and its poster.
4. Student saves it to Favorites, refreshes, then removes it and refreshes again.
5. Open the registration destination to demonstrate the external link; do not claim internal booking/tickets.
6. Coordinator cancels the event; student sees the cancelled status. Archive it and show that ordinary discovery hides it.

### 5. Summer petitions

Roles/data: coordinator, two student roles as desired, a Summer academic term, outstanding eligible catalog courses, recorded prerequisites, a clearly labeled demonstration policy and an existing local replica set with Summer indexes. Prepare one course to approve and another to reject. An administrator is only needed if continuing into the ordinary offering publication workflow.

1. Coordinator selects courses in Draft, saves ordered submission and confirmation dates, and shows the policy reference/testing caveat.
2. Publish. Student selects eligible courses, sees the credit allowance, acknowledges intent and submits. Refresh to show persistence.
3. Coordinator opens Student requests and explains Initial, Active, Confirmed eligible, Withdrawn, Declined, Unconfirmed and Academically invalid counts. Confirmed counts can be zero before students confirm.
4. Under Courses and decisions, edit a course proposal: fee/currency, dates and sessions where known. Unknown information remains explicitly provisional.
5. After the submission deadline, advance from Requests closed into Confirmation open during its configured window. Student confirms one existing request and declines another; use Review confirmation choices to revisit responses while the window remains open.
6. After confirmation closes, start coordinator review. Inspect demand evidence, approve one course and reject the other with a reason.
7. Finalization refuses to proceed while an included course is undecided. Resolve all decisions, then finalize.
8. Transfer the approved course into an unpublished offering draft. Show Draft linked and the ordinary administrator offering screen if needed. Repeated transfer does not duplicate the draft; an existing published offering is protected.
9. Show the frozen final demand snapshot, Activity history and the student's final outcomes. Petition approval does not officially register students or charge fees.

For a short live session, use separate pre-staged isolated periods for different real-time phases, or the existing QA clock in an explicitly isolated rehearsal process. Never skip backend windows or alter production clock logic. The automated Summer browser suite demonstrates the complete lifecycle with its isolated QA clock and destroys the test database afterward.

## Remaining presentation checks

1. Rehearse the actual deployment, accounts, timezone and appointment worker. Isolated passes do not certify an untested shared deployment.
2. Decide whether to show mocked mail evidence or separately rehearse real email with authorized demo recipients. Ambiguous SMTP outcomes are intentionally retained for operator review rather than resent automatically; exactly-once external delivery is not promised.
3. Label the summer policy as demonstration-only. Graduation urgency remains unavailable because accepted plans do not prove future availability or graduation delay.
4. Compare the five candidates against the complete official Sprint 1/Sprint 2 requirements before calling them confirmed bonuses; the repository checklist is incomplete.
